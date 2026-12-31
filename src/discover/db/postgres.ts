import type {
  CatalogColumn,
  CatalogIndex,
  CatalogIndexPart,
  CatalogParameter,
  CatalogRoutine,
  CatalogTrigger,
  CatalogUse,
  CatalogView,
  ForeignKeyAction,
} from './catalog.js';
import type { DetailContext, ServerReader } from './reader.js';
import { flagValue, tableKey, textAt, textValue, type QueryRow } from './rows.js';
import { usesFinder, type KnownObject, type UsesFinder } from './uses.js';

const userSchema = (namespace: string): string => `${namespace}.nspname <> 'information_schema' AND ${namespace}.nspname !~ '^pg_'`;

/**
 * Leaves out what an extension brought and, among functions, what the engine made for another object, such as the
 * constructors of a range type. A partitioned table also depends internally on itself, so tables only check extensions.
 */
const madeByUser = (catalog: 'pg_class' | 'pg_proc', oid: string): string => {
  const kinds = catalog === 'pg_proc' ? "'e', 'i'" : "'e'";
  return `NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend own WHERE own.classid = 'pg_catalog.${catalog}'::regclass AND own.objid = ${oid} AND own.deptype IN (${kinds}))`;
};

/** A table, foreign table, view or materialized view of the user, as `c` in the schema `n`. Partitions are part of their parent. */
const relation = (kinds: string): string =>
  `c.relkind IN (${kinds}) AND NOT c.relispartition AND ${userSchema('n')} AND ${madeByUser('pg_class', 'c.oid')}`;

const TABLES = "'r', 'p', 'f'";
const RELATIONS = "'r', 'p', 'v', 'm', 'f'";

const relationColumns = (join: 'JOIN' | 'LEFT JOIN'): string => `
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
${join} pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
${join} pg_catalog.pg_type t ON t.oid = a.atttypid`;

/**
 * Every domain with each type it stands on, as a domain may be made over another. It is read once for all columns: a
 * subquery for each one makes the server take far longer.
 */
const WITH_DOMAINS = `WITH RECURSIVE domains(oid, base_oid, not_null) AS (
  SELECT d.oid, d.typbasetype, d.typnotnull FROM pg_catalog.pg_type d WHERE d.typtype = 'd'
  UNION ALL
  SELECT domains.oid, d.typbasetype, d.typnotnull FROM domains
  JOIN pg_catalog.pg_type d ON d.oid = domains.base_oid AND d.typtype = 'd'
)`;

const TYPE_AND_NULL = `pg_catalog.format_type(a.atttypid, a.atttypmod) || repeat('[]', greatest(a.attndims - 1, 0)) AS column_type,
       CASE WHEN a.attnotnull OR a.atttypid IN (SELECT oid FROM domains WHERE not_null) THEN 'NO' ELSE 'YES' END AS is_nullable`;

const POSTGRES_COLUMNS = `
${WITH_DOMAINS}
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       a.attname AS column_name,
       ${TYPE_AND_NULL}
${relationColumns('LEFT JOIN')}
WHERE ${relation(TABLES)}
ORDER BY n.nspname, c.relname, a.attnum`;

const constraintColumns = (kind: 'p' | 'f', extra = '', joins = ''): string => `
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       con.conname AS constraint_name,
       a.attname AS column_name,
       k.ord AS position${extra}
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN LATERAL unnest(con.conkey${kind === 'f' ? ', con.confkey' : ''}) WITH ORDINALITY AS k(attnum${kind === 'f' ? ', refattnum' : ''}, ord) ON true
JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum${joins}
WHERE con.contype = '${kind}'
  AND con.conparentid = 0
  AND ${userSchema('n')}
ORDER BY n.nspname, c.relname, con.conname, k.ord`;

const POSTGRES_PRIMARY_KEYS = constraintColumns('p');

const POSTGRES_FOREIGN_KEYS = constraintColumns(
  'f',
  `,
       rn.nspname AS ref_schema,
       rc.relname AS ref_table,
       ra.attname AS ref_column`,
  `
JOIN pg_catalog.pg_class rc ON rc.oid = con.confrelid
JOIN pg_catalog.pg_namespace rn ON rn.oid = rc.relnamespace
JOIN pg_catalog.pg_attribute ra ON ra.attrelid = rc.oid AND ra.attnum = k.refattnum`,
);

/** Unique constraints and unique indexes, with the condition of a partial one: with an expression, the columns are not unique. */
const POSTGRES_UNIQUES = `
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       i.relname AS constraint_name,
       a.attname AS column_name,
       k.ord AS position,
       pg_catalog.pg_get_expr(x.indpred, x.indrelid) AS filter_definition
FROM pg_catalog.pg_index x
JOIN pg_catalog.pg_class c ON c.oid = x.indrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
CROSS JOIN LATERAL generate_series(1, x.indnkeyatts) AS k(ord)
JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = x.indkey[k.ord - 1]
WHERE x.indisunique AND NOT x.indisprimary AND x.indisvalid AND x.indexprs IS NULL
  AND ${userSchema('n')}
ORDER BY n.nspname, c.relname, i.relname, k.ord`;

const RELATIONS_SQL = `
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       c.relkind AS kind,
       pg_catalog.obj_description(c.oid, 'pg_class') AS comment
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE ${relation(RELATIONS)}
ORDER BY n.nspname, c.relname`;

/** `serial` says that the default uses a sequence that the column owns. */
const COLUMN_DETAILS_SQL = `
${WITH_DOMAINS}
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       a.attname AS column_name,
       ${TYPE_AND_NULL},
       pg_catalog.pg_get_expr(ad.adbin, ad.adrelid, true) AS expression,
       a.attidentity <> '' AS identity,
       EXISTS (
         SELECT 1 FROM pg_catalog.pg_depend used
         JOIN pg_catalog.pg_depend owned ON owned.objid = used.refobjid AND owned.classid = 'pg_catalog.pg_class'::regclass
         JOIN pg_catalog.pg_class s ON s.oid = owned.objid AND s.relkind = 'S'
         WHERE used.classid = 'pg_catalog.pg_attrdef'::regclass AND used.objid = ad.oid
           AND owned.refobjid = c.oid AND owned.refobjsubid = a.attnum AND owned.deptype = 'a'
       ) AS serial,
       a.attgenerated AS generated,
       CASE WHEN t.typtype IN ('d', 'e') THEN (
         SELECT json_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e
         WHERE e.enumtypid = a.atttypid OR e.enumtypid IN (SELECT base_oid FROM domains WHERE domains.oid = a.atttypid)
       ) END AS labels,
       pg_catalog.col_description(c.oid, a.attnum) AS comment
${relationColumns('JOIN')}
LEFT JOIN pg_catalog.pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum
WHERE ${relation(RELATIONS)}
ORDER BY n.nspname, c.relname, a.attnum`;

const FOREIGN_KEY_ACTIONS_SQL = `
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       con.conname AS constraint_name,
       con.confdeltype AS on_delete,
       con.confupdtype AS on_update
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE con.contype = 'f' AND con.conparentid = 0 AND ${userSchema('n')}`;

/** One row per column or expression of each index that no primary key or unique constraint stands behind. */
const INDEXES_SQL = `
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       i.relname AS index_name,
       x.indisunique AS is_unique,
       am.amname AS method,
       pg_catalog.pg_get_expr(x.indpred, x.indrelid, true) AS predicate,
       k.ord > x.indnkeyatts AS included,
       a.attname AS column_name,
       CASE WHEN x.indkey[k.ord - 1] = 0 THEN pg_catalog.pg_get_indexdef(x.indexrelid, k.ord, true) END AS expression,
       k.ord <= x.indnkeyatts AND (x.indoption[k.ord - 1] & 1) = 1 AS descending
FROM pg_catalog.pg_index x
JOIN pg_catalog.pg_class c ON c.oid = x.indrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_class i ON i.oid = x.indexrelid
JOIN pg_catalog.pg_am am ON am.oid = i.relam
CROSS JOIN LATERAL generate_series(1, x.indnatts) AS k(ord)
LEFT JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum = x.indkey[k.ord - 1]
WHERE ${relation("'r', 'p', 'm'")}
  AND x.indisvalid
  AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint con
                  WHERE con.conindid = x.indexrelid AND con.conrelid = x.indrelid AND con.contype IN ('p', 'u'))
ORDER BY n.nspname, c.relname, i.relname, k.ord`;

const CHECKS_SQL = `
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       con.conname AS constraint_name,
       pg_catalog.pg_get_expr(con.conbin, con.conrelid, true) AS expression
FROM pg_catalog.pg_constraint con
JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE con.contype = 'c' AND ${relation(TABLES)}
ORDER BY n.nspname, c.relname, con.conname`;

const TRIGGERS_SQL = `
SELECT n.nspname AS schema_name,
       c.relname AS table_name,
       g.tgname AS trigger_name,
       g.tgtype AS type_bits,
       pn.nspname AS routine_schema,
       p.proname AS routine_name
FROM pg_catalog.pg_trigger g
JOIN pg_catalog.pg_class c ON c.oid = g.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_proc p ON p.oid = g.tgfoid
JOIN pg_catalog.pg_namespace pn ON pn.oid = p.pronamespace
WHERE NOT g.tgisinternal AND ${relation(TABLES)}
ORDER BY n.nspname, c.relname, g.tgname`;

const VIEW_USES_SQL = `
WITH used AS (
  SELECT r.ev_class AS view_oid, d.refclassid, d.refobjid
  FROM pg_catalog.pg_rewrite r
  JOIN pg_catalog.pg_depend d ON d.classid = 'pg_catalog.pg_rewrite'::regclass AND d.objid = r.oid
)
SELECT DISTINCT n.nspname AS schema_name, c.relname AS table_name, tn.nspname AS used_schema, target.relname AS used_name, 'read' AS access
FROM used
JOIN pg_catalog.pg_class c ON c.oid = used.view_oid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_class ref ON used.refclassid = 'pg_catalog.pg_class'::regclass AND ref.oid = used.refobjid AND ref.oid <> c.oid
JOIN pg_catalog.pg_class target ON target.oid = CASE WHEN ref.relispartition THEN pg_catalog.pg_partition_root(ref.oid) ELSE ref.oid END
JOIN pg_catalog.pg_namespace tn ON tn.oid = target.relnamespace
WHERE target.relkind IN (${RELATIONS}) AND ${userSchema('tn')} AND ${madeByUser('pg_class', 'target.oid')}
UNION
SELECT DISTINCT n.nspname, c.relname, pn.nspname, p.proname, 'call'
FROM used
JOIN pg_catalog.pg_class c ON c.oid = used.view_oid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_proc p ON used.refclassid = 'pg_catalog.pg_proc'::regclass AND p.oid = used.refobjid
JOIN pg_catalog.pg_namespace pn ON pn.oid = p.pronamespace
WHERE ${userSchema('pn')} AND ${madeByUser('pg_proc', 'p.oid')}
ORDER BY 1, 2, 3, 4`;

/**
 * `to_jsonb` reads `prosqlbody` without naming it, as servers before 14 do not have it. A SQL-standard body is only
 * kept parsed, so the engine writes it out again.
 */
const ROUTINES_SQL = `
SELECT n.nspname AS schema_name,
       p.proname AS routine_name,
       p.prokind AS kind,
       l.lanname AS language,
       pg_catalog.pg_get_function_result(p.oid) AS returns,
       CASE WHEN to_jsonb(p) ->> 'prosqlbody' IS NOT NULL THEN pg_catalog.pg_get_functiondef(p.oid) ELSE p.prosrc END AS body,
       to_jsonb(p) ->> 'prosqlbody' IS NOT NULL AS standard_body,
       (SELECT substring(setting FROM '^search_path=(.*)$') FROM unnest(p.proconfig) AS setting WHERE setting LIKE 'search_path=%') AS search_path,
       array_to_json(current_schemas(false)) AS session_path,
       (SELECT json_agg(json_build_object(
                 'name', p.proargnames[arg.n],
                 'type', pg_catalog.format_type(arg.type, NULL),
                 'mode', coalesce(p.proargmodes[arg.n], 'i'),
                 'fallback', pg_catalog.pg_get_function_arg_default(p.oid, arg.n::int)) ORDER BY arg.n)
        FROM unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) WITH ORDINALITY AS arg(type, n)) AS parameters,
       pg_catalog.obj_description(p.oid, 'pg_proc') AS comment
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_language l ON l.oid = p.prolang
WHERE p.prokind IN ('f', 'p') AND ${userSchema('n')} AND ${madeByUser('pg_proc', 'p.oid')}
ORDER BY n.nspname, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid)`;

const ACTIONS: Readonly<Record<string, ForeignKeyAction>> = { c: 'cascade', n: 'set null', d: 'set default', r: 'restrict' };

const PARAMETER_MODES: Readonly<Record<string, CatalogParameter['mode']>> = { i: 'in', o: 'out', b: 'inout', v: 'variadic' };

const EVENT_BITS: readonly (readonly [number, CatalogTrigger['events'][number]])[] = [
  [4, 'insert'],
  [16, 'update'],
  [8, 'delete'],
  [32, 'truncate'],
];
const BEFORE_BIT = 2;
const INSTEAD_BIT = 64;
/** The default of a serial column: the next number and nothing more. */
const NEXT_NUMBER = /^nextval\('(?:[^']|'')*'::regclass\)$/;

const isRow = (value: unknown): value is QueryRow => typeof value === 'object' && value !== null && !Array.isArray(value);
const listAt = (row: QueryRow, name: string): readonly unknown[] => {
  const value = row[name];
  return Array.isArray(value) ? value : [];
};

const text = (row: QueryRow, name: string): string => textAt(row, [name]) ?? '';

const objectOf = (row: QueryRow, name = 'table_name'): { schema: string; name: string } => ({
  schema: text(row, 'schema_name'),
  name: text(row, name),
});

const keyOf = (row: QueryRow): string => tableKey(text(row, 'schema_name'), text(row, 'table_name'));

function commentOf(row: QueryRow): { comment?: string } {
  const comment = textAt(row, ['comment']);
  return comment === undefined ? {} : { comment };
}

function addColumnDetails(column: CatalogColumn, row: QueryRow): void {
  const expression = textAt(row, ['expression']);
  const generated = text(row, 'generated');
  const serial = flagValue(row.serial) && NEXT_NUMBER.test(expression ?? '');
  if (flagValue(row.identity) || serial) column.identity = true;
  if (expression !== undefined && generated !== '') column.generated = { expression, stored: generated === 's' };
  else if (expression !== undefined && !serial) column.default = expression;
  const values = listAt(row, 'labels').flatMap((label) => textValue(label) ?? []);
  if (values.length > 0) column.values = values;
  Object.assign(column, commentOf(row));
}

async function readRelations(context: DetailContext, known: KnownObject[]): Promise<Map<string, CatalogView>> {
  const views = new Map<string, CatalogView>();
  for (const row of await context.read('views', RELATIONS_SQL)) {
    const { schema, name } = objectOf(row);
    known.push({ schema, name, kind: 'table' });
    const kind = text(row, 'kind');
    if (kind === 'v' || kind === 'm') {
      if (!context.wantsSchema(schema)) continue;
      views.set(keyOf(row), { schema, name, ...(kind === 'm' && { materialized: true }), columns: [], uses: [], ...commentOf(row) });
    } else {
      const table = context.table(schema, name);
      if (table) Object.assign(table, commentOf(row));
    }
  }
  return views;
}

async function readColumns(context: DetailContext, views: ReadonlyMap<string, CatalogView>): Promise<void> {
  const byTable = new Map<string, Map<string, CatalogColumn>>();
  for (const table of context.catalog.tables) {
    byTable.set(tableKey(table.schema, table.name), new Map(table.columns.map((column) => [column.name, column])));
  }
  for (const row of await context.read('columns', COLUMN_DETAILS_SQL)) {
    const key = keyOf(row);
    const name = text(row, 'column_name');
    const view = views.get(key);
    if (view) {
      const column: CatalogColumn = { name, type: text(row, 'column_type'), nullable: flagValue(row.is_nullable) };
      addColumnDetails(column, row);
      view.columns.push(column);
    } else {
      const column = byTable.get(key)?.get(name);
      if (column) addColumnDetails(column, row);
    }
  }
}

async function readForeignKeyActions(context: DetailContext): Promise<void> {
  for (const row of await context.read('foreignKeys', FOREIGN_KEY_ACTIONS_SQL)) {
    const { schema, name } = objectOf(row);
    const constraint = text(row, 'constraint_name');
    const key = context.table(schema, name)?.foreignKeys.find((entry) => entry.name === constraint);
    if (!key) continue;
    const onDelete = ACTIONS[text(row, 'on_delete')];
    const onUpdate = ACTIONS[text(row, 'on_update')];
    if (onDelete) key.onDelete = onDelete;
    if (onUpdate) key.onUpdate = onUpdate;
  }
}

function indexPart(row: QueryRow): CatalogIndexPart {
  const expression = textAt(row, ['expression']);
  return {
    ...(expression === undefined ? { column: text(row, 'column_name') } : { expression }),
    ...(flagValue(row.descending) && { desc: true }),
  };
}

async function readIndexes(context: DetailContext, views: ReadonlyMap<string, CatalogView>): Promise<void> {
  const indexes = new Map<string, CatalogIndex>();
  for (const row of await context.read('indexes', INDEXES_SQL)) {
    const { schema, name } = objectOf(row);
    const owner = views.get(keyOf(row)) ?? context.table(schema, name);
    if (!owner) continue;
    const indexName = text(row, 'index_name');
    const key = tableKey(schema, indexName);
    let index = indexes.get(key);
    if (!index) {
      const where = textAt(row, ['predicate']);
      const method = text(row, 'method');
      index = {
        name: indexName,
        unique: flagValue(row.is_unique),
        parts: [],
        ...(where !== undefined && { where }),
        ...(method !== 'btree' && { method }),
      };
      indexes.set(key, index);
      (owner.indexes ??= []).push(index);
    }
    if (flagValue(row.included)) (index.include ??= []).push(text(row, 'column_name'));
    else index.parts.push(indexPart(row));
  }
}

async function readChecks(context: DetailContext): Promise<void> {
  for (const row of await context.read('checks', CHECKS_SQL)) {
    const { schema, name } = objectOf(row);
    const table = context.table(schema, name);
    if (table) (table.checks ??= []).push({ name: text(row, 'constraint_name'), expression: text(row, 'expression') });
  }
}

async function readTriggers(context: DetailContext): Promise<void> {
  for (const row of await context.read('triggers', TRIGGERS_SQL)) {
    const { schema, name } = objectOf(row);
    const table = context.table(schema, name);
    if (!table) continue;
    const bits = Number(text(row, 'type_bits'));
    (table.triggers ??= []).push({
      name: text(row, 'trigger_name'),
      timing: bits & INSTEAD_BIT ? 'instead of' : bits & BEFORE_BIT ? 'before' : 'after',
      events: EVENT_BITS.filter(([bit]) => bits & bit).map(([, event]) => event),
      routine: { schema: text(row, 'routine_schema'), name: text(row, 'routine_name') },
    });
  }
}

async function readViewUses(context: DetailContext, views: ReadonlyMap<string, CatalogView>): Promise<void> {
  if (views.size === 0) return;
  for (const row of await context.read('views', VIEW_USES_SQL)) {
    const access: CatalogUse['access'] = text(row, 'access') === 'call' ? 'call' : 'read';
    views.get(keyOf(row))?.uses.push({ schema: text(row, 'used_schema'), name: text(row, 'used_name'), access });
  }
}

/** Removes the string literals that `usesFinder` cannot tell apart from code: dollar-quoted and escape strings. */
const STRINGS_AND_SKIPPED = /(--[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"]|"")*")|\b[eE]'(?:\\[\s\S]|''|[^'\\])*'|'(?:''|[^'])*'|(\$(?:[\p{L}_][\p{L}\p{N}_]*)?\$)[\s\S]*?\2/gu;

/** The part of a routine that does things, ready to be searched for names. */
function searchable(body: string, standardBody: boolean): string {
  const source = standardBody ? body.slice(Math.max(body.search(/^(?:BEGIN ATOMIC|RETURN )/m), 0)) : body;
  return source.replace(STRINGS_AND_SKIPPED, (_match, kept: string | undefined) => kept ?? "''");
}

/** Schemas that an unqualified name of the routine is looked up in, in order. */
function searchPathOf(row: QueryRow, standardBody: boolean, defaultSchema: string): string[] {
  const own = textAt(row, ['search_path']);
  // The engine writes a SQL-standard body out by the path of this session, whatever the routine sets.
  if (standardBody || own === undefined) return [...listAt(row, 'session_path').flatMap((schema) => textValue(schema) ?? []), defaultSchema];
  return own
    .split(',')
    .map((schema) => schema.trim().replace(/^"(.*)"$/, '$1'))
    .filter((schema) => schema !== '' && schema !== '$user');
}

function usesOfRoutine(row: QueryRow, finders: readonly UsesFinder[], defaultSchema: string): CatalogUse[] {
  const language = text(row, 'language');
  if (language !== 'sql' && language !== 'plpgsql') return [];
  const standardBody = flagValue(row.standard_body);
  const sql = searchable(text(row, 'body'), standardBody);
  const options = { defaultSchema: searchPathOf(row, standardBody, defaultSchema), plpgsql: language === 'plpgsql' };
  return finders.flatMap((find) => find(sql, options));
}

async function readRoutines(context: DetailContext, known: KnownObject[]): Promise<CatalogRoutine[]> {
  const rows = await context.read('routines', ROUTINES_SQL);
  for (const row of rows) known.push({ ...objectOf(row, 'routine_name'), kind: 'routine' });
  // Apart, so a table and a routine with the same name do not hide each other.
  const finders = (['table', 'routine'] as const).map((kind) => usesFinder(known.filter((object) => object.kind === kind), { caseSensitive: true }));
  return rows
    .filter((row) => context.wantsSchema(text(row, 'schema_name')))
    .map((row) => {
      const parameters: CatalogParameter[] = [];
      const returnsColumns: CatalogColumn[] = [];
      for (const argument of listAt(row, 'parameters').filter(isRow)) {
        const name = text(argument, 'name');
        const type = text(argument, 'type');
        const mode = PARAMETER_MODES[text(argument, 'mode')];
        if (!mode) returnsColumns.push({ name, type, nullable: true });
        else parameters.push({ ...(name !== '' && { name }), type, mode, ...(textAt(argument, ['fallback']) !== undefined && { optional: true }) });
      }
      const kind = text(row, 'kind') === 'p' ? 'procedure' : 'function';
      const returns = textAt(row, ['returns']);
      return {
        ...objectOf(row, 'routine_name'),
        kind,
        language: text(row, 'language'),
        parameters,
        ...(kind === 'function' && returns !== undefined && { returns }),
        ...(returnsColumns.length > 0 && { returnsColumns }),
        uses: usesOfRoutine(row, finders, context.catalog.defaultSchema),
        ...commentOf(row),
      };
    });
}

async function postgresDetails(context: DetailContext): Promise<void> {
  const known: KnownObject[] = [];
  const views = await readRelations(context, known);
  await readColumns(context, views);
  await readForeignKeyActions(context);
  await readIndexes(context, views);
  await readChecks(context);
  await readTriggers(context);
  await readViewUses(context, views);
  context.catalog.views = [...views.values()];
  context.catalog.routines = await readRoutines(context, known);
}

export const POSTGRES_READER: ServerReader = {
  defaultSchema: 'public',
  currentSchema: 'SELECT current_schema() AS db',
  queries: () => ({
    columns: POSTGRES_COLUMNS,
    primaryKeys: POSTGRES_PRIMARY_KEYS,
    uniques: POSTGRES_UNIQUES,
    foreignKeys: POSTGRES_FOREIGN_KEYS,
  }),
  typeOf: (row) => text(row, 'column_type'),
  sameName: (a, b) => a === b,
  isSystemSchema: (schema) => schema === 'information_schema' || schema.startsWith('pg_'),
  details: postgresDetails,
};
