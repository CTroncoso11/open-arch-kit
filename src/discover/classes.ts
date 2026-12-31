import type { z } from 'zod';
import type { ClassRelationKind, ClassSpecSchema } from 'oak-format/engine/types.js';
import { ROOT_DIR, byText, dirOf, partSlug, toPosix, uniqueId, type SourceFile } from './model.js';
import type { ClassReader, RawClass, RawField, RawMethod, Visibility } from './parse/class-model.js';
import { readCSharpClasses, readJavaClasses } from './parse/classes-java-cs.js';
import { readPythonClasses } from './parse/classes-py.js';
import { readJavaScriptClasses, readTsxClasses, readTypeScriptClasses } from './parse/classes-ts.js';
import { isProductionSource } from './walk.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import type { ClassInput } from '../convert/shared.js';
import type { ClassItemInput, RelationInput, NamespaceInput } from '../convert/mermaid/class.js';

export type { RawClass } from './parse/class-model.js';

/** One class diagram; `module` is set when the repository was split by top folder. */
export interface ClassDiagram {
  module?: string;
  spec: ClassInput;
}

interface ClassOptions {
  /** Above this many classes there is one diagram per top module. Default 40. */
  maxClasses?: number;
  /** Shown in the titles. */
  name?: string;
}

const DEFAULT_MAX_CLASSES = 40;
const MAX_MEMBERS = 15;
const MAX_MEMBER_CHARS = 90;
const READERS: [RegExp, ClassReader][] = [
  [/\.[cm]?ts$/, readTypeScriptClasses],
  [/\.tsx$/, readTsxClasses],
  [/\.(?:[cm]?js|jsx)$/, readJavaScriptClasses],
  [/\.py$/, readPythonClasses],
  [/\.java$/, readJavaClasses],
  [/\.cs$/, readCSharpClasses],
];
const VIS: Record<Visibility, string> = { public: '+', private: '-', protected: '#', package: '~' };
const STRENGTH: ClassRelationKind[] = ['inheritance', 'implementation', 'composition', 'aggregation', 'association', 'dependency'];
const COLLECTIONS = new Set([
  'Array', 'ReadonlyArray', 'Set', 'ReadonlySet', 'Map', 'ReadonlyMap', 'WeakMap', 'WeakSet', 'Record',
  'List', 'ArrayList', 'LinkedList', 'Collection', 'Iterable', 'Queue', 'Deque', 'Stack', 'HashMap', 'HashSet', 'TreeMap', 'TreeSet',
  'IEnumerable', 'IList', 'ICollection', 'IReadOnlyList', 'IReadOnlyCollection', 'Dictionary', 'IDictionary', 'IReadOnlyDictionary',
  'list', 'dict', 'set', 'frozenset', 'tuple', 'Sequence', 'Mapping', 'Dict', 'Tuple', 'FrozenSet',
]);
const IDENT = /[A-Za-z_$][\w$]*/g;

const readerOf = (path: string): ClassReader | undefined => READERS.find(([re]) => re.test(path))?.[1];

const DOTNET_PROJECT = /\.csproj$/i;

/** The folder of the project a file is in: two projects may have each its own class with the same full name. */
function projectOf(path: string, projects: ReadonlySet<string>): string {
  let dir = dirOf(path);
  // The folder of a root is the root itself.
  while (!projects.has(dir) && dirOf(dir) !== dir) dir = dirOf(dir);
  return dir;
}

const signatureOf = (m: RawMethod): string => `${m.name}(${m.params.map((p) => p.type).join()})`;

/** One class for all the parts of a C# `partial` one, in the place of the first part. */
function joinParts(classes: RawClass[], projects: ReadonlySet<string>): RawClass[] {
  const whole = new Map<string, RawClass>();
  return classes.filter((part) => {
    if (part.partOf === undefined) return true;
    const key = `${projectOf(part.file, projects)}\u0000${part.partOf}`;
    const first = whole.get(key);
    if (!first) {
      whole.set(key, part);
      return true;
    }
    first.isAbstract ||= part.isAbstract;
    first.bases.push(...part.bases.filter((name) => !first.bases.includes(name)));
    first.fields.push(...part.fields);
    const declared = new Set(first.methods.filter((m) => m.isPartial).map(signatureOf));
    first.methods.push(...part.methods.filter((m) => !m.isPartial || !declared.has(signatureOf(m))));
    return false;
  });
}

/** Every class, interface and enum of the production sources, sorted by file and line. */
export async function readClasses(files: SourceFile[]): Promise<RawClass[]> {
  const out: RawClass[] = [];
  for (const file of files) {
    const path = toPosix(file.path);
    const read = isProductionSource(path) ? readerOf(path) : undefined;
    if (read) out.push(...((await read(path, file.content)) ?? []));
  }
  const projects = new Set(files.filter((file) => DOTNET_PROJECT.test(file.path)).map((file) => dirOf(toPosix(file.path))));
  return joinParts(
    out.sort((a, b) => byText(a.file, b.file) || a.line - b.line),
    projects,
  );
}

interface Entry {
  raw: RawClass;
  id: string;
  dir: string;
}

function entriesOf(classes: RawClass[]): Entry[] {
  const count = new Map<string, number>();
  for (const c of classes) count.set(c.name, (count.get(c.name) ?? 0) + 1);
  const taken = new Set<string>();
  return classes.map((raw) => {
    const dir = dirOf(raw.file);
    const safe = raw.name.replace(/[^A-Za-z0-9_.-]/g, '_') || 'Clase';
    const base = (count.get(raw.name) ?? 0) > 1 ? `${dir === ROOT_DIR ? 'raiz' : partSlug(dir)}.${safe}` : safe;
    return { raw, id: uniqueId(base, taken), dir };
  });
}

/** Finds the class a name refers to from `from`: same file first, then same folder, then anywhere. */
function resolver(entries: Entry[]): (name: string, from: Entry) => Entry | undefined {
  const byName = new Map<string, Entry[]>();
  for (const e of entries) byName.set(e.raw.name, [...(byName.get(e.raw.name) ?? []), e]);
  return (name, from) => {
    const found = byName.get(name) ?? [];
    return found.find((e) => e.raw.file === from.raw.file) ?? found.find((e) => e.dir === from.dir) ?? found[0];
  };
}

const typesIn = (type: string | undefined): string[] => [...new Set(type?.match(IDENT) ?? [])];

/** A field holds many X when its type is `X[]` or a collection of X (`List<X>`, `Map<K, X>`, `list[X]`…). */
function holdsMany(type: string, name: string): boolean {
  const head = type.replace(/^readonly\s+/, '').match(IDENT)?.[0];
  return head === name ? type.includes('[]') : head !== undefined && COLLECTIONS.has(head);
}

function relationsOf(entries: Entry[]): RelationInput[] {
  const resolve = resolver(entries);
  const best = new Map<string, RelationInput>();
  const add = (from: Entry, name: string, kind: ClassRelationKind, extra: Partial<RelationInput> = {}): void => {
    const to = resolve(name, from);
    if (!to || to === from) return;
    const key = `${from.id}\u0000${to.id}`;
    const cur = best.get(key);
    if (cur && STRENGTH.indexOf(cur.kind ?? 'association') <= STRENGTH.indexOf(kind)) return;
    best.set(key, { from: from.id, to: to.id, kind, ...extra });
  };
  for (const e of entries) {
    const c = e.raw;
    for (const base of c.bases) {
      const target = resolve(base, e);
      add(e, base, target?.raw.kind === 'interface' && c.kind !== 'interface' ? 'implementation' : 'inheritance');
    }
    for (const name of c.implements) add(e, name, 'implementation');
    for (const f of c.fields) {
      for (const name of typesIn(f.type)) {
        if (f.type !== undefined && holdsMany(f.type, name)) add(e, name, 'composition', { fromCard: '1', toCard: '*' });
        else add(e, name, 'association');
      }
    }
    for (const m of c.methods) for (const t of [...m.params.map((p) => p.type), m.returns]) for (const name of typesIn(t)) add(e, name, 'dependency');
  }
  return [...best.values()].sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
}

const clip = (text: string): string => (text.length > MAX_MEMBER_CHARS ? `${text.slice(0, MAX_MEMBER_CHARS - 1)}…` : text);

function capped(lines: string[]): string[] {
  if (lines.length <= MAX_MEMBERS) return lines;
  return [...lines.slice(0, MAX_MEMBERS - 1), serverTexts().discover.more(lines.length - MAX_MEMBERS + 1)];
}

/** A field declared twice (class annotation and `self.x =` in Python) is kept once, with its type when one has it. */
function uniqueFields(fields: RawField[]): RawField[] {
  const byName = new Map<string, RawField>();
  for (const f of fields) if (!byName.has(f.name) || (byName.get(f.name)?.type === undefined && f.type !== undefined)) byName.set(f.name, f);
  return [...byName.values()];
}

const fieldLine = (f: RawField): string => clip(`${VIS[f.visibility]} ${f.name.replace(/^#/, '')}${f.type !== undefined ? `: ${f.type}` : ''}${f.isStatic ? '$' : ''}`);

function methodLine(m: RawMethod, owner: RawClass): string {
  const params = m.params.map((p) => (p.type !== undefined ? `${p.name}: ${p.type}` : p.name)).join(', ');
  const mark = m.isStatic ? '$' : m.isAbstract && owner.kind === 'class' ? '*' : '';
  return `${clip(`${VIS[m.visibility]} ${m.name}(${params})${m.returns !== undefined ? `: ${m.returns}` : ''}`)}${mark}`;
}

function stereotypeOf(c: RawClass): string | undefined {
  if (c.kind !== 'class') return c.kind;
  return c.isAbstract ? 'abstract' : undefined;
}

function itemOf(e: Entry): ClassItemInput {
  const c = e.raw;
  const stereotype = stereotypeOf(c);
  const attributes = c.kind === 'enum' ? c.values : uniqueFields(c.fields).map(fieldLine);
  const methods = c.methods.filter((m) => !m.isConstructor).map((m) => methodLine(m, c));
  return {
    id: e.id,
    ...(e.id !== c.name && { label: c.name }),
    ...(stereotype !== undefined && { stereotype }),
    attributes: capped(attributes),
    methods: capped(methods),
  };
}

function namespacesOf(entries: Entry[], taken: Set<string>): NamespaceInput[] | undefined {
  const dirs = new Map<string, string[]>();
  for (const e of entries) dirs.set(e.dir, [...(dirs.get(e.dir) ?? []), e.id]);
  if (dirs.size < 2) return undefined;
  return [...dirs].sort(([a], [b]) => byText(a, b)).map(([dir, classes]) => ({ id: uniqueId(`ns-${partSlug(dir)}`, taken), title: dir, classes }));
}

function specOf(entries: Entry[], relations: RelationInput[], title: string): ClassInput {
  const ids = new Set(entries.map((e) => e.id));
  const namespaces = namespacesOf(entries, new Set(ids));
  return {
    type: 'class',
    title,
    lead: serverTexts().discover.fromCode,
    direction: 'down',
    classes: entries.map(itemOf),
    relations: relations.filter((r) => ids.has(r.from) && ids.has(r.to)),
    ...(namespaces && { namespaces }),
  };
}

const segments = (dir: string): string[] => (dir === ROOT_DIR ? [] : dir.split('/'));

/** Splits by folder, one level deeper each time, until each group has at most `max` classes or cannot be split. */
function byModule(entries: Entry[], max: number, name: string, from = 0): [string, Entry[]][] {
  const all = entries.map((e) => segments(e.dir));
  const deepest = Math.max(0, ...all.map((s) => s.length));
  for (let level = from; level < deepest; level++) {
    const groups = new Map<string, Entry[]>();
    entries.forEach((e, i) => {
      const key = (all[i] ?? []).slice(0, level + 1).join('/') || ROOT_DIR;
      groups.set(key, [...(groups.get(key) ?? []), e]);
    });
    if (groups.size > 1) return [...groups].flatMap(([key, group]) => (group.length > max ? byModule(group, max, key, level + 1) : [[key, group]]));
  }
  return [[name, entries]];
}

/** Class diagrams of already parsed classes: one, or one per module (folder) when there are more than `maxClasses`. */
export function classDiagrams(classes: RawClass[], opts: ClassOptions = {}): ClassDiagram[] {
  if (classes.length === 0) return [];
  const entries = entriesOf(classes);
  const relations = relationsOf(entries);
  const title = serverTexts().discover.classesTitle(opts.name ?? 'repo');
  const groups = byModule(entries, opts.maxClasses ?? DEFAULT_MAX_CLASSES, ROOT_DIR);
  if (entries.length <= (opts.maxClasses ?? DEFAULT_MAX_CLASSES) || groups.length === 1) return [{ spec: specOf(entries, relations, title) }];
  return groups
    .sort(([a], [b]) => byText(a, b))
    .map(([module, group]) => ({ module, spec: specOf(group, relations, `${title} · ${module}`) }));
}

/** Class diagrams of in-memory files. */
export async function classDiagramsOfFiles(files: SourceFile[], opts: ClassOptions = {}): Promise<ClassDiagram[]> {
  return classDiagrams(await readClasses(files), opts);
}
