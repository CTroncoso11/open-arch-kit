import type { CatalogColumn, CatalogForeignKey, CatalogIndex, CatalogIndexPart, CatalogRoutine, CatalogTrigger, CatalogView, ForeignKeyAction } from './catalog.js';
import type { DetailPart } from 'oak-format/engine/discover/db/detail-part.js';
import type { DetailContext, ServerReader } from './reader.js';
import { findField, flagValue, numberAt, sameNameIgnoringCase, tableKey, textAt, type QueryRow } from './rows.js';
import { usesFinder, type KnownObject, type UsesFinder } from './uses.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

const SYSTEM_SCHEMAS = new Set(['mysql', 'information_schema', 'performance_schema', 'sys']);
const NOT_SYSTEM = `NOT IN (${[...SYSTEM_SCHEMAS].map((name) => `'${name}'`).join(', ')})`;

const quoted = (value: string): string => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "''")}'`;

/** The condition for the schemas that are read: a server may keep many others, and each one costs. */
const among = (schemas: readonly string[]): string => (schemas.length > 0 ? `IN (${schemas.map(quoted).join(', ')})` : NOT_SYSTEM);

/**
 * MariaDB compares names in information_schema ignoring case, and two tables may differ only in case, so BINARY decides.
 * The plain comparison before it is the one the server can look up by.
 */
const mysqlColumns = (schemas: string): string => `
SELECT c.TABLE_SCHEMA AS schema_name,
       c.TABLE_NAME AS table_name,
       c.COLUMN_NAME AS column_name,
       c.COLUMN_TYPE AS column_type,
       c.IS_NULLABLE AS is_nullable
FROM information_schema.COLUMNS c
JOIN information_schema.TABLES t
  ON t.TABLE_SCHEMA = c.TABLE_SCHEMA
 AND t.TABLE_NAME = c.TABLE_NAME
 AND BINARY t.TABLE_NAME = BINARY c.TABLE_NAME
WHERE t.TABLE_TYPE IN ('BASE TABLE', 'SYSTEM VERSIONED')
  AND c.TABLE_SCHEMA ${schemas}
ORDER BY c.TABLE_SCHEMA, c.TABLE_NAME, c.ORDINAL_POSITION`;

// MariaDB adds the hidden end of a system versioned row to the unique keys, and no column has that name.
const HIDDEN_ROW_END = 'row_end';

/**
 * Columns of the primary key or of the unique constraints. TABLE_CONSTRAINTS is left out: MariaDB shows it only to who
 * may change the table. A foreign key may have the same name as one of them, and only its rows name a referenced table.
 */
const keyColumns = (schemas: string, constraint: "= 'PRIMARY'" | "<> 'PRIMARY'", extra = ''): string => `
SELECT k.TABLE_SCHEMA AS schema_name,
       k.TABLE_NAME AS table_name,
       k.CONSTRAINT_NAME AS constraint_name,
       k.COLUMN_NAME AS column_name,
       k.ORDINAL_POSITION AS position
FROM information_schema.KEY_COLUMN_USAGE k
WHERE k.CONSTRAINT_NAME ${constraint}
  AND k.REFERENCED_TABLE_NAME IS NULL
  AND k.TABLE_SCHEMA ${schemas}${extra}
ORDER BY k.TABLE_SCHEMA, k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`;

// An index with an expression among its keys does not make its plain columns unique.
const WITHOUT_EXPRESSIONS = `
  AND (k.TABLE_SCHEMA, k.TABLE_NAME, k.CONSTRAINT_NAME) NOT IN (
    SELECT s.TABLE_SCHEMA, s.TABLE_NAME, s.INDEX_NAME FROM information_schema.STATISTICS s WHERE s.COLUMN_NAME IS NULL)`;

const WITHOUT_HIDDEN_COLUMNS = `
  AND (k.COLUMN_NAME <> '${HIDDEN_ROW_END}' OR EXISTS (
    SELECT 1 FROM information_schema.COLUMNS c
    WHERE c.TABLE_SCHEMA = k.TABLE_SCHEMA AND c.TABLE_NAME = k.TABLE_NAME AND c.COLUMN_NAME = k.COLUMN_NAME))`;

const mysqlForeignKeys = (schemas: string): string => `
SELECT k.TABLE_SCHEMA AS schema_name,
       k.TABLE_NAME AS table_name,
       k.CONSTRAINT_NAME AS constraint_name,
       k.COLUMN_NAME AS column_name,
       k.ORDINAL_POSITION AS position,
       k.REFERENCED_TABLE_SCHEMA AS ref_schema,
       k.REFERENCED_TABLE_NAME AS ref_table,
       k.REFERENCED_COLUMN_NAME AS ref_column
FROM information_schema.KEY_COLUMN_USAGE k
WHERE k.REFERENCED_TABLE_NAME IS NOT NULL
  AND k.TABLE_SCHEMA ${schemas}
ORDER BY k.TABLE_SCHEMA, k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`;

// `SELECT *` where the two servers have different columns.
const detailSql = (schemas: string) => ({
  version: 'SELECT VERSION() AS version',
  tables: `SELECT TABLE_SCHEMA AS schema_name, TABLE_NAME AS table_name, TABLE_TYPE AS table_type, TABLE_COMMENT AS comment
FROM information_schema.TABLES WHERE TABLE_SCHEMA ${schemas}`,
  columns: `SELECT * FROM information_schema.COLUMNS WHERE TABLE_SCHEMA ${schemas}
ORDER BY TABLE_SCHEMA, TABLE_NAME, ORDINAL_POSITION`,
  foreignKeyRules: `SELECT CONSTRAINT_SCHEMA AS schema_name, TABLE_NAME AS table_name, CONSTRAINT_NAME AS constraint_name,
       DELETE_RULE AS delete_rule, UPDATE_RULE AS update_rule
FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA ${schemas}`,
  indexes: `SELECT * FROM information_schema.STATISTICS WHERE TABLE_SCHEMA ${schemas} AND INDEX_NAME <> 'PRIMARY'
ORDER BY TABLE_SCHEMA, TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
  mariadbChecks: `SELECT CONSTRAINT_SCHEMA AS schema_name, TABLE_NAME AS table_name, CONSTRAINT_NAME AS constraint_name, CHECK_CLAUSE AS clause
FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA ${schemas}
ORDER BY CONSTRAINT_SCHEMA, TABLE_NAME, CONSTRAINT_NAME`,
  // The two are matched here: the server takes seconds to join them.
  checkOwners: `SELECT TABLE_SCHEMA AS schema_name, TABLE_NAME AS table_name, CONSTRAINT_NAME AS constraint_name
FROM information_schema.TABLE_CONSTRAINTS
WHERE CONSTRAINT_TYPE = 'CHECK' AND TABLE_SCHEMA ${schemas}
ORDER BY TABLE_SCHEMA, TABLE_NAME, CONSTRAINT_NAME`,
  checkClauses: `SELECT CONSTRAINT_SCHEMA AS schema_name, CONSTRAINT_NAME AS constraint_name, CHECK_CLAUSE AS clause
FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA ${schemas}`,
  triggers: `SELECT EVENT_OBJECT_SCHEMA AS schema_name, EVENT_OBJECT_TABLE AS table_name, TRIGGER_NAME AS trigger_name,
       ACTION_TIMING AS timing, EVENT_MANIPULATION AS event
FROM information_schema.TRIGGERS WHERE EVENT_OBJECT_SCHEMA ${schemas}
ORDER BY EVENT_OBJECT_SCHEMA, EVENT_OBJECT_TABLE, TRIGGER_NAME`,
  views: `SELECT TABLE_SCHEMA AS schema_name, TABLE_NAME AS table_name, VIEW_DEFINITION AS definition
FROM information_schema.VIEWS WHERE TABLE_SCHEMA ${schemas}`,
  routines: `SELECT ROUTINE_SCHEMA AS schema_name, ROUTINE_NAME AS routine_name, ROUTINE_TYPE AS routine_type,
       DTD_IDENTIFIER AS returns_type, ROUTINE_BODY AS body_language, ROUTINE_DEFINITION AS definition,
       ROUTINE_COMMENT AS comment, SQL_MODE AS sql_mode
FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA ${schemas}
ORDER BY ROUTINE_SCHEMA, ROUTINE_NAME, ROUTINE_TYPE`,
  parameters: `SELECT SPECIFIC_SCHEMA AS schema_name, SPECIFIC_NAME AS routine_name, ROUTINE_TYPE AS routine_type,
       PARAMETER_MODE AS parameter_mode, PARAMETER_NAME AS parameter_name, DTD_IDENTIFIER AS parameter_type
FROM information_schema.PARAMETERS WHERE SPECIFIC_SCHEMA ${schemas} AND ORDINAL_POSITION > 0
ORDER BY SPECIFIC_SCHEMA, SPECIFIC_NAME, ORDINAL_POSITION`,
});
type DetailSql = ReturnType<typeof detailSql>;

/** A view or a routine may use what another schema has. */
const EVERY_TABLE = `SELECT TABLE_SCHEMA AS schema_name, TABLE_NAME AS table_name, TABLE_TYPE AS table_type
FROM information_schema.TABLES WHERE TABLE_SCHEMA ${NOT_SYSTEM}`;
const EVERY_ROUTINE = `SELECT ROUTINE_SCHEMA AS schema_name, ROUTINE_NAME AS routine_name, ROUTINE_TYPE AS routine_type
FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA ${NOT_SYSTEM}`;

const EVERY_SCHEMA = `SELECT s.SCHEMA_NAME AS schema_name,
       EXISTS (SELECT 1 FROM information_schema.TABLES t WHERE t.TABLE_SCHEMA = s.SCHEMA_NAME AND t.TABLE_TYPE IN ('BASE TABLE', 'SYSTEM VERSIONED')) AS has_tables
FROM information_schema.SCHEMATA s WHERE s.SCHEMA_NAME ${NOT_SYSTEM}`;

/** MariaDB marks compressed columns inside a version comment. */
const mysqlType = (row: QueryRow): string => (textAt(row, ['column_type']) ?? '').replace(/\/\*M!\d+\s*(.*?)\s*\*\//g, '$1');

/** MySQL gives the expressions of information_schema as if their UTF-8 bytes were latin1 characters. */
function fromUtf8ReadAsLatin1(text: string): string {
  if (/[^\u0000-\u00ff]/.test(text)) return text;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(text, (char) => char.charCodeAt(0)));
  } catch {
    return text;
  }
}

/** MySQL also escapes the quotes of those expressions; MariaDB writes them as they are. */
const expressionText = (text: string, mariadb: boolean): string => (mariadb ? text : fromUtf8ReadAsLatin1(text).replace(/\\(.)/gs, '$1'));

const QUOTED_TYPES = new Set(['char', 'varchar', 'enum', 'set', 'date', 'datetime', 'timestamp', 'time', 'binary', 'varbinary']);

function defaultOf(row: QueryRow, extra: string, mariadb: boolean): string | undefined {
  const text = textAt(row, ['column_default']);
  let value: string | undefined;
  if (mariadb) value = text === 'NULL' ? undefined : text;
  else if (text !== undefined) {
    const type = textAt(row, ['data_type']) ?? '';
    if (extra.includes('default_generated')) value = expressionText(text, false);
    else value = QUOTED_TYPES.has(type) && !(type.endsWith('binary') && text.startsWith('0x')) ? quoted(text) : text;
  }
  // The catalog has no place of its own for it, and it is written right after the default.
  const onUpdate = /on update (\S+)/.exec(extra)?.[1];
  return onUpdate === undefined ? value : `${value ?? 'NULL'} ON UPDATE ${onUpdate.toUpperCase()}`;
}

/** What a backslash and a letter stand for in a string of MySQL; before any other sign, the sign itself. */
const ESCAPES: Readonly<Record<string, string>> = { 0: '\0', b: '\b', n: '\n', r: '\r', t: '\t', Z: '\x1a' };

function valuesOf(type: string): string[] | undefined {
  if (!/^(?:enum|set)\(/i.test(type)) return undefined;
  return [...type.matchAll(/'((?:\\.|''|[^'\\])*)'/g)].map((match) =>
    (match[1] ?? '').replace(/''|\\(.)/g, (_, escaped: string | undefined) => (escaped === undefined ? "'" : (ESCAPES[escaped] ?? escaped))),
  );
}

/** What a column of a table or of a view has besides its name, type and nullability. */
function columnDetails(row: QueryRow, mariadb: boolean): Partial<CatalogColumn> {
  const extra = (textAt(row, ['extra']) ?? '').toLowerCase();
  const type = mysqlType(row);
  const srid = numberAt(row, ['srs_id']);
  const generation = textAt(row, ['generation_expression']);
  const stored = extra.includes('stored generated');
  const generated = generation && (stored || extra.includes('virtual generated')) ? { expression: expressionText(generation, mariadb), stored } : undefined;
  const value = generated ? undefined : defaultOf(row, extra, mariadb);
  const values = valuesOf(type);
  const comment = textAt(row, ['column_comment']);
  return {
    ...(srid !== undefined && { type: `${type} SRID ${srid}` }),
    ...(value !== undefined && { default: value }),
    ...(extra.includes('auto_increment') && { identity: true }),
    ...(generated && { generated }),
    ...(values && { values }),
    ...(comment && { comment }),
  };
}

const ACTIONS: Readonly<Record<string, ForeignKeyAction>> = { CASCADE: 'cascade', 'SET NULL': 'set null', 'SET DEFAULT': 'set default', RESTRICT: 'restrict' };

/** The rule of a foreign key, unless it is the one the server reports when none is written. */
function actionOf(rule: string | undefined, mariadb: boolean): ForeignKeyAction | undefined {
  return rule === undefined || (mariadb && rule === 'RESTRICT') ? undefined : ACTIONS[rule];
}

const ownerOf = (row: QueryRow): [string, string] => [textAt(row, ['schema_name', 'table_schema']) ?? '', textAt(row, ['table_name']) ?? ''];

/** Warns about the objects of which the server does not show the user everything. */
function warnHidden(context: DetailContext, part: DetailPart, hidden: readonly string[]): void {
  if (hidden.length === 0) return;
  (context.catalog.warnings ??= []).push(serverTexts().database.partUnread(part, [...new Set(hidden)].sort().join(', ')));
}

async function foreignKeyRules(context: DetailContext, sql: DetailSql, mariadb: boolean): Promise<void> {
  const seen = new Set<CatalogForeignKey>();
  for (const row of await context.read('foreignKeys', sql.foreignKeyRules)) {
    const name = textAt(row, ['constraint_name']);
    const foreignKey = context.table(...ownerOf(row))?.foreignKeys.find((entry) => entry.name === name);
    if (!foreignKey) continue;
    seen.add(foreignKey);
    const onDelete = actionOf(textAt(row, ['delete_rule']), mariadb);
    const onUpdate = actionOf(textAt(row, ['update_rule']), mariadb);
    if (onDelete) foreignKey.onDelete = onDelete;
    if (onUpdate) foreignKey.onUpdate = onUpdate;
  }
  const unseen = context.catalog.tables.flatMap((table) =>
    table.foreignKeys.filter((key) => !seen.has(key)).map((key) => `${table.schema}.${table.name}.${key.name}`),
  );
  warnHidden(context, 'foreignKeys', unseen);
}

function indexPart(row: QueryRow, method: string, mariadb: boolean): CatalogIndexPart {
  const column = textAt(row, ['column_name']);
  const expression = textAt(row, ['expression']);
  // SPATIAL indexes report a length of their own that cannot be written.
  const length = method === 'spatial' ? undefined : numberAt(row, ['sub_part']);
  return {
    ...(column !== undefined && { column }),
    ...(column === undefined && expression !== undefined && { expression: expressionText(expression, mariadb) }),
    ...(textAt(row, ['collation']) === 'D' && { desc: true }),
    ...(length !== undefined && { length }),
  };
}

async function indexes(context: DetailContext, sql: DetailSql, mariadb: boolean): Promise<void> {
  const found = new Map<string, { owner: [string, string]; index: CatalogIndex }>();
  for (const row of await context.read('indexes', sql.indexes)) {
    const owner = ownerOf(row);
    const name = textAt(row, ['index_name']) ?? '';
    const method = (textAt(row, ['index_type']) ?? '').toLowerCase();
    const key = `${tableKey(...owner)}\u0000${name}`;
    let entry = found.get(key);
    if (!entry) {
      const unique = !flagValue(findField(row, ['non_unique']));
      entry = { owner, index: { name, unique, parts: [], ...(method !== 'btree' && { method }) } };
      found.set(key, entry);
    }
    entry.index.parts.push(indexPart(row, method, mariadb));
  }
  for (const { owner, index } of found.values()) {
    const table = context.table(...owner);
    if (!table) continue;
    index.parts = index.parts.filter((part) => part.column !== HIDDEN_ROW_END || table.columns.some((column) => column.name === HIDDEN_ROW_END));
    // A unique index on whole columns is the unique constraint; one with more to say is listed too.
    const constraint = index.unique && index.parts.every((part) => part.column !== undefined && !part.desc && part.length === undefined);
    if (!constraint) (table.indexes ??= []).push(index);
  }
}

/** The server quotes the name as its sql_mode says: with backticks, or with double quotes under ANSI_QUOTES. */
const isJsonCheck = (clause: string, column: string): boolean =>
  ['`', '"'].some((quote) => clause.toLowerCase() === `json_valid(${quote}${column.replaceAll(quote, quote + quote)}${quote})`.toLowerCase());

async function mysqlChecks(context: DetailContext, sql: DetailSql): Promise<QueryRow[]> {
  const constraintKey = (row: QueryRow): string => tableKey(textAt(row, ['schema_name']) ?? '', textAt(row, ['constraint_name']) ?? '');
  const owners = await context.read('checks', sql.checkOwners);
  if (owners.length === 0) return [];
  const clauses = new Map((await context.read('checks', sql.checkClauses)).map((row) => [constraintKey(row), textAt(row, ['clause'])]));
  return owners.map((row) => ({ ...row, clause: clauses.get(constraintKey(row)) }));
}

async function checks(context: DetailContext, sql: DetailSql, mariadb: boolean): Promise<void> {
  for (const row of mariadb ? await context.read('checks', sql.mariadbChecks) : await mysqlChecks(context, sql)) {
    const table = context.table(...ownerOf(row));
    const clause = textAt(row, ['clause']);
    if (!table || clause === undefined) continue;
    const name = textAt(row, ['constraint_name']);
    // MariaDB has no JSON type: it is a longtext that checks what it gets.
    const column = table.columns.find((entry) => entry.name === name && entry.type === 'longtext');
    if (mariadb && column && isJsonCheck(clause, column.name)) column.type = 'json';
    else (table.checks ??= []).push({ ...(name !== undefined && { name }), expression: expressionText(clause, mariadb) });
  }
}

const EVENTS: Readonly<Record<string, CatalogTrigger['events'][number]>> = { INSERT: 'insert', UPDATE: 'update', DELETE: 'delete' };

async function triggers(context: DetailContext, sql: DetailSql): Promise<void> {
  for (const row of await context.read('triggers', sql.triggers)) {
    const table = context.table(...ownerOf(row));
    const name = textAt(row, ['trigger_name']);
    if (!table || name === undefined) continue;
    const timing = textAt(row, ['timing'])?.toLowerCase() === 'after' ? 'after' : 'before';
    const event = EVENTS[textAt(row, ['event']) ?? ''];
    (table.triggers ??= []).push({ name, timing, events: event ? [event] : [] });
  }
}

/** Without ANSI_QUOTES a double quoted text is a string, which `usesFinder` would take for a name. */
function withoutDoubleQuotedStrings(sql: string, sqlMode: string): string {
  if (sqlMode.includes('ANSI_QUOTES')) return sql;
  return sql.replace(/'(?:\\.|[^'\\])*'|`[^`]*`|--[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|("(?:\\.|""|[^"\\])*")/g, (whole, text: string | undefined) => (text === undefined ? whole : "''"));
}

/** Only a case sensitive server can have two tables that differ in case alone. */
function differOnlyInCase(known: readonly KnownObject[]): boolean {
  const tables = known.filter((object) => object.kind === 'table');
  return new Set(tables.map((table) => tableKey(table.schema, table.name).toLowerCase())).size < tables.length;
}

async function viewsAndRoutines(context: DetailContext, sql: DetailSql, columnRows: readonly QueryRow[], mariadb: boolean): Promise<void> {
  const viewRows = await context.read('views', sql.views);
  const routineRows = await context.read('routines', sql.routines);
  const parameterRows = await context.read('routines', sql.parameters);

  if (viewRows.length === 0 && routineRows.length === 0) return;

  const everyRoutine = await context.read('routines', EVERY_ROUTINE);
  const known: KnownObject[] = [];
  for (const row of await context.read('views', EVERY_TABLE)) {
    if (textAt(row, ['table_type']) === 'SEQUENCE') continue;
    const [schema, name] = ownerOf(row);
    known.push({ schema, name, kind: 'table' });
  }
  // MySQL calls a procedure with CALL and a function with parentheses.
  const functions = new Set(
    everyRoutine
      .filter((row) => textAt(row, ['routine_type']) === 'FUNCTION')
      .map((row) => tableKey(textAt(row, ['schema_name']) ?? '', textAt(row, ['routine_name']) ?? '').toLowerCase()),
  );
  for (const row of everyRoutine) {
    const schema = textAt(row, ['schema_name']) ?? '';
    const name = textAt(row, ['routine_name']) ?? '';
    known.push({ schema, name, kind: 'routine', procedure: !functions.has(tableKey(schema, name).toLowerCase()) });
  }
  // A table and a routine may share a name, so each kind is looked for apart. Routine names ignore case.
  const tables = known.filter((object) => object.kind === 'table');
  const findRoutines = usesFinder(known.filter((object) => object.kind === 'routine'), { mysql: true });
  const usesWith = (findTables: UsesFinder) => (sql: string, defaultSchema: string): CatalogView['uses'] => [
    ...findTables(sql, { defaultSchema }),
    ...findRoutines(sql, { defaultSchema }),
  ];
  const usesOfView = usesWith(usesFinder(tables, { caseSensitive: true, mysql: true }));
  const usesOfRoutine = differOnlyInCase(known) ? usesOfView : usesWith(usesFinder(tables, { mysql: true }));

  const columnsOf = new Map<string, QueryRow[]>();
  for (const row of columnRows) {
    const key = tableKey(...ownerOf(row));
    const own = columnsOf.get(key);
    if (own) own.push(row);
    else columnsOf.set(key, [row]);
  }

  const hiddenViews: string[] = [];
  for (const row of viewRows) {
    const [schema, name] = ownerOf(row);
    if (!context.wantsSchema(schema)) continue;
    const definition = textAt(row, ['definition']);
    if (!definition) hiddenViews.push(`${schema}.${name}`);
    const columns = (columnsOf.get(tableKey(schema, name)) ?? []).map((column): CatalogColumn => ({
      name: textAt(column, ['column_name']) ?? '',
      type: mysqlType(column),
      nullable: flagValue(findField(column, ['is_nullable'])),
      ...columnDetails(column, mariadb),
    }));
    context.catalog.views?.push({ schema, name, columns, uses: definition ? usesOfView(definition, schema) : [] });
  }
  warnHidden(context, 'views', hiddenViews);

  // A procedure and a function may have the same name.
  const routineKey = (row: QueryRow): string => ['schema_name', 'routine_name', 'routine_type'].map((field) => textAt(row, [field]) ?? '').join('\u0000');
  const parameters = new Map<string, CatalogRoutine['parameters']>();
  for (const row of parameterRows) {
    const key = routineKey(row);
    const list = parameters.get(key) ?? [];
    const name = textAt(row, ['parameter_name']);
    const mode = textAt(row, ['parameter_mode'])?.toLowerCase();
    list.push({ ...(name !== undefined && { name }), type: textAt(row, ['parameter_type']) ?? '', mode: mode === 'out' || mode === 'inout' ? mode : 'in' });
    parameters.set(key, list);
  }

  const hiddenRoutines: string[] = [];
  for (const row of routineRows) {
    const schema = textAt(row, ['schema_name']) ?? '';
    const name = textAt(row, ['routine_name']) ?? '';
    if (!context.wantsSchema(schema)) continue;
    const kind = textAt(row, ['routine_type']) === 'FUNCTION' ? 'function' : 'procedure';
    const definition = textAt(row, ['definition']);
    if (definition === undefined) hiddenRoutines.push(`${schema}.${name}`);
    const language = textAt(row, ['body_language'])?.toLowerCase();
    const returns = textAt(row, ['returns_type']);
    const comment = textAt(row, ['comment']);
    context.catalog.routines?.push({
      schema,
      name,
      kind,
      ...(language && { language }),
      parameters: parameters.get(routineKey(row)) ?? [],
      ...(kind === 'function' && returns && { returns }),
      uses: definition === undefined ? [] : usesOfRoutine(withoutDoubleQuotedStrings(definition, textAt(row, ['sql_mode']) ?? ''), schema),
      ...(comment && { comment }),
    });
  }
  warnHidden(context, 'routines', hiddenRoutines);
}

async function details(context: DetailContext): Promise<void> {
  const sql = detailSql(among(context.schemas));
  const [version] = await context.read('columns', sql.version);
  const tableRows = await context.read('columns', sql.tables);
  const columnRows = await context.read('columns', sql.columns);
  // The URL may say mysql for a MariaDB server, so the server is asked.
  const mariadb = (version && textAt(version, ['version'])?.toLowerCase().includes('mariadb')) ?? context.dialect === 'mariadb';

  for (const row of tableRows) {
    const table = context.table(...ownerOf(row));
    const comment = textAt(row, ['comment']);
    if (table && comment) table.comment = comment;
  }
  for (const row of columnRows) {
    const name = textAt(row, ['column_name']);
    const column = context.table(...ownerOf(row))?.columns.find((entry) => entry.name === name);
    if (column) Object.assign(column, columnDetails(row, mariadb));
  }
  await foreignKeyRules(context, sql, mariadb);
  await indexes(context, sql, mariadb);
  await checks(context, sql, mariadb);
  await triggers(context, sql);
  await viewsAndRoutines(context, sql, columnRows, mariadb);
}

/** MySQL and MariaDB. */
export const MYSQL_READER: ServerReader = {
  defaultSchema: '',
  currentSchema: 'SELECT DATABASE() AS db',
  schemas: EVERY_SCHEMA,
  queries: (schemas) => {
    const wanted = among(schemas);
    return {
      columns: mysqlColumns(wanted),
      primaryKeys: keyColumns(wanted, "= 'PRIMARY'"),
      uniques: keyColumns(wanted, "<> 'PRIMARY'", WITHOUT_EXPRESSIONS + WITHOUT_HIDDEN_COLUMNS),
      foreignKeys: mysqlForeignKeys(wanted),
    };
  },
  typeOf: mysqlType,
  sameName: sameNameIgnoringCase,
  isSystemSchema: (schema) => SYSTEM_SCHEMAS.has(schema.toLowerCase()),
  details,
};
