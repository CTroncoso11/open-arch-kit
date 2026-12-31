import type { SqlDialect } from '../../convert/to-sql/dialects.js';
import type { RawColumn, RawEntity, RawModel, RawRelation } from '../parse/er-model.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { tableKey } from './rows.js';

export interface CatalogColumn {
  name: string;
  type: string;
  nullable: boolean;
  /** 1-based position in the primary key; absent when the column is not part of it. */
  pk?: number;
  /** Expression of the default value, as the engine writes it. */
  default?: string;
  /** Numbered by the engine: identity, serial, AUTO_INCREMENT or rowid alias. */
  identity?: boolean;
  generated?: { expression: string; stored: boolean };
  /** The only values an enum (or MySQL set) accepts, in order. */
  values?: string[];
  comment?: string;
}

export interface CatalogUnique {
  name?: string;
  columns: string[];
}

export interface CatalogForeignKey {
  name?: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
  /** Absent when it is the default of the engine (no action). */
  onDelete?: ForeignKeyAction;
  onUpdate?: ForeignKeyAction;
}

export type ForeignKeyAction = 'cascade' | 'set null' | 'set default' | 'restrict';

/** One key of an index, in order: a column or an expression. */
export interface CatalogIndexPart {
  column?: string;
  expression?: string;
  desc?: boolean;
  /** Characters indexed of a longer text (MySQL). */
  length?: number;
}

/** An index the engine does not create by itself for a primary key or a unique constraint. */
export interface CatalogIndex {
  name: string;
  unique: boolean;
  parts: CatalogIndexPart[];
  /** Columns stored but not searched by. */
  include?: string[];
  /** Condition of a partial or filtered index. */
  where?: string;
  /** In lower case; absent when it is the usual one of the engine (btree, nonclustered). */
  method?: string;
}

export interface CatalogCheck {
  name?: string;
  expression: string;
}

export interface CatalogTrigger {
  name: string;
  timing: 'before' | 'after' | 'instead of';
  events: ('insert' | 'update' | 'delete' | 'truncate')[];
  /** Function it runs, when the engine keeps it apart. */
  routine?: { schema: string; name: string };
}

export type UseAccess = 'read' | 'write' | 'call';

/** A table, view or routine that a view or a routine works with. */
export interface CatalogUse {
  schema: string;
  name: string;
  access: UseAccess;
}

export interface CatalogView {
  schema: string;
  name: string;
  materialized?: boolean;
  columns: CatalogColumn[];
  indexes?: CatalogIndex[];
  uses: CatalogUse[];
  comment?: string;
}

export interface CatalogParameter {
  /** Absent when the routine does not name it. */
  name?: string;
  type: string;
  mode: 'in' | 'out' | 'inout' | 'variadic';
  /** Has a default value, so callers may leave it out. */
  optional?: boolean;
}

/** A stored procedure or function. Its body is read to find what it uses and never kept. */
export interface CatalogRoutine {
  schema: string;
  name: string;
  kind: 'procedure' | 'function';
  language?: string;
  parameters: CatalogParameter[];
  /** Absent for procedures. */
  returns?: string;
  /** Columns of the rows it returns, when it returns a table. */
  returnsColumns?: CatalogColumn[];
  uses: CatalogUse[];
  comment?: string;
}

export interface CatalogTable {
  schema: string;
  name: string;
  columns: CatalogColumn[];
  uniques: CatalogUnique[];
  /** Columns that are unique in the rows that have them all: for the lines, not a promise about every row. */
  uniquesWhenSet?: string[][];
  foreignKeys: CatalogForeignKey[];
  indexes?: CatalogIndex[];
  checks?: CatalogCheck[];
  triggers?: CatalogTrigger[];
  comment?: string;
}

export interface Catalog {
  dialect: SqlDialect;
  defaultSchema: string;
  tables: CatalogTable[];
  /** Only when the details were asked for. */
  views?: CatalogView[];
  routines?: CatalogRoutine[];
  warnings?: string[];
}

interface JoinCandidate {
  first: CatalogForeignKey;
  second: CatalogForeignKey;
}

const isPk = (column: CatalogColumn): boolean => column.pk !== undefined && column.pk > 0;
const pkColumns = (table: CatalogTable): CatalogColumn[] =>
  table.columns.filter(isPk).sort((a, b) => (a.pk ?? 0) - (b.pk ?? 0));

function targetOf(
  fk: CatalogForeignKey,
  table: CatalogTable,
  inSchema: (schema: string) => CatalogTable | undefined,
  defaultSchema: string,
): CatalogTable | undefined {
  // A key that names its schema points there: a namesake elsewhere is another table.
  const schemas = fk.refSchema ? [fk.refSchema] : [table.schema, defaultSchema];
  for (const schema of schemas) {
    const target = inSchema(schema);
    if (target) return target;
  }
  return undefined;
}

function joinCandidate(table: CatalogTable): JoinCandidate | undefined {
  if (table.foreignKeys.length !== 2) return undefined;
  const pk = pkColumns(table);
  if (pk.length < 2 || pk.length !== table.columns.length) return undefined;
  if (!table.columns.every(isPk)) return undefined;
  const [first, second] = table.foreignKeys;
  if (!first || !second || first.columns.length === 0 || second.columns.length === 0) return undefined;
  const pkNames = new Set(pk.map((column) => column.name));
  const columns = [...first.columns, ...second.columns];
  if (columns.some((column) => !pkNames.has(column))) return undefined;
  if (new Set(columns).size !== columns.length) return undefined;
  return columns.length === pk.length ? { first, second } : undefined;
}

/** A unique index over plain columns holds for every row, like a unique constraint. */
function uniquesOf(table: CatalogTable): CatalogUnique[] {
  const indexed = (table.indexes ?? [])
    .filter((index) => index.unique && index.where === undefined && index.parts.every((part) => part.column !== undefined && part.length === undefined))
    .map((index) => ({ columns: index.parts.map((part) => part.column ?? '') }));
  return [...table.uniques, ...indexed];
}

function uniqueColumnSet(table: CatalogTable, fkColumns: readonly string[]): boolean {
  const fkSet = new Set(fkColumns);
  if (fkSet.size === 0) return false;
  const pk = pkColumns(table).map((column) => column.name);
  if (pk.length > 0 && pk.every((column) => fkSet.has(column))) return true;
  return [...uniquesOf(table).map((unique) => unique.columns), ...(table.uniquesWhenSet ?? [])].some((unique) => {
    const columns = [...new Set(unique)];
    return columns.length > 0 && columns.every((column) => fkSet.has(column));
  });
}

const sameColumns = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && new Set(a).size === new Set(b).size && a.every((column) => b.includes(column));

/** The index an engine such as MySQL makes on its own to back a foreign key says nothing more than the key. */
function backsForeignKey(index: CatalogIndex, table: CatalogTable): boolean {
  if (index.unique || index.where !== undefined || index.method !== undefined || index.include?.length) return false;
  if (index.parts.some((part) => part.column === undefined || part.desc || part.length !== undefined)) return false;
  const columns = index.parts.map((part) => part.column ?? '');
  return table.foreignKeys.some((fk) => (index.name === fk.name || index.name === fk.columns[0]) && sameColumns(columns, fk.columns));
}

const actionsOf = (fk: CatalogForeignKey): string =>
  [fk.onDelete && `on delete ${fk.onDelete}`, fk.onUpdate && `on update ${fk.onUpdate}`].filter(Boolean).join(', ');

/** Whether drawing the join table as one line would hide something the catalog says about it. */
function foldingLoses(table: CatalogTable, { first, second }: JoinCandidate, used: ReadonlySet<string>): boolean {
  const key = pkColumns(table).map((column) => column.name);
  return (
    used.has(tableKey(table.schema, table.name)) ||
    (table.triggers?.length ?? 0) > 0 ||
    table.uniques.some((unique) => !sameColumns(unique.columns, key)) ||
    (table.indexes ?? []).some((index) => !backsForeignKey(index, table)) ||
    actionsOf(first) !== actionsOf(second)
  );
}

/**
 * The foreign key with the names of the catalog: SQLite, MySQL and SQL Server let a reference be written in another case.
 */
function resolveTargets(catalog: Catalog): (fk: CatalogForeignKey, table: CatalogTable) => CatalogTable | undefined {
  const exact = new Map<string, CatalogTable>();
  const folded = new Map<string, CatalogTable | null>();
  for (const table of catalog.tables) {
    exact.set(tableKey(table.schema, table.name), table);
    const lower = tableKey(table.schema, table.name).toLowerCase();
    folded.set(lower, folded.has(lower) ? null : table);
  }
  return (fk, table) =>
    targetOf(fk, table, (schema) => exact.get(tableKey(schema, fk.refTable)), catalog.defaultSchema) ??
    (catalog.dialect === 'postgres'
      ? undefined
      : targetOf(fk, table, (schema) => folded.get(tableKey(schema, fk.refTable).toLowerCase()) ?? undefined, catalog.defaultSchema));
}

function refColumnsOf(fk: CatalogForeignKey, target: CatalogTable): string[] {
  return fk.refColumns.map((name) => {
    if (target.columns.some((column) => column.name === name)) return name;
    return target.columns.find((column) => column.name.toLowerCase() === name.toLowerCase())?.name ?? name;
  });
}

const NOTE_MAX = 60;

function clip(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > NOTE_MAX ? `${line.slice(0, NOTE_MAX - 1).trimEnd()}…` : line;
}

function indexText(index: CatalogIndex): string {
  const parts = index.parts.map((part) => {
    const name = part.column ?? part.expression ?? '';
    return `${name}${part.length === undefined ? '' : `(${part.length})`}${part.desc ? ' desc' : ''}`;
  });
  return [
    index.name,
    `(${parts.join(', ')})`,
    index.unique ? 'unique' : '',
    index.method ? `using ${index.method}` : '',
    index.include?.length ? `include (${index.include.join(', ')})` : '',
    index.where ? `where ${index.where}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function noteOf(column: CatalogColumn, indexes: readonly CatalogIndex[] = []): string | undefined {
  const notes = [
    column.identity ? 'identity' : column.default !== undefined ? `default ${column.default}` : '',
    column.generated ? `generated${column.generated.stored ? ' stored' : ''} as ${column.generated.expression}` : '',
    column.values?.length ? `enum: ${column.values.join(', ')}` : '',
    ...indexes.filter((index) => index.parts[0]?.column === column.name).map(indexText),
  ].filter(Boolean);
  return notes.length > 0 ? clip(notes.join(' · ')) : undefined;
}

function rawColumn(column: CatalogColumn, indexes?: readonly CatalogIndex[], unique = false): RawColumn {
  const pk = isPk(column);
  const type = column.type.trim();
  const note = noteOf(column, indexes);
  return {
    name: column.name,
    ...(type !== '' && { type }),
    ...(pk && { pk: true }),
    ...(!pk && unique && { unique: true }),
    ...(column.nullable && !pk && { nullable: true }),
    ...(note !== undefined && { note }),
  };
}

function routineColumns(routine: CatalogRoutine): RawColumn[] {
  const columns = routine.parameters.map((parameter, i): RawColumn => {
    const note = [parameter.mode === 'in' ? '' : parameter.mode, parameter.optional ? 'optional' : ''].filter(Boolean).join(', ');
    return { name: parameter.name || `$${i + 1}`, type: parameter.type, ...(note !== '' && { note }) };
  });
  const table = routine.returnsColumns ?? [];
  const type = routine.returns ?? (table.length > 0 ? 'table' : undefined);
  if (routine.kind !== 'function' || type === undefined) return columns;
  let name = 'returns';
  for (let n = 2; columns.some((column) => column.name === name); n++) name = `returns_${n}`;
  const note = table.map((column) => `${column.name} ${column.type}`.trim()).join(', ');
  return [...columns, { name, type, ...(note !== '' && { note: clip(note) }) }];
}

/** Hands out names that no other entity has: a second one would vanish from the diagram. */
function namer(): (...wanted: string[]) => string {
  const taken = new Set<string>();
  return (...wanted) => {
    let name = wanted.find((candidate) => !taken.has(candidate));
    const base = wanted[wanted.length - 1] ?? '';
    for (let n = 2; name === undefined; n++) if (!taken.has(`${base}_${n}`)) name = `${base}_${n}`;
    taken.add(name);
    return name;
  };
}

const ACCESS_ORDER: readonly UseAccess[] = ['read', 'write', 'call'];

interface DatabaseObject {
  name: string;
  uses: readonly CatalogUse[];
}

/** One line from each view or routine to each object it works with, saying every way it does. */
function useRelations(objects: readonly DatabaseObject[], data: ReadonlyMap<string, string>, routines: ReadonlyMap<string, string[]>): RawRelation[] {
  const words = modelTexts().uses;
  return objects.flatMap(({ name: from, uses }) => {
    const targets = new Map<string, Set<UseAccess>>();
    for (const use of uses) {
      const key = tableKey(use.schema, use.name);
      const relation = data.get(key);
      // The catalog does not say which overload is called, so each one gets the line.
      const found = use.access !== 'call' && relation !== undefined ? [relation] : (routines.get(key) ?? []);
      for (const to of found) targets.set(to, (targets.get(to) ?? new Set()).add(use.access));
    }
    return [...targets].map(
      ([to, accesses]): RawRelation => ({
        from,
        to,
        kind: 'use',
        columns: [],
        optional: false,
        label: ACCESS_ORDER.filter((access) => accesses.has(access)).map((access) => words[access]).join(', '),
      }),
    );
  });
}

/**
 * Turns a normalized database catalog into the RawModel used by erDiagram.
 * Join tables whose primary key is exactly two foreign keys and nothing else are folded into N:N relations.
 * Views and routines, when the catalog has them, become entities with a line to each object they use.
 */
export function catalogToModel(catalog: Catalog, warnings?: string[]): RawModel {
  let notes: string[];
  if (warnings) notes = warnings;
  else {
    catalog.warnings ??= [];
    notes = catalog.warnings;
  }

  const tables = new Map<string, CatalogTable>();
  for (const table of catalog.tables) tables.set(tableKey(table.schema, table.name), table);

  const candidates = new Map<string, JoinCandidate>();
  for (const table of catalog.tables) {
    const candidate = joinCandidate(table);
    if (candidate) candidates.set(tableKey(table.schema, table.name), candidate);
  }

  const find = resolveTargets(catalog);
  const views = catalog.views ?? [];
  const routines = catalog.routines ?? [];
  const used = new Set([...views, ...routines].flatMap((object) => object.uses.map((use) => tableKey(use.schema, use.name))));
  for (const table of catalog.tables) {
    for (const fk of table.foreignKeys) {
      const target = find(fk, table);
      if (target && target !== table) used.add(tableKey(target.schema, target.name));
    }
  }

  const folded = new Set<string>();
  for (const [key, candidate] of candidates) {
    const table = tables.get(key);
    if (!table || foldingLoses(table, candidate, used)) continue;
    const first = find(candidate.first, table);
    const second = find(candidate.second, table);
    if (!first || !second || first === table || second === table) continue;
    const firstKey = tableKey(first.schema, first.name);
    const secondKey = tableKey(second.schema, second.name);
    if (candidates.has(firstKey) || candidates.has(secondKey)) continue;
    folded.add(key);
  }

  const schemas = new Set([...catalog.tables, ...views, ...routines].map((object) => object.schema || catalog.defaultSchema));
  const qualify = schemas.size > 1;
  const nameOf = (object: { schema: string; name: string }): string =>
    qualify ? `${object.schema || catalog.defaultSchema}.${object.name}` : object.name;

  const claim = namer();
  const names = new Map<string, string>();
  for (const table of catalog.tables) {
    const key = tableKey(table.schema, table.name);
    if (!folded.has(key)) names.set(key, claim(nameOf(table)));
  }

  const entities: RawEntity[] = [];
  for (const table of catalog.tables) {
    const key = tableKey(table.schema, table.name);
    const name = names.get(key);
    if (!name) continue;
    const singleUnique = new Set(
      uniquesOf(table)
        .map((unique) => [...new Set(unique.columns)])
        .filter((columns) => columns.length === 1)
        .map((columns) => columns[0] ?? ''),
    );
    const columns = table.columns.map((column) => rawColumn(column, table.indexes, singleUnique.has(column.name)));
    entities.push({ name, file: `database:${table.schema}.${table.name}`, columns });
  }

  const relations: RawRelation[] = [];
  const joins: { line: RawRelation; table: string; pair: string }[] = [];
  for (const table of catalog.tables) {
    const key = tableKey(table.schema, table.name);
    const candidate = candidates.get(key);
    if (folded.has(key) && candidate) {
      const first = find(candidate.first, table);
      const second = find(candidate.second, table);
      if (!first || !second) continue;
      const from = names.get(tableKey(first.schema, first.name));
      const to = names.get(tableKey(second.schema, second.name));
      if (!from || !to) continue;
      relations.push({
        from,
        to,
        kind: 'many-to-many',
        columns: [...candidate.first.columns, ...candidate.second.columns],
        optional: false,
        ...(actionsOf(candidate.first) && { note: actionsOf(candidate.first) }),
      });
      const line = relations[relations.length - 1];
      const [left = from, right = to] = [from, to].sort();
      if (line) joins.push({ line, table: nameOf(table), pair: tableKey(left, right) });
      notes.push(serverTexts().discover.joinTableFolded(nameOf(table), from, to));
      continue;
    }
    const source = names.get(key);
    if (!source) continue;
    for (const fk of table.foreignKeys) {
      const target = find(fk, table);
      const targetName = target ? names.get(tableKey(target.schema, target.name)) : undefined;
      if (!target || !targetName) {
        const ref = `${fk.refSchema || table.schema || catalog.defaultSchema}.${fk.refTable}`;
        notes.push(
          serverTexts().discover.foreignKeySkipped(source, ref),
        );
        continue;
      }
      const optional = fk.columns.some((name) => table.columns.find((column) => column.name === name)?.nullable === true);
      relations.push({
        from: source,
        to: targetName,
        kind: uniqueColumnSet(table, fk.columns) ? 'one-to-one' : 'many-to-one',
        columns: [...fk.columns],
        refColumns: refColumnsOf(fk, target),
        optional,
        ...(actionsOf(fk) && { note: actionsOf(fk) }),
      });
    }
  }

  for (const { line, table, pair } of joins) if (joins.filter((join) => join.pair === pair).length > 1) line.via = table;

  const data = new Map(names);
  const viewNames = views.map((view) => {
    const name = claim(nameOf(view));
    data.set(tableKey(view.schema, view.name), name);
    entities.push({
      name,
      file: `database:${view.schema}.${view.name}`,
      kind: 'view',
      stereotype: view.materialized ? 'materialized view' : 'view',
      columns: view.columns.map((column) => rawColumn(column, view.indexes)),
    });
    return { name, uses: view.uses };
  });

  const overloads = new Map<string, CatalogRoutine[]>();
  for (const routine of routines) {
    const key = tableKey(routine.schema, routine.name);
    overloads.set(key, [...(overloads.get(key) ?? []), routine]);
  }
  const routineNames = new Map<string, string[]>();
  const routineObjects: DatabaseObject[] = [];
  for (const [key, group] of overloads) {
    for (const routine of group) {
      const base = nameOf(routine);
      const signature = `(${routine.parameters.map((parameter) => parameter.type).join(', ')})`;
      const name = group.length > 1 ? claim(`${base}${signature}`) : claim(base, `${base}()`);
      routineNames.set(key, [...(routineNames.get(key) ?? []), name]);
      entities.push({ name, file: `database:${routine.schema}.${routine.name}`, kind: 'routine', stereotype: routine.kind, columns: routineColumns(routine) });
      routineObjects.push({ name, uses: routine.uses });
    }
  }
  relations.push(...useRelations([...viewNames, ...routineObjects], data, routineNames));

  return { source: 'database', entities, relations };
}
