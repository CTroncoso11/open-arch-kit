import type {
  Catalog,
  CatalogCheck,
  CatalogColumn,
  CatalogForeignKey,
  CatalogIndex,
  CatalogIndexPart,
  CatalogTable,
  CatalogTrigger,
  CatalogView,
  ForeignKeyAction,
} from './catalog.js';
import type { CatalogFilter, DetailContext, QueryFn } from './reader.js';
import { flagValue, numberAt, sameNameIgnoringCase, textAt, type QueryRow } from './rows.js';
import { onlyNotNull } from './not-null-filter.js';
import { parenPairs, tokensOf, usesFinder, type KnownObject, type SqlToken } from './uses.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

const SCHEMA = 'main';

const literal = (text: string): string => `'${text.replaceAll("'", "''")}'`;
/** SQLite ignores the case of ASCII letters only: `Ñ` and `ñ` are two names. */
const fold = (name: string): string => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
const isSystem = (name: string): boolean => fold(name).startsWith('sqlite_');

const OBJECTS_SQL = `SELECT name, type, wr FROM pragma_table_list WHERE schema = '${SCHEMA}'`;
const SCHEMA_SQL = 'SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL';
const VIEW_COLUMN = 'x.name AS column_name, x.type AS type, x."notnull" AS is_notnull';
const VIEW_COLUMNS_SQL = `SELECT t.name AS table_name, ${VIEW_COLUMN} FROM pragma_table_list t, pragma_table_xinfo(t.name, '${SCHEMA}') x WHERE t.schema = '${SCHEMA}' AND t.type = 'view' AND t.ncol > 0 ORDER BY t.name, x.cid`;
const oneViewColumnsSql = (name: string): string => `SELECT ${VIEW_COLUMN} FROM pragma_table_xinfo(${literal(name)}, '${SCHEMA}') x ORDER BY x.cid`;

/** One query over every table; `only` narrows it to one. */
type TableQuery = (only: string) => string;

const columnsSql: TableQuery = (only) =>
  `SELECT m.name AS table_name, x.name AS column_name, x.type AS type, x."notnull" AS is_notnull, x.dflt_value AS dflt_value, x.pk AS pk, x.hidden AS hidden FROM sqlite_master m, pragma_table_xinfo(m.name, '${SCHEMA}') x WHERE m.type = 'table'${only} ORDER BY m.name, x.cid`;
const indexesSql: TableQuery = (only) =>
  `SELECT m.name AS table_name, i.name AS index_name, i."unique" AS is_unique, i.origin AS origin, i.partial AS partial, x.cid AS cid, x.name AS column_name, x."desc" AS is_desc FROM sqlite_master m, pragma_index_list(m.name, '${SCHEMA}') i, pragma_index_xinfo(i.name, '${SCHEMA}') x WHERE m.type = 'table' AND x.key = 1${only} ORDER BY m.name, i.name, x.seqno`;
// SQLite numbers the foreign keys of a table from the last one declared.
const foreignKeysSql: TableQuery = (only) =>
  `SELECT m.name AS table_name, f.id AS id, f."table" AS ref_table, f."from" AS from_column, f."to" AS to_column, f.on_update AS on_update, f.on_delete AS on_delete FROM sqlite_master m, pragma_foreign_key_list(m.name, '${SCHEMA}') f WHERE m.type = 'table'${only} ORDER BY m.name, f.id DESC, f.seq`;

/** What the pragmas of the loading say that is only reported with the details. */
const columnDetails = new WeakMap<CatalogColumn, Pick<CatalogColumn, 'default' | 'identity'>>();
const actions = new WeakMap<CatalogForeignKey, Pick<CatalogForeignKey, 'onDelete' | 'onUpdate'>>();

const ACTIONS: Readonly<Record<string, ForeignKeyAction>> = {
  CASCADE: 'cascade',
  'SET NULL': 'set null',
  'SET DEFAULT': 'set default',
  RESTRICT: 'restrict',
};

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

const byTableName = (rows: readonly QueryRow[]): Map<string, QueryRow[]> => groupBy(rows, (row) => textAt(row, ['table_name']) ?? '');

/** A table SQLite cannot open, such as a virtual one whose module is missing, fails the query over all of them. */
async function overTables(query: QueryFn, sql: TableQuery, names: readonly string[], warnings: string[]): Promise<QueryRow[]> {
  const unopenable = (error: unknown): string => {
    if (error instanceof Error && /no such /i.test(error.message)) return error.message;
    throw error;
  };
  try {
    return [...(await query(sql('')))];
  } catch (error) {
    unopenable(error);
  }
  const rows: QueryRow[] = [];
  for (const name of names) {
    try {
      rows.push(...(await query(sql(` AND m.name = ${literal(name)}`))));
    } catch (error) {
      const warning = serverTexts().database.partUnread('columns', unopenable(error));
      if (!warnings.includes(warning)) warnings.push(warning);
    }
  }
  return rows;
}

function columnOf(row: QueryRow): CatalogColumn {
  const pk = numberAt(row, ['pk']);
  const fallback = textAt(row, ['dflt_value']);
  const column: CatalogColumn = {
    name: textAt(row, ['column_name']) ?? '',
    type: textAt(row, ['type']) ?? '',
    nullable: !flagValue(row.is_notnull),
    ...(pk !== undefined && pk > 0 && { pk }),
  };
  if (fallback !== undefined) columnDetails.set(column, { default: fallback });
  return column;
}

const primaryKey = (columns: readonly CatalogColumn[]): CatalogColumn[] =>
  columns.filter((column) => column.pk !== undefined).sort((a, b) => (a.pk ?? 0) - (b.pk ?? 0));

/** `INTEGER PRIMARY KEY` is the rowid itself, so SQLite numbers it and needs no index for it. */
function rowidAlias(columns: readonly CatalogColumn[], indexRows: readonly QueryRow[], withoutRowid: boolean): CatalogColumn | undefined {
  const [first, second] = primaryKey(columns);
  if (withoutRowid || !first || second || fold(first.type) !== 'integer') return undefined;
  return indexRows.some((row) => textAt(row, ['origin']) === 'pk') ? undefined : first;
}

function foreignKeyOf(rows: readonly QueryRow[], tables: ReadonlyMap<string, CatalogTable>): CatalogForeignKey {
  const written = textAt(rows[0] ?? {}, ['ref_table']) ?? '';
  const target = tables.get(fold(written));
  const key = primaryKey(target?.columns ?? []);
  const refColumns = rows.map((row, index) => {
    const to = textAt(row, ['to_column']);
    if (to === undefined) return key[index]?.name;
    return target?.columns.find((column) => fold(column.name) === fold(to))?.name ?? to;
  });
  const onDelete = ACTIONS[textAt(rows[0] ?? {}, ['on_delete']) ?? ''];
  const onUpdate = ACTIONS[textAt(rows[0] ?? {}, ['on_update']) ?? ''];
  const foreignKey: CatalogForeignKey = {
    columns: rows.map((row) => textAt(row, ['from_column']) ?? ''),
    refSchema: SCHEMA,
    refTable: target?.name ?? written,
    refColumns: refColumns.every((column) => column !== undefined) ? refColumns : [],
  };
  actions.set(foreignKey, { ...(onDelete && { onDelete }), ...(onUpdate && { onUpdate }) });
  return foreignKey;
}

/** The key columns of an index; `rowid` is the name of the column that is the rowid. */
const keyColumn = (row: QueryRow, rowid: string): string | undefined => {
  const cid = numberAt(row, ['cid']);
  if (cid === -1) return rowid;
  return cid !== undefined && cid >= 0 ? textAt(row, ['column_name']) : undefined;
};

const rowidName = (table: CatalogTable): string => table.columns.find((column) => columnDetails.get(column)?.identity)?.name ?? 'rowid';

export async function loadSqliteCatalog(query: QueryFn, filter: CatalogFilter): Promise<Catalog> {
  const warnings: string[] = [];
  const catalog: Catalog = { dialect: 'sqlite', defaultSchema: SCHEMA, tables: [], warnings };
  if (filter.schemas && filter.schemas.length > 0 && !filter.schemas.some((schema) => sameNameIgnoringCase(schema, SCHEMA))) {
    return catalog;
  }
  const withoutRowid = new Map<string, boolean>();
  for (const row of await query(OBJECTS_SQL)) {
    const name = textAt(row, ['name']);
    const type = textAt(row, ['type']);
    if (name && !isSystem(name) && (type === 'table' || type === 'virtual')) withoutRowid.set(name, flagValue(row.wr));
  }
  const names = [...withoutRowid.keys()];
  const columnRows = byTableName(await overTables(query, columnsSql, names, warnings));
  const indexRows = byTableName(await overTables(query, indexesSql, names, warnings));
  const foreignKeyRows = byTableName(await overTables(query, foreignKeysSql, names, warnings));

  const all = new Map<string, CatalogTable>();
  for (const name of names) {
    // Hidden columns of virtual tables are 1; generated ones are 2 and 3.
    const columns = (columnRows.get(name) ?? []).filter((row) => numberAt(row, ['hidden']) !== 1).map(columnOf);
    if (columns.length === 0) continue;
    const alias = rowidAlias(columns, indexRows.get(name) ?? [], withoutRowid.get(name) ?? false);
    if (alias) {
      alias.nullable = false;
      columnDetails.set(alias, { ...columnDetails.get(alias), identity: true });
    }
    all.set(fold(name), { schema: SCHEMA, name, columns, uniques: [], foreignKeys: [] });
  }

  const wanted = filter.tables && filter.tables.length > 0 ? filter.tables : undefined;
  catalog.tables = [...all.values()]
    .filter((table) => !wanted || wanted.some((name) => sameNameIgnoringCase(name, table.name)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const partial = [...indexRows.values()].flat().some((row) => flagValue(row.is_unique) && flagValue(row.partial));
  const statements = partial ? await query(SCHEMA_SQL) : [];
  const conditionOf = (index: string): string | undefined => {
    const sql = textAt(statements.find((row) => textAt(row, ['type']) === 'index' && textAt(row, ['name']) === index) ?? {}, ['sql']);
    return sql === undefined ? undefined : indexDeclaration(sql).where;
  };

  for (const table of catalog.tables) {
    for (const rows of groupBy(foreignKeyRows.get(table.name) ?? [], (row) => textAt(row, ['id']) ?? '').values()) {
      table.foreignKeys.push(foreignKeyOf(rows, all));
    }
    const rowid = rowidName(table);
    for (const [name, rows] of groupBy(indexRows.get(table.name) ?? [], (row) => textAt(row, ['index_name']) ?? '')) {
      const [first] = rows;
      const origin = textAt(first ?? {}, ['origin']);
      if (!first || origin === 'pk' || !flagValue(first.is_unique)) continue;
      const columns = rows.map((row) => keyColumn(row, rowid));
      if (!columns.every((column) => column !== undefined)) continue;
      if (flagValue(first.partial)) {
        if (onlyNotNull(conditionOf(name) ?? '', columns, sameNameIgnoringCase)) (table.uniquesWhenSet ??= []).push(columns);
        continue;
      }
      // The name of the index behind a constraint is made up by SQLite.
      table.uniques.push({ ...(origin === 'c' && { name }), columns });
    }
  }
  return catalog;
}

/** A statement of `sqlite_master`, read by its tokens. */
interface Statement {
  tokens: SqlToken[];
  /** Lower case keyword or symbol at `i`; empty for names, strings and past the end. */
  word(i: number): string;
  name(i: number): string;
  /** The parenthesis that closes the one at `i`. */
  close(i: number): number;
  /** The text of the tokens from `from` up to `to`, without its comments. */
  text(from: number, to: number): string;
  /** The ranges between the commas of the parenthesis at `open`. */
  list(open: number): { from: number; to: number }[];
}

function statementOf(sql: string): Statement {
  const tokens = tokensOf(sql, { brackets: true });
  const pairs = parenPairs(tokens);
  const word = (i: number): string => {
    const token = tokens[i];
    return token && (token.kind === 'word' || token.kind === 'symbol') ? token.text.toLowerCase() : '';
  };
  const close = (i: number): number => pairs.get(i) ?? tokens.length;
  return {
    tokens,
    word,
    close,
    name: (i) => tokens[i]?.text ?? '',
    text: (from, to) => {
      let result = '';
      for (let i = from; i < to; i++) {
        const token = tokens[i];
        if (!token) break;
        if (i > from) {
          const gap = sql.slice(tokens[i - 1]?.end ?? token.start, token.start);
          result += gap.includes('--') || gap.includes('/*') ? ' ' : gap;
        }
        result += sql.slice(token.start, token.end);
      }
      return result;
    },
    list: (open) => {
      const parts: { from: number; to: number }[] = [];
      const end = close(open);
      let from = open + 1;
      for (let i = from; i <= end; i++) {
        if (word(i) === '(') i = close(i);
        else if (i === end || word(i) === ',') {
          parts.push({ from, to: i });
          from = i + 1;
        }
      }
      return parts;
    },
  };
}

interface DeclaredKey {
  name?: string;
  columns: string[];
}

interface TableDeclaration {
  checks: CatalogCheck[];
  uniques: DeclaredKey[];
  foreignKeys: (DeclaredKey & { refTable: string })[];
  generated: Map<string, { expression: string; stored: boolean }>;
}

const TABLE_CONSTRAINTS = new Set(['constraint', 'primary', 'unique', 'check', 'foreign']);
/** Constraints that may carry a name this reader does not keep. */
const OTHER_CONSTRAINTS = new Set(['primary', 'not', 'null', 'default', 'collate']);

/** What `CREATE TABLE` says and no pragma does. */
function tableDeclaration(sql: string): TableDeclaration {
  const statement = statementOf(sql);
  const { word, name, close, list, text } = statement;
  const declared: TableDeclaration = { checks: [], uniques: [], foreignKeys: [], generated: new Map() };
  const open = statement.tokens.findIndex((_token, i) => word(i) === '(');
  if (word(1) === 'virtual' || open < 0) return declared;
  const namesIn = (at: number): string[] => list(at).map((part) => name(part.from));

  for (const item of list(open)) {
    const column = TABLE_CONSTRAINTS.has(word(item.from)) ? undefined : name(item.from);
    let constraint: string | undefined;
    let keyColumns: string[] | undefined;
    const named = (): { name?: string } => {
      const result = constraint === undefined ? {} : { name: constraint };
      constraint = undefined;
      return result;
    };
    for (let i = column === undefined ? item.from : item.from + 1; i < item.to; i++) {
      const keyword = word(i);
      if (keyword === 'constraint') constraint = name(++i);
      else if (keyword === 'check' && word(i + 1) === '(') {
        declared.checks.push({ ...named(), expression: text(i + 2, close(i + 1)) });
        i = close(i + 1);
      } else if (keyword === 'unique') {
        declared.uniques.push({ ...named(), columns: column === undefined ? namesIn(i + 1) : [column] });
      } else if (keyword === 'foreign' && word(i + 1) === 'key') {
        keyColumns = namesIn(i + 2);
        i = close(i + 2);
      } else if (keyword === 'references') {
        declared.foreignKeys.push({ ...named(), columns: keyColumns ?? (column === undefined ? [] : [column]), refTable: name(++i) });
      } else if (keyword === 'as' && column !== undefined && word(i + 1) === '(') {
        const end = close(i + 1);
        declared.generated.set(fold(column), { expression: text(i + 2, end), stored: word(end + 1) === 'stored' });
        i = end;
      } else if (keyword === '(') i = close(i);
      else if (OTHER_CONSTRAINTS.has(keyword)) constraint = undefined;
    }
  }
  return declared;
}

/** The keys of `CREATE INDEX` as written, and the condition of a partial one. */
function indexDeclaration(sql: string): { keys: string[]; where?: string } {
  const statement = statementOf(sql);
  const { word, close, list, text, tokens } = statement;
  const on = tokens.findIndex((_token, i) => word(i) === 'on');
  const open = tokens.findIndex((_token, i) => i > on && word(i) === '(');
  const keys = list(open).map(({ from, to }) => {
    let end = word(to - 1) === 'asc' || word(to - 1) === 'desc' ? to - 1 : to;
    if (word(end - 2) === 'collate') end -= 2;
    return text(from, end);
  });
  const after = close(open) + 1;
  return { keys, ...(word(after) === 'where' && { where: text(after + 1, tokens.length) }) };
}

function triggerDeclaration(sql: string): Pick<CatalogTrigger, 'timing' | 'events'> {
  const { word, tokens } = statementOf(sql);
  let i = tokens.findIndex((_token, at) => word(at) === 'trigger') + 1;
  if (word(i) === 'if') i += 3;
  while (word(i + 1) === '.') i += 2;
  i++;
  const written = word(i);
  const timing = written === 'instead' ? 'instead of' : written === 'after' ? 'after' : 'before';
  if (written === 'instead') i += 2;
  else if (written === 'after' || written === 'before') i++;
  const event = word(i);
  return { timing, events: [event === 'insert' ? 'insert' : event === 'update' ? 'update' : 'delete'] };
}

function viewBody(sql: string): string {
  const { word, close, tokens } = statementOf(sql);
  for (let i = 0; i < tokens.length; i++) {
    if (word(i) === '(') i = close(i);
    else if (word(i) === 'as') return sql.slice(tokens[i]?.end);
  }
  return '';
}

const sameColumns = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((column, i) => fold(column) === fold(b[i] ?? ''));

function declaredDetails(table: CatalogTable, sql: string): void {
  const declared = tableDeclaration(sql);
  if (declared.checks.length > 0) table.checks = declared.checks;
  for (const column of table.columns) {
    const generated = declared.generated.get(fold(column.name));
    if (generated) column.generated = generated;
  }
  for (const unique of table.uniques) {
    const name = unique.name ?? declared.uniques.find((key) => key.name !== undefined && sameColumns(key.columns, unique.columns))?.name;
    if (name !== undefined) unique.name = name;
  }
  // Each declaration names one key: two keys may be over the same columns.
  const unmatched = [...declared.foreignKeys];
  for (const foreignKey of table.foreignKeys) {
    const at = unmatched.findIndex((key) => fold(key.refTable) === fold(foreignKey.refTable) && sameColumns(key.columns, foreignKey.columns));
    const [match] = at < 0 ? [] : unmatched.splice(at, 1);
    if (match?.name !== undefined) foreignKey.name = match.name;
  }
}

function indexOf(name: string, rows: readonly QueryRow[], sql: string, rowid: string): CatalogIndex {
  const { keys, where } = indexDeclaration(sql);
  const parts = rows.map((row, i): CatalogIndexPart => {
    const column = keyColumn(row, rowid);
    return {
      ...(column !== undefined ? { column } : { expression: keys[i] ?? '' }),
      ...(flagValue(row.is_desc) && { desc: true }),
    };
  });
  return { name, unique: flagValue(rows[0]?.is_unique), parts, ...(where !== undefined && { where }) };
}

export async function sqliteDetails(context: DetailContext): Promise<void> {
  const { catalog } = context;
  if (!context.wantsSchema(SCHEMA)) return;
  const statements = await context.read('checks', SCHEMA_SQL);
  // Only the tables already loaded: one SQLite cannot open would fail the whole query.
  const loaded = catalog.tables.map((table) => literal(table.name)).join(', ');
  const indexRows = byTableName(await context.read('indexes', indexesSql(` AND m.name IN (${loaded})`)));
  const ofType = (type: string): { name: string; table: string; sql: string }[] =>
    statements
      .filter((row) => textAt(row, ['type']) === type)
      .map((row) => ({ name: textAt(row, ['name']) ?? '', table: textAt(row, ['tbl_name']) ?? '', sql: textAt(row, ['sql']) ?? '' }))
      .filter((entry) => !isSystem(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name));

  const tableSql = new Map(ofType('table').map((entry) => [entry.name, entry.sql]));
  const indexSql = new Map(ofType('index').map((entry) => [entry.name, entry.sql]));
  const triggers = groupBy(ofType('trigger'), (entry) => fold(entry.table));
  for (const table of catalog.tables) {
    for (const column of table.columns) Object.assign(column, columnDetails.get(column));
    for (const foreignKey of table.foreignKeys) Object.assign(foreignKey, actions.get(foreignKey));
    declaredDetails(table, tableSql.get(table.name) ?? '');
    const rowid = rowidName(table);
    const indexes: CatalogIndex[] = [];
    for (const [name, rows] of groupBy(indexRows.get(table.name) ?? [], (row) => textAt(row, ['index_name']) ?? '')) {
      const sql = indexSql.get(name);
      if (sql !== undefined) indexes.push(indexOf(name, rows, sql, rowid));
    }
    if (indexes.length > 0) table.indexes = indexes;
    const own = triggers.get(fold(table.name));
    if (own) table.triggers = own.map((entry) => ({ name: entry.name, ...triggerDeclaration(entry.sql) }));
  }

  const views = ofType('view');
  if (views.length === 0) return;
  const columnRows = byTableName(await context.read('views', VIEW_COLUMNS_SQL));
  const known: KnownObject[] = [...tableSql.keys(), ...views.map((view) => view.name)].map((name) => ({ schema: SCHEMA, name, kind: 'table' }));
  const find = usesFinder(known, { brackets: true });
  for (const { name, sql } of views) {
    // A view whose tables are gone has no columns; asking for them alone says why.
    const rows = columnRows.get(name) ?? (await context.read('views', oneViewColumnsSql(name)));
    const view: CatalogView = {
      schema: SCHEMA,
      name,
      columns: rows.map(columnOf),
      uses: find(viewBody(sql), { defaultSchema: SCHEMA }),
    };
    catalog.views?.push(view);
  }
}
