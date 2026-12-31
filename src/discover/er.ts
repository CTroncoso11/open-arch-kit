import type { z } from 'zod';
import type { ErSpecSchema } from 'oak-format/engine/types.js';
import { byText, uniqueId, type SourceFile } from './model.js';
import { readDjangoModel } from './parse/er-django.js';
import type { DataModelSource, ModelReader, RawEntity, RawModel, RawRelation } from './parse/er-model.js';
import { readOrmModel } from './parse/er-orm-ts.js';
import { readPrismaModel } from './parse/er-prisma.js';
import { readSqlModel } from './parse/er-sql.js';
import { isSchemaFile, listRepoFiles, readRepo, readTextFile } from './walk.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { convertTexts } from '../i18n/convert.js';
import type { ErInput } from '../convert/shared.js';
import type { ColumnInput, EntityInput, RelationInput } from '../convert/mermaid/er.js';

export type { DataModelSource, RawModel } from './parse/er-model.js';

export interface ErDiagram {
  source: DataModelSource;
  spec: ErInput;
  /** What the drawing leaves out. */
  warnings?: string[];
}

interface ErOptions {
  /** Shown in the title. */
  name?: string;
  maxFiles?: number;
}

/** First family that finds entities wins: an ORM schema over the SQL it generates. */
const READERS: ModelReader[] = [readPrismaModel, readOrmModel, readDjangoModel, readSqlModel];
const MAX_SCHEMA_BYTES = 1024 * 1024;
const MAX_SCHEMA_FILES = 500;
const MAX_COLUMNS = 30;

/** The data model of the first family that has one, or undefined. */
async function readDataModel(files: SourceFile[]): Promise<RawModel | undefined> {
  for (const read of READERS) {
    const model = await read(files);
    if (model && model.entities.length > 0) return model;
  }
  return undefined;
}

/** `.prisma` and `.sql` files outside dependency, hidden and test folders (readRepo does not read them). */
export async function readSchemaFiles(dir: string): Promise<SourceFile[]> {
  const files: SourceFile[] = [];
  for (const path of (await listRepoFiles(dir, isSchemaFile)).slice(0, MAX_SCHEMA_FILES)) {
    const content = await readTextFile(dir, path, MAX_SCHEMA_BYTES);
    if (content !== undefined) files.push({ path, content });
  }
  return files;
}

function idsOf(entities: RawEntity[]): Map<string, string> {
  const taken = new Set<string>();
  const ids = new Map<string, string>();
  for (const e of entities) {
    if (ids.has(e.name)) continue;
    const clean = e.name.replace(/[^A-Za-z0-9_.-]/g, '_');
    // The signature of an overloaded routine reads badly with one "_" for each symbol.
    ids.set(e.name, uniqueId((e.kind ? clean.replace(/_+/g, '_').replace(/_$/, '') : clean) || 'tabla', taken, '_'));
  }
  return ids;
}

function columnsOf(e: RawEntity, keys: Set<string>, used: Set<string>): ColumnInput[] {
  const columns = e.columns.map((c): ColumnInput => {
    const key = c.pk ? 'pk' : keys.has(c.name) ? 'fk' : c.unique ? 'uk' : undefined;
    return { name: c.name, ...(c.type && { type: c.type }), ...(key && { key }), ...(c.nullable && { nullable: true }), ...(c.note && { note: c.note }) };
  });
  if (columns.length <= MAX_COLUMNS) return columns;
  // The last row of a routine is what it returns: a long parameter list must not drop it.
  const last = e.kind === 'routine' ? e.columns.length - 1 : -1;
  const isKey = e.columns.map((c, i) => i === last || c.pk === true || c.unique === true || keys.has(c.name) || used.has(c.name));
  const keyCount = isKey.filter(Boolean).length;
  const room = Math.max(0, MAX_COLUMNS - 1 - keyCount);
  const kept: ColumnInput[] = [];
  let filled = 0;
  for (let i = 0; i < columns.length; i++) {
    const column = columns[i];
    if (!column) continue;
    if (isKey[i]) kept.push(column);
    else if (filled < room) {
      kept.push(column);
      filled++;
    }
  }
  const omitted = columns.length - kept.length;
  return omitted > 0 ? [...kept, { name: serverTexts().discover.more(omitted) }] : kept;
}

function relationKeyOf(
  r: RawRelation,
  parent: RawEntity | undefined,
  child: RawEntity | undefined,
): { fromColumns: string[]; toColumns: string[] } | undefined {
  if (r.columns.length === 0 || !parent || !child) return undefined;
  if (!r.columns.every((name) => child.columns.some((c) => c.name === name))) return undefined;
  if (r.refColumns !== undefined) {
    if (r.refColumns.length !== r.columns.length) return undefined;
    if (!r.refColumns.every((name) => parent.columns.some((c) => c.name === name))) return undefined;
    return { fromColumns: [...r.refColumns], toColumns: [...r.columns] };
  }
  const pk = parent.columns.filter((c) => c.pk).map((c) => c.name);
  if (pk.length !== r.columns.length) return undefined;
  return { fromColumns: pk, toColumns: [...r.columns] };
}

/** Parent → child for a foreign key, either way round for many-to-many. */
function relationOf(r: RawRelation, ids: Map<string, string>, entities: Map<string, RawEntity>): RelationInput | undefined {
  const child = ids.get(r.from);
  const parent = ids.get(r.to);
  if (child === undefined || parent === undefined) return undefined;
  if (r.kind === 'use') return { from: child, to: parent, fromCard: 'none', toCard: 'none' };
  if (r.kind === 'many-to-many') {
    const [from, to] = [child, parent].sort(byText);
    return { from: from ?? child, to: to ?? parent, fromCard: 'zero-many', toCard: 'zero-many' };
  }
  const childEntity = entities.get(r.from);
  const parentEntity = entities.get(r.to);
  const pk = new Set(childEntity?.columns.filter((c) => c.pk).map((c) => c.name));
  const identifying = r.columns.length > 0 && r.columns.every((c) => pk.has(c));
  const relation: RelationInput = {
    from: parent,
    to: child,
    fromCard: r.optional ? 'zero-one' : 'one',
    toCard: r.kind === 'one-to-one' ? 'zero-one' : 'zero-many',
    ...(identifying && { identifying }),
  };
  const key = relationKeyOf(r, parentEntity, childEntity);
  return key ? { ...relation, ...key } : relation;
}

/** One relation per foreign key; many-to-many and relations without columns stay one per pair. */
function relationsOf(model: RawModel, ids: Map<string, string>): RelationInput[] {
  const entities = new Map(model.entities.map((e) => [e.name, e]));
  const seen = new Map<string, number>();
  const pending: { relation: RelationInput; pair: string; label: string; own?: string; notes: Set<string> }[] = [];
  for (const r of model.relations) {
    const relation = relationOf(r, ids, entities);
    if (!relation) continue;
    const pair = `${relation.from}\u0000${relation.to}`;
    const bound = r.kind !== 'many-to-many' && r.columns.length > 0;
    const key = bound ? `${pair}\u0000${[...r.columns].sort(byText).join('\u0000')}` : `${pair}\u0000${r.via ?? ''}`;
    const known = seen.get(key);
    if (known !== undefined) {
      if (r.note) pending[known]?.notes.add(r.note);
      continue;
    }
    seen.set(key, pending.length);
    const label = r.label ?? r.via ?? r.columns.join(', ');
    pending.push({ relation, pair, label, ...(r.kind === 'use' && { own: label }), notes: new Set(r.note ? [r.note] : []) });
  }
  const perPair = new Map<string, number>();
  for (const { pair } of pending) perPair.set(pair, (perPair.get(pair) ?? 0) + 1);
  return pending
    .map(({ relation, pair, label, own, notes }) => {
      const shown = [(perPair.get(pair) ?? 0) > 1 ? label : own, ...notes].filter(Boolean).join(' · ');
      return shown ? { ...relation, label: shown } : relation;
    })
    .sort((a, b) => byText(a.from, b.from) || byText(a.to, b.to));
}

/** The ER diagram of a data model: entities with their columns and keys, relations with crow's-foot ends. */
export function erDiagram(model: RawModel, opts: ErOptions = {}): ErDiagram {
  const ids = idsOf(model.entities);
  const relations = relationsOf(model, ids);
  const keys = new Map<string, Set<string>>();
  for (const r of model.relations) if (r.kind === 'many-to-one' || r.kind === 'one-to-one') keys.set(r.from, new Set([...(keys.get(r.from) ?? []), ...r.columns]));
  const used = new Map<string, Set<string>>();
  const protect = (entityId: string, names: readonly string[] | undefined): void => {
    if (!names) return;
    const set = used.get(entityId) ?? new Set<string>();
    for (const name of names) set.add(name);
    used.set(entityId, set);
  };
  for (const relation of relations) {
    protect(relation.from, relation.fromColumns);
    protect(relation.to, relation.toColumns);
  }
  const entities = model.entities
    .filter((e, i, all) => all.findIndex((x) => x.name === e.name) === i)
    .map((e): EntityInput => {
      const id = ids.get(e.name) ?? e.name;
      return {
        id,
        ...(e.kind && { kind: e.kind }),
        ...(e.stereotype && { stereotype: e.stereotype }),
        ...(id !== e.name && { label: e.name }),
        columns: columnsOf(e, keys.get(e.name) ?? new Set(), used.get(id) ?? new Set()),
      };
    })
    .sort((a, b) => byText(a.id, b.id));
  const repeated = new Set(model.repeated);
  model.entities.forEach((e, i, all) => {
    if (all.findIndex((x) => x.name === e.name) !== i) repeated.add(e.name);
  });
  const texts = convertTexts().database;
  const warnings = [
    ...(repeated.size > 0 ? [texts.repeatedModels([...repeated].join(', '))] : []),
    ...(model.unclear ? [texts.unclearKeys(model.unclear.join(', '))] : []),
  ];
  return {
    source: model.source,
    ...(warnings.length > 0 && { warnings }),
    spec: {
      type: 'er',
      title: serverTexts().discover.dataTitle(opts.name ?? 'repo'),
      lead: serverTexts().discover.fromSource(serverTexts().discover.source[model.source]),
      entities,
      relations,
    },
  };
}

/** The ER diagram of in-memory files (sources and schema files), or undefined when they hold no data model. */
export async function erDiagramOfFiles(files: SourceFile[], opts: ErOptions = {}): Promise<ErDiagram | undefined> {
  const model = await readDataModel(files);
  return model ? erDiagram(model, opts) : undefined;
}

/** Reads the repository at `dir` and returns its ER diagram, or undefined when it has no data model. */
export async function extractEr(dir: string, opts: ErOptions = {}): Promise<ErDiagram | undefined> {
  const [read, schema] = await Promise.all([readRepo(dir, { maxFiles: opts.maxFiles }), readSchemaFiles(dir)]);
  return erDiagramOfFiles([...read.files, ...schema], opts);
}
