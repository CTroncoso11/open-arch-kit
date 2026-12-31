import type {
  CatalogColumn,
  CatalogIndex,
  CatalogIndexPart,
  CatalogRoutine,
  CatalogTrigger,
  CatalogView,
  ForeignKeyAction,
} from './catalog.js';
import type { DetailPart } from 'oak-format/engine/discover/db/detail-part.js';
import type { DetailContext, ServerReader } from './reader.js';
import { flagValue, findField, numberAt, sameNameIgnoringCase, tableKey, textAt, type QueryRow } from './rows.js';
import { parenPairs, tokensOf, usesFinder, type KnownObject, type SqlToken } from './uses.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

/** Leaves out what ships with the server and what its tools add, such as the diagram support of Management Studio. */
const userObject = (alias: string): string => `${alias}.is_ms_shipped = 0
  AND NOT EXISTS (SELECT 1 FROM sys.extended_properties tool
                  WHERE tool.class = 1 AND tool.major_id = ${alias}.object_id AND tool.name = 'microsoft_database_tools_support')`;

/** The history of a temporal table is filled by the server. The property is NULL before SQL Server 2016, where the column of sys.tables is missing. */
const USER_TABLE = `${userObject('t')}
  AND ISNULL(OBJECTPROPERTY(t.object_id, 'TableTemporalType'), 0) <> 1`;

/** The engine ends the names of the columns it adds to graph tables with this. */
const GRAPH_SUFFIX = `[_]${'[0-9A-F]'.repeat(32)}`;
const named = (alias: string, stem: string): string => `${alias}.name LIKE N'${stem}${GRAPH_SUFFIX}'`;
/** The ids a graph table keeps for itself, behind the pseudo columns queries see. */
const internalId = (alias: string): string =>
  `(${['graph[_]id', 'from[_]id', 'to[_]id', 'from[_]obj[_]id', 'to[_]obj[_]id'].map((stem) => named(alias, stem)).join(' OR ')})`;
/** Keys and indexes store both halves of an end of an edge; one is enough to name it. */
const notObjectHalf = (alias: string): string => `NOT ${named(alias, '%[_]obj[_]id')}`;
/** `$node_id` and its like, as queries write them, also for the internal id a key or an index stores. */
const columnName = (alias: string): string => `CASE
         WHEN ${named(alias, '$%')} THEN LEFT(${alias}.name, LEN(${alias}.name) - 33)
         WHEN ${named(alias, 'from[_]id')} THEN N'$from_id'
         WHEN ${named(alias, 'to[_]id')} THEN N'$to_id'
         WHEN ${named(alias, 'graph[_]id')} THEN
           CASE WHEN EXISTS (SELECT 1 FROM sys.columns e WHERE e.object_id = ${alias}.object_id AND ${named('e', '$edge[_]id')}) THEN N'$edge_id' ELSE N'$node_id' END
         ELSE ${alias}.name END`;
/** The index a graph table makes by itself on its ids. */
const notGraphIndex = (alias: string): string => `ISNULL(${alias}.name, '') NOT LIKE 'GRAPH[_]UNIQUE[_]INDEX[_]%'`;

const typeFields = (alias: string): string => `COALESCE(ty.name, TYPE_NAME(${alias}.user_type_id)) AS type_name,
       SCHEMA_NAME(ty.schema_id) AS type_schema,
       ty.is_user_defined AS is_user_type,
       ${alias}.max_length AS max_length,
       ${alias}.precision AS numeric_precision,
       ${alias}.scale AS numeric_scale,
       ${alias}.is_xml_document AS is_xml_document,
       SCHEMA_NAME(xc.schema_id) AS xml_schema,
       xc.name AS xml_collection`;

const typeJoins = (alias: string): string => `LEFT JOIN sys.types ty ON ty.user_type_id = ${alias}.user_type_id
LEFT JOIN sys.xml_schema_collections xc ON xc.xml_collection_id = ${alias}.xml_collection_id AND ${alias}.xml_collection_id > 0`;

const comment = (alias: string, major: string, minor: string): string =>
  `LEFT JOIN sys.extended_properties ${alias} ON ${alias}.class = 1 AND ${alias}.major_id = ${major} AND ${alias}.minor_id = ${minor} AND ${alias}.name = 'MS_Description'`;

const SQLSERVER_COLUMNS = `
SELECT s.name AS schema_name,
       t.name AS table_name,
       ${columnName('c')} AS column_name,
       ${typeFields('c')},
       c.is_nullable AS is_nullable,
       c.column_id AS ordinal_position
FROM sys.tables t
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.columns c ON c.object_id = t.object_id
${typeJoins('c')}
WHERE ${USER_TABLE}
  AND NOT ${internalId('c')}
  AND s.name NOT IN ('sys', 'INFORMATION_SCHEMA')
ORDER BY s.name, t.name, c.column_id`;

const SQLSERVER_PRIMARY_KEYS = `
SELECT s.name AS schema_name,
       t.name AS table_name,
       kc.name AS constraint_name,
       ${columnName('c')} AS column_name,
       ic.key_ordinal AS position
FROM sys.tables t
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.key_constraints kc ON kc.parent_object_id = t.object_id
JOIN sys.index_columns ic ON ic.object_id = t.object_id AND ic.index_id = kc.unique_index_id
JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE kc.type = 'PK'
  AND ic.key_ordinal > 0
  AND ${notObjectHalf('c')}
  AND t.is_ms_shipped = 0
ORDER BY s.name, t.name, ic.key_ordinal`;

/** Unique constraints and unique indexes in use, with the condition of a filtered one when this user may see it. */
const SQLSERVER_UNIQUES = `
SELECT s.name AS schema_name,
       t.name AS table_name,
       i.name AS constraint_name,
       ${columnName('c')} AS column_name,
       ic.key_ordinal AS position,
       i.filter_definition AS filter_definition
FROM sys.tables t
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.indexes i ON i.object_id = t.object_id
LEFT JOIN sys.key_constraints kc ON kc.parent_object_id = i.object_id AND kc.unique_index_id = i.index_id
JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE (kc.type = 'UQ' OR kc.object_id IS NULL)
  AND i.is_unique = 1
  AND i.is_primary_key = 0
  AND (i.has_filter = 0 OR i.filter_definition IS NOT NULL)
  AND i.is_disabled = 0
  AND i.is_hypothetical = 0
  AND ic.key_ordinal > 0
  AND ${notObjectHalf('c')}
  AND ${notGraphIndex('i')}
  AND t.is_ms_shipped = 0
ORDER BY s.name, t.name, i.name, ic.key_ordinal`;

/** The names of the target are empty when this user may not see that table. */
const SQLSERVER_FOREIGN_KEYS = `
SELECT s.name AS schema_name,
       t.name AS table_name,
       fk.name AS constraint_name,
       c.name AS column_name,
       fkc.constraint_column_id AS position,
       rs.name AS ref_schema,
       rt.name AS ref_table,
       rc.name AS ref_column
FROM sys.foreign_keys fk
JOIN sys.tables t ON t.object_id = fk.parent_object_id
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
JOIN sys.columns c ON c.object_id = fkc.parent_object_id AND c.column_id = fkc.parent_column_id
LEFT JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id
LEFT JOIN sys.schemas rs ON rs.schema_id = rt.schema_id
LEFT JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id
WHERE t.is_ms_shipped = 0
ORDER BY s.name, t.name, fk.name, fkc.constraint_column_id`;

/** Columns of tables, views and table functions, with what a plain reading of the tables leaves out. */
const DETAIL_COLUMNS = `
SELECT s.name AS schema_name,
       o.name AS object_name,
       RTRIM(o.type) AS object_type,
       ${columnName('c')} AS column_name,
       ${typeFields('c')},
       c.is_nullable AS is_nullable,
       c.is_identity AS is_identity,
       c.is_computed AS is_computed,
       cc.definition AS computed_definition,
       cc.is_persisted AS is_persisted,
       c.default_object_id AS default_object_id,
       dc.definition AS default_definition,
       dm.definition AS bound_default,
       CAST(cp.value AS nvarchar(4000)) AS column_comment,
       CAST(op.value AS nvarchar(4000)) AS object_comment
FROM sys.objects o
JOIN sys.schemas s ON s.schema_id = o.schema_id
JOIN sys.columns c ON c.object_id = o.object_id
${typeJoins('c')}
LEFT JOIN sys.computed_columns cc ON cc.object_id = c.object_id AND cc.column_id = c.column_id
LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id
LEFT JOIN sys.sql_modules dm ON dm.object_id = c.default_object_id AND dc.object_id IS NULL
${comment('cp', 'c.object_id', 'c.column_id')}
${comment('op', 'o.object_id', '0')}
WHERE o.type IN ('U', 'V', 'IF', 'TF', 'FT')
  AND ISNULL(OBJECTPROPERTY(o.object_id, 'TableTemporalType'), 0) <> 1
  AND NOT ${internalId('c')}
  AND ${userObject('o')}
ORDER BY s.name, o.name, c.column_id`;

const modules = (types: string): string => `
SELECT s.name AS schema_name,
       o.name AS object_name,
       RTRIM(o.type) AS object_type,
       m.definition AS definition,
       OBJECTPROPERTY(o.object_id, 'IsEncrypted') AS is_encrypted,
       CAST(op.value AS nvarchar(4000)) AS object_comment
FROM sys.objects o
JOIN sys.schemas s ON s.schema_id = o.schema_id
LEFT JOIN sys.sql_modules m ON m.object_id = o.object_id
${comment('op', 'o.object_id', '0')}
WHERE o.type IN (${types})
  AND ${userObject('o')}`;

const DETAIL_VIEWS = modules("'V'");
const DETAIL_ROUTINES = modules("'P', 'PC', 'FN', 'IF', 'TF', 'FS', 'FT', 'AF'");

const DETAIL_PARAMETERS = `
SELECT s.name AS schema_name,
       o.name AS object_name,
       p.parameter_id AS parameter_id,
       p.name AS parameter_name,
       p.is_output AS is_output,
       p.has_default_value AS has_default,
       ${typeFields('p')}
FROM sys.parameters p
JOIN sys.objects o ON o.object_id = p.object_id
JOIN sys.schemas s ON s.schema_id = o.schema_id
${typeJoins('p')}
WHERE ${userObject('o')}
ORDER BY s.name, o.name, p.parameter_id`;

const DETAIL_SYNONYMS = `
SELECT SCHEMA_NAME(y.schema_id) AS schema_name,
       y.name AS object_name,
       OBJECT_SCHEMA_NAME(OBJECT_ID(y.base_object_name)) AS target_schema,
       OBJECT_NAME(OBJECT_ID(y.base_object_name)) AS target_name
FROM sys.synonyms y
WHERE y.is_ms_shipped = 0
  AND PARSENAME(y.base_object_name, 4) IS NULL
  AND ISNULL(PARSENAME(y.base_object_name, 3), DB_NAME()) = DB_NAME()`;

const DETAIL_DATABASE = 'SELECT DB_NAME() AS database_name';

const DETAIL_INDEXES = `
SELECT s.name AS schema_name,
       o.name AS object_name,
       i.name AS index_name,
       i.type AS index_type,
       i.is_unique AS is_unique,
       i.has_filter AS has_filter,
       i.filter_definition AS filter_definition,
       ${columnName('c')} AS column_name,
       ic.key_ordinal AS key_ordinal,
       ic.is_descending_key AS is_descending,
       ic.is_included_column AS is_included
FROM sys.indexes i
JOIN sys.objects o ON o.object_id = i.object_id
JOIN sys.schemas s ON s.schema_id = o.schema_id
JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
WHERE i.type > 0
  AND i.is_primary_key = 0
  AND i.is_unique_constraint = 0
  AND i.is_disabled = 0
  AND i.is_hypothetical = 0
  AND o.type IN ('U', 'V')
  AND ${notObjectHalf('c')}
  AND ${notGraphIndex('i')}
  AND ${userObject('o')}
ORDER BY s.name, o.name, i.name, ic.key_ordinal, ic.index_column_id`;

const DETAIL_FOREIGN_KEYS = `
SELECT s.name AS schema_name,
       t.name AS table_name,
       fk.name AS constraint_name,
       fk.delete_referential_action AS on_delete,
       fk.update_referential_action AS on_update,
       OBJECT_NAME(fk.referenced_object_id) AS target_name
FROM sys.foreign_keys fk
JOIN sys.tables t ON t.object_id = fk.parent_object_id
JOIN sys.schemas s ON s.schema_id = t.schema_id`;

const DETAIL_CHECKS = `
SELECT s.name AS schema_name,
       t.name AS table_name,
       k.name AS constraint_name,
       k.definition AS definition
FROM sys.check_constraints k
JOIN sys.tables t ON t.object_id = k.parent_object_id
JOIN sys.schemas s ON s.schema_id = t.schema_id
ORDER BY s.name, t.name, k.name`;

const DETAIL_TRIGGERS = `
SELECT s.name AS schema_name,
       t.name AS table_name,
       g.name AS trigger_name,
       g.is_instead_of_trigger AS is_instead_of,
       e.type AS event_type
FROM sys.triggers g
JOIN sys.trigger_events e ON e.object_id = g.object_id
JOIN sys.tables t ON t.object_id = g.parent_id
JOIN sys.schemas s ON s.schema_id = t.schema_id
WHERE g.parent_class = 1
  AND g.is_ms_shipped = 0
ORDER BY s.name, t.name, g.name, e.type`;

const REGULAR_NAME = /^[\p{L}_][\p{L}\p{N}_@$#]*$/u;
const quoted = (name: string): string => (REGULAR_NAME.test(name) ? name : `[${name.replaceAll(']', ']]')}]`);

/** `name`, with its schema when it is not the default one. */
const typeName = (schema: string | undefined, name: string): string =>
  schema === undefined || schema === 'dbo' ? quoted(name) : `${quoted(schema)}.${quoted(name)}`;

function sqlServerType(row: QueryRow): string {
  const base = textAt(row, ['type_name', 'data_type']) ?? '';
  if (flagValue(findField(row, ['is_user_type']))) return typeName(textAt(row, ['type_schema']), base);
  const lower = base.toLowerCase();
  const maxLength = numberAt(row, ['max_length']);
  const precision = numberAt(row, ['numeric_precision', 'precision']);
  const scale = numberAt(row, ['numeric_scale', 'scale']);
  if (['char', 'varchar', 'binary', 'varbinary', 'nchar', 'nvarchar'].includes(lower) && maxLength !== undefined) {
    if (maxLength === -1) return `${base}(max)`;
    const length = lower === 'nchar' || lower === 'nvarchar' ? Math.floor(maxLength / 2) : maxLength;
    return `${base}(${length})`;
  }
  if ((lower === 'decimal' || lower === 'numeric') && precision !== undefined) {
    return `${base}(${precision},${scale ?? 0})`;
  }
  if ((lower === 'datetime2' || lower === 'time' || lower === 'datetimeoffset') && scale !== undefined) {
    return `${base}(${scale})`;
  }
  if (lower === 'timestamp') return 'rowversion';
  const collection = textAt(row, ['xml_collection']);
  if (lower === 'xml' && collection !== undefined) {
    const document = flagValue(findField(row, ['is_xml_document'])) ? 'DOCUMENT ' : '';
    return `${base}(${document}${typeName(textAt(row, ['xml_schema']), collection)})`;
  }
  return base;
}

const tokens = (sql: string): SqlToken[] => tokensOf(sql, { brackets: true });

/** A keyword or symbol in lower case; empty for a quoted name or a string, which are never keywords. */
const wordOf = (token: SqlToken | undefined): string =>
  token?.kind === 'word' || token?.kind === 'symbol' ? token.text.toLowerCase() : '';

/** The engine writes `((-5))` for a default of -5: the parentheses around the whole expression say nothing. */
function unwrap(expression: string): string {
  const all = tokens(expression);
  const pairs = parenPairs(all);
  let from = 0;
  let to = all.length - 1;
  while (from < to && wordOf(all[from]) === '(' && pairs.get(from) === to) {
    from++;
    to--;
  }
  return expression.slice(all[from]?.start ?? 0, all[to]?.end ?? expression.length);
}

/** The value of `CREATE DEFAULT name AS value`, which is how `sp_bindefault` defaults are kept. */
function boundValue(definition: string): string {
  const all = tokens(definition);
  const value = all.slice(all.findIndex((token) => wordOf(token) === 'as') + 1);
  while (wordOf(value.at(-1)) === ';') value.pop();
  return unwrap(definition.slice(value[0]?.start ?? 0, value.at(-1)?.end));
}

/** What follows `CREATE [OR ALTER] kind name`, so the module is not taken as using itself. */
function afterName(definition: string): string {
  const all = tokens(definition);
  let i = all.findIndex((token) => wordOf(token) === 'create');
  if (i < 0) return definition;
  i += wordOf(all[i + 1]) === 'or' ? 4 : 2;
  while (wordOf(all[i + 1]) === '.') i += 2;
  return definition.slice(all[i]?.end ?? 0);
}

/** The catalog does not keep T-SQL defaults, so the header of the routine says which parameters have one. */
function parametersWithDefault(definition: string, names: readonly string[]): Set<string> {
  const all = tokens(afterName(definition));
  const found = new Set<string>();
  let at = 0;
  for (const name of names) {
    const wanted = name.toLowerCase();
    while (at < all.length && wordOf(all[at]) !== wanted) at++;
    let depth = 0;
    for (let i = at + 1; i < all.length; i++) {
      const word = wordOf(all[i]);
      if (word === '(') depth++;
      else if (word === ')') {
        if (depth-- === 0) break;
      } else if (depth === 0) {
        if (word === ',' || word === 'with' || word === 'returns' || (word === 'as' && i > at + 1)) break;
        if (word === '=') found.add(name);
      }
    }
  }
  return found;
}

const ACTIONS: Readonly<Record<number, ForeignKeyAction>> = { 1: 'cascade', 2: 'set null', 3: 'set default' };
const EVENTS: Readonly<Record<number, CatalogTrigger['events'][number]>> = { 1: 'insert', 2: 'update', 3: 'delete' };
/** Numbers of sys.indexes.type; 2, nonclustered, is the usual one. */
const INDEX_METHODS: Readonly<Record<number, string>> = {
  1: 'clustered',
  3: 'xml',
  4: 'spatial',
  5: 'clustered columnstore',
  6: 'columnstore',
  7: 'hash',
};
const CLUSTERED_COLUMNSTORE = 5;
const ROWSTORE = new Set([1, 2, 7]);
const PROCEDURES = new Set(['P', 'PC']);
const CLR = new Set(['PC', 'FS', 'FT', 'AF']);
const TABLE_FUNCTIONS = new Set(['IF', 'TF', 'FT']);
const PERMISSION = 'VIEW DEFINITION';

interface Named {
  schema: string;
  name: string;
}

interface Module<T> {
  object: T;
  type: string;
  definition?: string;
}

const namedRow = (row: QueryRow): Named => ({
  schema: textAt(row, ['schema_name']) ?? '',
  name: textAt(row, ['object_name', 'table_name']) ?? '',
});
const keyOfRow = (row: QueryRow): string => {
  const { schema, name } = namedRow(row);
  return tableKey(schema, name);
};
const flag = (row: QueryRow, field: string): boolean => flagValue(findField(row, [field]));
const commentOf = (row: QueryRow, field: string): { comment?: string } => {
  const text = textAt(row, [field]);
  return text === undefined ? {} : { comment: text };
};

function warn(context: DetailContext, part: DetailPart, reason: string): void {
  const warnings = (context.catalog.warnings ??= []);
  const warning = serverTexts().database.partUnread(part, reason);
  if (!warnings.includes(warning)) warnings.push(warning);
}

/** An expression of the catalog; the server hides it from who may not see definitions. */
function expressionAt(context: DetailContext, part: DetailPart, row: QueryRow, field: string): string | undefined {
  const text = textAt(row, [field]);
  if (text !== undefined) return unwrap(text);
  warn(context, part, PERMISSION);
  return undefined;
}

function columnDetails(context: DetailContext, row: QueryRow, column: CatalogColumn): void {
  if (flag(row, 'is_identity')) column.identity = true;
  if (numberAt(row, ['default_object_id'])) {
    const bound = textAt(row, ['bound_default']);
    const expression = bound === undefined ? expressionAt(context, 'columns', row, 'default_definition') : boundValue(bound);
    if (expression !== undefined) column.default = expression;
  }
  if (flag(row, 'is_computed')) {
    const expression = expressionAt(context, 'columns', row, 'computed_definition');
    if (expression !== undefined) column.generated = { expression, stored: flag(row, 'is_persisted') };
  }
  Object.assign(column, commentOf(row, 'column_comment'));
}

/** Fills in the columns of the tables and returns those of views and table functions, and every table seen. */
async function readColumns(context: DetailContext): Promise<{ others: Map<string, CatalogColumn[]>; tables: Named[] }> {
  const others = new Map<string, CatalogColumn[]>();
  const tables = new Map<string, Named>();
  for (const row of await context.read('columns', DETAIL_COLUMNS)) {
    const { schema, name } = namedRow(row);
    const columnName = textAt(row, ['column_name']) ?? '';
    const type = textAt(row, ['object_type']);
    if (type === 'U') {
      tables.set(tableKey(schema, name), { schema, name });
      const table = context.table(schema, name);
      const column = table?.columns.find((entry) => entry.name === columnName);
      if (!table || !column) continue;
      Object.assign(table, commentOf(row, 'object_comment'));
      columnDetails(context, row, column);
    } else {
      const column: CatalogColumn = { name: columnName, type: sqlServerType(row), nullable: flag(row, 'is_nullable') };
      if (type === 'V') Object.assign(column, commentOf(row, 'column_comment'));
      else columnDetails(context, row, column);
      const key = tableKey(schema, name);
      const list = others.get(key);
      if (list) list.push(column);
      else others.set(key, [column]);
    }
  }
  return { others, tables: [...tables.values()] };
}

/** The definition of a module, or a warning that says why it cannot be read. */
function definitionOf(context: DetailContext, part: DetailPart, row: QueryRow): { definition?: string } {
  const definition = textAt(row, ['definition']);
  if (definition !== undefined) return { definition };
  const { schema, name } = namedRow(row);
  if (context.wantsSchema(schema) && !CLR.has(textAt(row, ['object_type']) ?? '')) {
    warn(context, part, flag(row, 'is_encrypted') ? `WITH ENCRYPTION (${schema}.${name})` : PERMISSION);
  }
  return {};
}

async function readViews(context: DetailContext, columns: ReadonlyMap<string, CatalogColumn[]>): Promise<Map<string, Module<CatalogView>>> {
  const views = new Map<string, Module<CatalogView>>();
  for (const row of await context.read('views', DETAIL_VIEWS)) {
    const { schema, name } = namedRow(row);
    const object: CatalogView = { schema, name, columns: columns.get(keyOfRow(row)) ?? [], uses: [], ...commentOf(row, 'object_comment') };
    views.set(keyOfRow(row), { object, type: 'V', ...definitionOf(context, 'views', row) });
  }
  return views;
}

async function readRoutines(context: DetailContext, columns: ReadonlyMap<string, CatalogColumn[]>): Promise<Map<string, Module<CatalogRoutine>>> {
  const routines = new Map<string, Module<CatalogRoutine>>();
  for (const row of await context.read('routines', DETAIL_ROUTINES)) {
    const { schema, name } = namedRow(row);
    const type = textAt(row, ['object_type']) ?? '';
    const returnsColumns = columns.get(keyOfRow(row));
    const object: CatalogRoutine = {
      schema,
      name,
      kind: PROCEDURES.has(type) ? 'procedure' : 'function',
      language: CLR.has(type) ? 'clr' : 'sql',
      parameters: [],
      ...(TABLE_FUNCTIONS.has(type) && { returns: 'table' }),
      ...(returnsColumns && { returnsColumns }),
      uses: [],
      ...commentOf(row, 'object_comment'),
    };
    routines.set(keyOfRow(row), { object, type, ...definitionOf(context, 'routines', row) });
  }
  return routines;
}

async function readParameters(context: DetailContext, routines: ReadonlyMap<string, Module<CatalogRoutine>>): Promise<void> {
  for (const row of await context.read('routines', DETAIL_PARAMETERS)) {
    const routine = routines.get(keyOfRow(row))?.object;
    if (!routine) continue;
    if (numberAt(row, ['parameter_id']) === 0) routine.returns = sqlServerType(row);
    else {
      const name = textAt(row, ['parameter_name']);
      routine.parameters.push({
        ...(name !== undefined && name !== '' && { name }),
        type: sqlServerType(row),
        mode: flag(row, 'is_output') ? 'inout' : 'in',
        ...(flag(row, 'has_default') && { optional: true }),
      });
    }
  }
  for (const { object, definition } of routines.values()) {
    if (definition === undefined) continue;
    const names = object.parameters.flatMap((parameter) => parameter.name ?? []);
    const optional = parametersWithDefault(definition, names);
    for (const parameter of object.parameters) if (parameter.name && optional.has(parameter.name)) parameter.optional = true;
  }
}

/**
 * What each view and routine works with. The dependencies of the server do not tell a read from a write and need a
 * database-wide permission, so the definitions are read instead, and dropped here.
 */
async function readUses(
  context: DetailContext,
  tables: readonly Named[],
  modulesRead: readonly Module<CatalogView | CatalogRoutine>[],
  routines: ReadonlyMap<string, Module<CatalogRoutine>>,
): Promise<void> {
  /** Every name a module may write, with the object it stands for. Keys keep the case: a database may tell it apart. */
  const names = new Map<string, { written: Named; target: KnownObject }>();
  const add = (kind: KnownObject['kind'], { schema, name }: Named): void =>
    void names.set(tableKey(schema, name), { written: { schema, name }, target: { schema, name, kind } });
  for (const table of tables) add('table', table);
  for (const module of modulesRead) add(routines.has(tableKey(module.object.schema, module.object.name)) ? 'routine' : 'table', module.object);
  for (const row of await context.read('routines', DETAIL_SYNONYMS)) {
    const schema = textAt(row, ['target_schema']);
    const name = textAt(row, ['target_name']);
    const target = schema && name ? names.get(tableKey(schema, name))?.target : undefined;
    if (target) names.set(keyOfRow(row), { written: namedRow(row), target });
  }
  const known = [...names.values()].map(({ written, target }) => ({ ...written, kind: target.kind }));
  const [current] = await context.read('routines', DETAIL_DATABASE);
  const database = current && textAt(current, ['database_name']);
  const find = usesFinder(known, { brackets: true, ...(database !== undefined && { database }) });

  for (const { object, definition } of modulesRead) {
    if (definition === undefined || !context.wantsSchema(object.schema)) continue;
    // An unqualified name is looked up in the schema of the module first, then in dbo.
    const uses = find(afterName(definition), { defaultSchema: [object.schema, 'dbo'] });
    const resolved = new Map(
      uses.flatMap((use) => {
        const target = names.get(tableKey(use.schema, use.name))?.target;
        return target ? [[`${tableKey(target.schema, target.name)}\u0000${use.access}`, { schema: target.schema, name: target.name, access: use.access }] as const] : [];
      }),
    );
    object.uses = [...resolved.values()];
  }
}

async function readIndexes(context: DetailContext, views: ReadonlyMap<string, Module<CatalogView>>): Promise<void> {
  const indexes = new Map<string, CatalogIndex>();
  for (const row of await context.read('indexes', DETAIL_INDEXES)) {
    const { schema, name } = namedRow(row);
    const view = views.get(tableKey(schema, name))?.object;
    const owner = view ?? context.table(schema, name);
    if (!owner) continue;
    const indexName = textAt(row, ['index_name']) ?? '';
    const type = numberAt(row, ['index_type']) ?? 0;
    const key = `${tableKey(schema, name)}\u0000${indexName}`;
    let index = indexes.get(key);
    if (!index) {
      const filtered = flag(row, 'has_filter');
      const where = filtered ? expressionAt(context, 'indexes', row, 'filter_definition') : undefined;
      const method = INDEX_METHODS[type];
      index = {
        name: indexName,
        // With its condition hidden, nothing may say it holds for every row.
        unique: flag(row, 'is_unique') && (!filtered || where !== undefined),
        parts: [],
        ...(where !== undefined && { where }),
        ...(method !== undefined && { method }),
      };
      indexes.set(key, index);
      (owner.indexes ??= []).push(index);
      if (view) view.materialized = true;
    }
    if (type === CLUSTERED_COLUMNSTORE) continue;
    const column = textAt(row, ['column_name']) ?? '';
    const part: CatalogIndexPart = { column, ...(flag(row, 'is_descending') && { desc: true }) };
    if (!ROWSTORE.has(type)) index.parts.push(part);
    else if (flag(row, 'is_included')) (index.include ??= []).push(column);
    else if (numberAt(row, ['key_ordinal'])) index.parts.push(part);
  }
}

async function readForeignKeyActions(context: DetailContext): Promise<void> {
  for (const row of await context.read('foreignKeys', DETAIL_FOREIGN_KEYS)) {
    const { schema, name } = namedRow(row);
    const constraint = textAt(row, ['constraint_name']);
    const table = context.table(schema, name);
    const foreignKey = table?.foreignKeys.find((entry) => entry.name === constraint);
    if (!foreignKey) continue;
    const onDelete = ACTIONS[numberAt(row, ['on_delete']) ?? 0];
    const onUpdate = ACTIONS[numberAt(row, ['on_update']) ?? 0];
    if (onDelete) foreignKey.onDelete = onDelete;
    if (onUpdate) foreignKey.onUpdate = onUpdate;
  }
}

async function readChecks(context: DetailContext): Promise<void> {
  for (const row of await context.read('checks', DETAIL_CHECKS)) {
    const { schema, name } = namedRow(row);
    const table = context.table(schema, name);
    if (!table) continue;
    const expression = expressionAt(context, 'checks', row, 'definition');
    const constraint = textAt(row, ['constraint_name']);
    if (expression !== undefined) (table.checks ??= []).push({ ...(constraint !== undefined && { name: constraint }), expression });
  }
}

async function readTriggers(context: DetailContext): Promise<void> {
  for (const row of await context.read('triggers', DETAIL_TRIGGERS)) {
    const { schema, name } = namedRow(row);
    const table = context.table(schema, name);
    const event = EVENTS[numberAt(row, ['event_type']) ?? 0];
    if (!table || !event) continue;
    const triggerName = textAt(row, ['trigger_name']) ?? '';
    const triggers = (table.triggers ??= []);
    const trigger = triggers.find((entry) => entry.name === triggerName);
    if (trigger) trigger.events.push(event);
    else triggers.push({ name: triggerName, timing: flag(row, 'is_instead_of') ? 'instead of' : 'after', events: [event] });
  }
}

async function sqlServerDetails(context: DetailContext): Promise<void> {
  const { others, tables } = await readColumns(context);
  const views = await readViews(context, others);
  const routines = await readRoutines(context, others);
  await readParameters(context, routines);
  await readUses(context, tables, [...views.values(), ...routines.values()], routines);
  await readIndexes(context, views);
  await readForeignKeyActions(context);
  await readChecks(context);
  await readTriggers(context);

  const wanted = <T extends Named>(found: ReadonlyMap<string, Module<T>>): T[] =>
    [...found.values()].map((module) => module.object).filter((object) => context.wantsSchema(object.schema));
  context.catalog.views = wanted(views);
  context.catalog.routines = wanted(routines);
}

const SYSTEM_SCHEMAS = new Set(['sys', 'information_schema']);

export const SQLSERVER_READER: ServerReader = {
  defaultSchema: 'dbo',
  currentSchema: 'SELECT SCHEMA_NAME() AS db',
  queries: () => ({
    columns: SQLSERVER_COLUMNS,
    primaryKeys: SQLSERVER_PRIMARY_KEYS,
    uniques: SQLSERVER_UNIQUES,
    foreignKeys: SQLSERVER_FOREIGN_KEYS,
  }),
  typeOf: sqlServerType,
  sameName: sameNameIgnoringCase,
  isSystemSchema: (schema) => SYSTEM_SCHEMAS.has(schema.toLowerCase()),
  details: sqlServerDetails,
};
