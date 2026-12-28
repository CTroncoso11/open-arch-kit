import {
  basicManifest,
  depsByLine,
  jsonKeyLine,
  keysOf,
  lineEvidence,
  readJsonObject,
  splitLines,
  type DeclaredDep,
  type DeclaredRef,
  type NamespaceRoot,
  type PackageManifest,
} from './manifest-base.js';
import { baseName, dirOf, evidence, isRecord, joinPath, toPosix, type Evidence, type SourceFile } from './model.js';

const PACKAGE_REFERENCE = /<PackageReference\b[^>]*\bInclude\s*=\s*"([^"]+)"/i;
const PACKAGE_VERSION = /<PackageVersion\b[^>]*\bInclude\s*=\s*"([^"]+)"/i;
const PROJECT_REFERENCE = /<ProjectReference\b[^>]*\bInclude\s*=\s*"([^"]+)"/i;
const RUNNING_PROJECT = /Microsoft\.NET\.Sdk\.(?:Web|Worker|BlazorWebAssembly)\b|<OutputType>\s*(?:Win)?Exe\s*<\/OutputType>/i;
const PROJECT_SDK = /<Project\b[^>]*\bSdk\s*=\s*"([^"]+)"/i;
const withoutExtension = (path: string): string => baseName(path).replace(/\.[^.]+$/, '');

/** .csproj, .fsproj and .vbproj: NuGet packages, project references, and whether it builds a web app or an executable. */
function parseDotnetProject(file: SourceFile): PackageManifest {
  const lines = splitLines(file.content);
  const deps = depsByLine(file, lines, PACKAGE_REFERENCE);
  const refs = depsByLine(file, lines, PROJECT_REFERENCE).map(
    (r): DeclaredRef => ({ dir: dirOf(joinPath(dirOf(file.path), toPosix(r.name))), evidence: r.evidence }),
  );
  const runIndex = lines.findIndex((l) => RUNNING_PROJECT.test(l));
  const sdk = PROJECT_SDK.exec(file.content)?.[1];
  return basicManifest(file, 'dotnet', deps, {
    name: /<AssemblyName>\s*([^<\s]+)\s*</i.exec(file.content)?.[1] ?? withoutExtension(file.path),
    allDeps: [...deps.map((d) => d.name), ...(sdk ? [sdk] : [])],
    refs,
    runs: runIndex < 0 ? undefined : evidence(file.path, runIndex + 1, lines[runIndex] ?? ''),
    evidence: lineEvidence(file, lines, (l) => /<Project\b/i.test(l)),
  });
}

const parseSolution = (file: SourceFile): PackageManifest => basicManifest(file, 'dotnet', [], { name: withoutExtension(file.path) });

const parseCentralPackages = (file: SourceFile): PackageManifest => basicManifest(file, 'dotnet', depsByLine(file, splitLines(file.content), PACKAGE_VERSION));

const GEM = /^\s*gem\s+["']([^"']+)["']/;
const DEV_GROUP = /^\s*group\b(?!.*:production).*\bdo\b/;

/** Gemfile: gems outside `group :development/:test` blocks are runtime dependencies. */
function parseGemfile(file: SourceFile): PackageManifest {
  const lines = splitLines(file.content);
  const all = depsByLine(file, lines, GEM);
  let devDepth = 0;
  const devLines = new Set<number>();
  lines.forEach((line, i) => {
    if (DEV_GROUP.test(line)) devDepth++;
    else if (devDepth > 0 && /^\s*end\b/.test(line)) devDepth--;
    else if (devDepth > 0) devLines.add(i + 1);
  });
  const deps = all.filter((d) => !devLines.has(d.evidence.line));
  return basicManifest(file, 'ruby', deps, { allDeps: all.map((d) => d.name) });
}

/** composer.json: name, `require` (PHP itself left out), `require-dev` and the `autoload.psr-4` namespace folders. */
function parseComposer(file: SourceFile): PackageManifest | undefined {
  const data = readJsonObject(file);
  if (!data) return undefined;
  const keyLine = jsonKeyLine(file);
  const runtime = keysOf(data['require']).filter((n) => n !== 'php');
  const autoload = isRecord(data['autoload']) ? data['autoload']['psr-4'] : undefined;
  const namespaceRoots = Object.entries(isRecord(autoload) ? autoload : {}).flatMap(([prefix, dirs]): NamespaceRoot[] => {
    const first: unknown = Array.isArray(dirs) ? dirs[0] : dirs;
    return typeof first === 'string' ? [{ prefix: prefix.replace(/\\+$/, ''), dir: joinPath(dirOf(file.path), first.replace(/\/+$/, '') || '.') }] : [];
  });
  return {
    lang: 'php',
    name: typeof data['name'] === 'string' ? data['name'] : undefined,
    deps: runtime.map((name) => ({ name, evidence: keyLine(name) })),
    allDeps: [...runtime, ...keysOf(data['require-dev'])],
    namespaceRoots,
    workspaceRoot: false,
    evidence: keyLine('name'),
  };
}

interface CargoDep {
  name: string;
  runtime: boolean;
  body: string;
  evidence: Evidence;
}

const CARGO_DEP_TABLE = /^((?:.+\.)?(?:dev-|build-)?dependencies)\.([\w-]+)$/;
const isRuntimeSection = (section: string): boolean => /(?:^|\.)dependencies$/.test(section) && !section.startsWith('workspace');
const isDepSection = (section: string): boolean => /dependencies$/.test(section);

/** Cargo.toml: crate name, workspace root, dependencies (features as `crate/feature`) and local crates by `path` or `workspace = true`. */
function parseCargo(file: SourceFile): PackageManifest {
  const lines = splitLines(file.content);
  const found: CargoDep[] = [];
  let section = '';
  let table: CargoDep | undefined;
  let name: string | undefined;
  let nameLine: Evidence | undefined;
  let workspace = false;
  lines.forEach((line, i) => {
    const code = line.replace(/\s#.*$|^#.*$/, '');
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(code)?.[1]?.trim();
    if (header !== undefined) {
      section = header;
      workspace ||= header === 'workspace';
      const dep = CARGO_DEP_TABLE.exec(header);
      table = dep?.[2] === undefined ? undefined : { name: dep[2], runtime: isRuntimeSection(dep[1] ?? ''), body: '', evidence: evidence(file.path, i + 1, line) };
      if (table) found.push(table);
      return;
    }
    if (table) table.body += `${code}\n`;
    else if (section === 'package') {
      const value = /^\s*name\s*=\s*"([^"]+)"/.exec(code)?.[1];
      if (value && name === undefined) [name, nameLine] = [value, evidence(file.path, i + 1, line)];
    } else if (isDepSection(section)) {
      const entry = /^\s*([\w-]+)\s*=\s*(.*)$/.exec(code);
      if (entry?.[1]) found.push({ name: entry[1], runtime: isRuntimeSection(section), body: entry[2] ?? '', evidence: evidence(file.path, i + 1, line) });
    }
  });
  const named = (d: CargoDep): string[] => [d.name, ...[...(/features\s*=\s*\[([^\]]*)\]/.exec(d.body)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => `${d.name}/${m[1] ?? ''}`)];
  const runtime = found.filter((d) => d.runtime);
  const deps = runtime.flatMap((d) => named(d).map((n): DeclaredDep => ({ name: n, evidence: d.evidence })));
  const refs = runtime.flatMap((d): DeclaredRef[] => {
    const path = /\bpath\s*=\s*"([^"]+)"/.exec(d.body)?.[1];
    if (path !== undefined) return [{ dir: joinPath(dirOf(file.path), path), name: d.name, evidence: d.evidence }];
    return /\bworkspace\s*=\s*true/.test(d.body) ? [{ name: d.name, evidence: d.evidence }] : [];
  });
  return basicManifest(file, 'rust', deps, {
    name,
    allDeps: found.flatMap(named),
    refs,
    workspaceRoot: workspace && name === undefined,
    ...(nameLine && { evidence: nameLine }),
  });
}

export const MORE_PARSERS: [RegExp, (file: SourceFile) => PackageManifest | undefined][] = [
  [/\.(?:cs|fs|vb)proj$/, parseDotnetProject],
  [/\.sln$/, parseSolution],
  [/^Directory\.Packages\.props$/, parseCentralPackages],
  [/^Gemfile$/, parseGemfile],
  [/^composer\.json$/, parseComposer],
  [/^Cargo\.toml$/, parseCargo],
];
