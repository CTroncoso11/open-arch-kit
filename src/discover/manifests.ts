import { parse as parseJsonc } from 'jsonc-parser';
import {
  basicManifest,
  depsByLine,
  jsonKeyLine,
  keysOf,
  lineEvidence,
  readJsonObject,
  splitLines,
  type DeclaredDep,
  type PackageManifest,
} from './manifest-base.js';
import { MORE_PARSERS } from './manifests-more.js';
import { baseName, dirOf, evidence, isRecord, joinPath, type Evidence, type SourceFile } from './model.js';

export type { DeclaredDep, DeclaredRef, NamespaceRoot, PackageManifest } from './manifest-base.js';

export interface AliasRule {
  prefix: string;
  suffix: string;
  wildcard: boolean;
  /** Repo-relative path; `*` is replaced with the matched part of the specifier. */
  target: string;
}

function parsePackageJson(file: SourceFile): PackageManifest | undefined {
  const data = readJsonObject(file);
  if (!data) return undefined;
  const keyLine = jsonKeyLine(file);
  const runtime = [...keysOf(data['dependencies']), ...keysOf(data['optionalDependencies'])];
  const scripts = isRecord(data['scripts']) ? data['scripts'] : {};
  const runScript = ['start', 'dev', 'serve'].find((k) => typeof scripts[k] === 'string');
  const runKey = data['bin'] !== undefined ? 'bin' : runScript;
  return {
    lang: 'js',
    name: typeof data['name'] === 'string' ? data['name'] : undefined,
    deps: runtime.map((name) => ({ name, evidence: keyLine(name) })),
    allDeps: [...runtime, ...keysOf(data['devDependencies']), ...keysOf(data['peerDependencies'])],
    runs: runKey === undefined ? undefined : keyLine(runKey),
    workspaceRoot: Array.isArray(data['workspaces']) || isRecord(data['workspaces']),
    evidence: keyLine('name'),
  };
}

function parseGoMod(file: SourceFile): PackageManifest {
  const lines = splitLines(file.content);
  const module = /^\s*module\s+(\S+)/m.exec(file.content)?.[1];
  const deps: DeclaredDep[] = [];
  let inRequire = false;
  lines.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '').trim();
    if (/^require\s*\($/.test(code)) inRequire = true;
    else if (inRequire && code === ')') inRequire = false;
    else {
      const name = inRequire ? /^(\S+)\s+\S+/.exec(code)?.[1] : /^require\s+(\S+)\s+\S+/.exec(code)?.[1];
      if (name) deps.push({ name, evidence: evidence(file.path, i + 1, line) });
    }
  });
  return {
    lang: 'go',
    name: module?.split('/').pop(),
    deps,
    allDeps: deps.map((d) => d.name),
    workspaceRoot: false,
    goModule: module,
    evidence: lineEvidence(file, lines, (l) => /^\s*module\s/.test(l)),
  };
}

/** The pieces of a TOML text. Spaces are left out; a string without its closing quote ends with its line. */
const TOML_PIECE = /#[^\n]*|"[^"\n]*"?|'[^'\n]*'?|[[\]=,{}]|\n|[^\s#"'[\]=,{}]+/g;

interface Piece {
  text: string;
  start: number;
}

/** The pieces of each line, comments left out. */
function tomlRows(content: string): Piece[][] {
  let row: Piece[] = [];
  const rows = [row];
  for (const match of content.matchAll(TOML_PIECE)) {
    const text = match[0];
    if (text === '\n') rows.push((row = []));
    else if (!text.startsWith('#')) row.push({ text, start: match.index });
  }
  return rows;
}

interface TomlString {
  text: string;
  /** Zero-based. */
  line: number;
}

interface TomlEntry {
  /** The first piece of the line: the key, when the line declares one. */
  head: string;
  line: number;
  /** The piece after `=`. */
  value?: string;
  /** The strings of the `dependencies` array of `[project]`, of all its lines. */
  strings: TomlString[];
}

interface TomlTable {
  name: string;
  entries: TomlEntry[];
}

/** The text of a row, from its first piece to its last: no indent and no comment. */
function rowCode(content: string, row: Piece[]): string {
  const first = row[0];
  const last = row.at(-1);
  return first && last ? content.slice(first.start, last.start + last.text.length) : '';
}

/** `[table]` gives its name; `[[array of tables]]` has none, but also ends the table before it. */
const TABLE_HEADER = /^(?:\[\[[^\]]*\]\]|\[([^\]]+)\])$/;

function tableName(content: string, row: Piece[]): string | undefined {
  if (row[0]?.text !== '[') return undefined;
  const header = TABLE_HEADER.exec(rowCode(content, row));
  return header ? (header[1] ?? '') : undefined;
}

/** The quote of a piece that starts a string; empty for any other piece. */
const quoteOf = (text: string): string => (text.startsWith('"') || text.startsWith("'") ? text.charAt(0) : '');
const isClosedString = (text: string): boolean => text.length > 1 && text.endsWith(quoteOf(text) || '\n');

/** Extras come in pairs (`a[b]`): on the opening row, only a `]` without its `[` closes the array. */
const EXTRAS = /[\w.-]\s*\[[^[\]]*\]/g;
/** On a later row the `]` has to start it or follow a quote. */
const LATER_END = /^\]|["']\]/;

/** An array that was left open ends before the next `key = value` or the next header at the start of a line. */
function endsOpenArray(content: string, row: Piece[]): boolean {
  const [key, equals, value] = row;
  if (key && equals?.text === '=' && value && /^[\w.-]+$/.test(key.text)) return true;
  const atLineStart = key !== undefined && (key.start === 0 || content[key.start - 1] === '\n');
  return atLineStart && tableName(content, row) !== undefined;
}

/** The package name of a PEP 508 string: extras, version and marker come after it. */
const REQUIREMENT_NAME = /^["']([A-Za-z0-9][\w.-]*)/;

/** The strings that open a later line of an array, one after another with commas. */
function leadingStrings(row: Piece[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < row.length; i += 2) {
    const text = row[i]?.text ?? '';
    if (!REQUIREMENT_NAME.test(text)) break;
    found.push(text);
    // Only a comma goes on to the next one, and a quote inside the string (not in its marker) breaks the list.
    if (row[i + 1]?.text !== ',' || /["']/.test(text.slice(1, -1).split(';', 1).join(''))) break;
  }
  return found;
}

/**
 * Every string of the row that opens an array, marker left out. A broken one gives a string for each
 * quote inside it, and the word glued to its closing quote counts too (`"a"b`).
 */
function openingStrings(row: Piece[]): string[] {
  return row.flatMap(({ text, start }, i) => {
    if (quoteOf(text) === '') return [];
    const marker = text.indexOf(';');
    const strings: string[] = (marker < 0 ? text : text.slice(0, marker)).match(/["'][^"']*/g) ?? [];
    const next = row[i + 1];
    if (isClosedString(text) && next?.start === start + text.length && quoteOf(next.text) === '') strings.push(text.slice(-1) + next.text);
    return strings;
  });
}

/** Adds the strings of the array that opens on row `at`, and returns the first row after it. */
function readArray(content: string, rows: Piece[][], at: number, into: TomlString[]): number {
  const add = (texts: string[], line: number): void => {
    for (const text of texts) into.push({ text, line });
  };
  const first = rows[at] ?? [];
  add(openingStrings(first), at);
  // Without the `[` that opens the array.
  let closed = rowCode(content, first.slice(first.findIndex((p) => p.text === '[') + 1)).replace(EXTRAS, '').includes(']');
  let next = at + 1;
  for (; !closed; next++) {
    const row = rows[next];
    if (!row || endsOpenArray(content, row)) break;
    add(leadingStrings(row), next);
    closed = LATER_END.test(rowCode(content, row));
  }
  return next;
}

/** The tables of a TOML text with their entries. It never fails: a broken line gives what can be read from it. */
function readToml(content: string): TomlTable[] {
  const rows = tomlRows(content);
  let table: TomlTable = { name: '', entries: [] };
  const tables = [table];
  let at = 0;
  while (at < rows.length) {
    const row = rows[at] ?? [];
    const header = tableName(content, row);
    const [head, equals, value] = row;
    if (header !== undefined) tables.push((table = { name: header, entries: [] }));
    else if (head) {
      const entry: TomlEntry = { head: head.text, line: at, value: equals?.text === '=' ? value?.text : undefined, strings: [] };
      table.entries.push(entry);
      // Only this array is followed over its lines: in any other one, a line is read on its own.
      if (table.name === 'project' && entry.head === 'dependencies' && entry.value === '[') {
        at = readArray(content, rows, at, entry.strings);
        continue;
      }
    }
    at++;
  }
  return tables;
}

const TOML_KEY = /^["']?([A-Za-z0-9][\w.-]*)/;
const NAME_VALUE = /^["']([^"'#]+)["']/;

interface Found {
  name: string;
  line: number;
}

const found = (name: string | undefined, line: number): Found[] => (name === undefined ? [] : [{ name, line }]);

function projectName(tables: TomlTable[]): Found | undefined {
  for (const table of tables) {
    if (table.name !== 'project' && table.name !== 'tool.poetry') continue;
    for (const { head, value, line } of table.entries) {
      const name = head === 'name' ? NAME_VALUE.exec(value ?? '')?.[1] : undefined;
      if (name !== undefined) return { name, line };
    }
  }
  return undefined;
}

/** `project.dependencies` (PEP 621) and the keys of the Poetry table, in the order of the file. */
function pythonDeps(tables: TomlTable[]): Found[] {
  return tables.flatMap(({ name, entries }) => {
    if (name === 'project') {
      return entries
        .filter((e) => e.head === 'dependencies')
        .flatMap((e) => e.strings.flatMap((s) => found(REQUIREMENT_NAME.exec(s.text)?.[1], s.line)));
    }
    if (name !== 'tool.poetry.dependencies') return [];
    // `python` is the version of the language, not a package.
    return entries.flatMap((e) => found(TOML_KEY.exec(e.head)?.[1], e.line)).filter((dep) => dep.name.toLowerCase() !== 'python');
  });
}

/** `[project]` and `[tool.poetry]` of a pyproject.toml; a broken file still gives what it declares. */
function parsePyproject(file: SourceFile): PackageManifest {
  const lines = splitLines(file.content);
  const at = (line: number): Evidence => evidence(file.path, line + 1, lines[line] ?? '');
  const tables = readToml(file.content);
  const project = projectName(tables);
  const deps: DeclaredDep[] = pythonDeps(tables).map(({ name, line }) => ({ name, evidence: at(line) }));
  return {
    lang: 'python',
    name: project?.name,
    deps,
    allDeps: deps.map((d) => d.name),
    workspaceRoot: false,
    evidence: at(project?.line ?? 0),
  };
}

const PY_REQUIREMENT = /^(?!\s*[#-])\s*([A-Za-z0-9][A-Za-z0-9_.-]*)/;

const parseRequirements = (file: SourceFile): PackageManifest => basicManifest(file, 'python', depsByLine(file, splitLines(file.content), PY_REQUIREMENT));

function parsePom(file: SourceFile): PackageManifest {
  const lines = splitLines(file.content);
  const deps: DeclaredDep[] = [];
  let inParent = false;
  let name: string | undefined;
  let nameLine: Evidence | undefined;
  lines.forEach((line, i) => {
    if (/<parent>/.test(line)) inParent = true;
    const artifact = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(line)?.[1];
    if (artifact && !inParent) {
      if (name === undefined) {
        name = artifact;
        nameLine = evidence(file.path, i + 1, line);
      } else deps.push({ name: artifact, evidence: evidence(file.path, i + 1, line) });
    }
    if (/<\/parent>/.test(line)) inParent = false;
  });
  return { lang: 'java', name, deps, allDeps: deps.map((d) => d.name), workspaceRoot: false, evidence: nameLine ?? evidence(file.path, 1, lines[0] ?? '') };
}

function parseGradle(file: SourceFile): PackageManifest {
  const lines = splitLines(file.content);
  const deps = lines.flatMap((line, i): DeclaredDep[] =>
    [...line.matchAll(/["']([\w.-]+:[\w.-]+)(?::[^"']*)?["']|\bid\s*\(?\s*["']([\w.-]+)["']/g)].flatMap((m) => {
      const name = m[1] ?? m[2];
      return name ? [{ name, evidence: evidence(file.path, i + 1, line) }] : [];
    }),
  );
  return basicManifest(file, 'java', deps);
}

const PARSERS: [RegExp, (file: SourceFile) => PackageManifest | undefined][] = [
  [/^package\.json$/, parsePackageJson],
  [/^go\.mod$/, parseGoMod],
  [/^pyproject\.toml$/, parsePyproject],
  [/^requirements[\w.-]*\.txt$/, parseRequirements],
  [/^pom\.xml$/, parsePom],
  [/^build\.gradle(?:\.kts)?$/, parseGradle],
  ...MORE_PARSERS,
];

/** Parses a package manifest; `undefined` for other files or unreadable JSON. */
export function parseManifest(file: SourceFile): PackageManifest | undefined {
  const name = baseName(file.path);
  return PARSERS.find(([re]) => re.test(name))?.[1](file);
}

export const isDockerfile = (path: string): boolean => /^Dockerfile/.test(baseName(path));
export const isPnpmWorkspace = (path: string): boolean => baseName(path) === 'pnpm-workspace.yaml';
export const isCompose = (path: string): boolean => /^(?:docker-)?compose[\w.-]*\.ya?ml$/.test(baseName(path));
export const isTsconfig = (path: string): boolean => baseName(path) === 'tsconfig.json';

export function dockerfileEvidence(file: SourceFile): Evidence {
  const lines = splitLines(file.content);
  return lineEvidence(file, lines, (l) => /^\s*FROM\s/i.test(l));
}

/** `compilerOptions.paths` of a tsconfig.json as repo-relative rules. */
export function parseTsconfigPaths(file: SourceFile): AliasRule[] {
  const data: unknown = parseJsonc(file.content, [], { allowTrailingComma: true });
  const options = isRecord(data) ? data['compilerOptions'] : undefined;
  if (!isRecord(options) || !isRecord(options['paths'])) return [];
  const base = joinPath(dirOf(file.path), typeof options['baseUrl'] === 'string' ? options['baseUrl'] : '.');
  return Object.entries(options['paths']).flatMap(([key, targets]): AliasRule[] => {
    const first: unknown = Array.isArray(targets) ? targets[0] : undefined;
    if (typeof first !== 'string') return [];
    const star = key.indexOf('*');
    return [
      {
        prefix: star < 0 ? key : key.slice(0, star),
        suffix: star < 0 ? '' : key.slice(star + 1),
        wildcard: star >= 0,
        target: joinPath(base, first),
      },
    ];
  });
}

export function applyAlias(rules: AliasRule[], spec: string): string | undefined {
  for (const rule of rules) {
    if (!rule.wildcard && spec === rule.prefix) return rule.target;
    if (rule.wildcard && spec.startsWith(rule.prefix) && spec.endsWith(rule.suffix) && spec.length >= rule.prefix.length + rule.suffix.length) {
      return rule.target.replace('*', spec.slice(rule.prefix.length, spec.length - rule.suffix.length));
    }
  }
  return undefined;
}
