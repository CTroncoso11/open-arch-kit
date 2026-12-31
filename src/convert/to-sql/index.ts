import { UnsupportedConversionError } from 'oak-format/engine/dsl/document.js';
import {
  keyColumnName,
  keyColumnType,
  keyPairs,
  keyProblem,
  keyRole,
  matchKey,
  normalizeName,
  serialKind,
  stripMarks,
  type KeyEntity,
  type KeyRelation,
} from 'oak-format/engine/model/er/keys.js';
import type { Cardinality, ColumnKey, ErColumn, ErSpec } from 'oak-format/engine/types.js';
import { SQL_DIALECT_LABELS, type SqlDialect } from './dialects.js';
import { convertTexts } from '../../i18n/convert.js';
import { tablesOnly } from '../er-objects.js';
import { Losses } from '../losses.js';
import { UniqueNames } from '../unique-names.js';

export const sqlOnlyErMessage = (): string => convertTexts().toSql.onlyEr;

interface ColumnDef {
  name: string;
  type?: string;
  key?: ColumnKey;
  nullable?: boolean;
  autoIncrement: boolean;
}

interface UniqueDef {
  name: string;
  columns: string[];
}

interface FkDef {
  name: string;
  columns: string[];
  refTable: TableDef;
  refColumns: string[];
  deferred: boolean;
}

interface TableDef {
  index: number;
  id: string;
  name: string;
  parts: string[];
  columns: ColumnDef[];
  pkColumns: string[];
  pkName?: string;
  uniques: UniqueDef[];
  /** The columns of each one of `uniques`. */
  uniqueKeys: Set<string>;
  fks: FkDef[];
}

type IntSize = 'small' | 'int' | 'big';

const DEFAULTS: Record<SqlDialect, string> = {
  postgres: 'TEXT',
  mysql: 'VARCHAR(255)',
  mariadb: 'VARCHAR(255)',
  sqlite: 'TEXT',
  sqlserver: 'NVARCHAR(255)',
};

const ALIASES: Record<SqlDialect, Record<string, string>> = {
  postgres: {
    uuid: 'UUID',
    text: 'TEXT',
    bool: 'BOOLEAN',
    boolean: 'BOOLEAN',
    timestamp: 'TIMESTAMP',
    timestamptz: 'TIMESTAMPTZ',
    datetime: 'TIMESTAMP',
    json: 'JSON',
    jsonb: 'JSONB',
    string: 'TEXT',
    number: 'NUMERIC',
    double: 'DOUBLE PRECISION',
    blob: 'BYTEA',
  },
  mysql: {
    uuid: 'CHAR(36)',
    text: 'TEXT',
    bool: 'TINYINT(1)',
    boolean: 'TINYINT(1)',
    timestamp: 'DATETIME',
    timestamptz: 'DATETIME',
    datetime: 'DATETIME',
    json: 'JSON',
    jsonb: 'JSON',
    string: 'VARCHAR(255)',
    varchar: 'VARCHAR(255)',
    nvarchar: 'VARCHAR(255)',
    'character varying': 'VARCHAR(255)',
    number: 'DECIMAL(38,10)',
    bytea: 'LONGBLOB',
    'timestamp without time zone': 'DATETIME',
    'timestamp with time zone': 'DATETIME',
  },
  mariadb: {
    uuid: 'CHAR(36)',
    text: 'TEXT',
    bool: 'TINYINT(1)',
    boolean: 'TINYINT(1)',
    timestamp: 'DATETIME',
    timestamptz: 'DATETIME',
    datetime: 'DATETIME',
    json: 'JSON',
    jsonb: 'JSON',
    string: 'VARCHAR(255)',
    varchar: 'VARCHAR(255)',
    nvarchar: 'VARCHAR(255)',
    'character varying': 'VARCHAR(255)',
    number: 'DECIMAL(38,10)',
    bytea: 'LONGBLOB',
    'timestamp without time zone': 'DATETIME',
    'timestamp with time zone': 'DATETIME',
  },
  sqlite: {
    uuid: 'TEXT',
    text: 'TEXT',
    bool: 'INTEGER',
    boolean: 'INTEGER',
    timestamp: 'TEXT',
    timestamptz: 'TEXT',
    datetime: 'TEXT',
    json: 'TEXT',
    jsonb: 'TEXT',
    string: 'TEXT',
    number: 'NUMERIC',
  },
  sqlserver: {
    uuid: 'UNIQUEIDENTIFIER',
    text: 'NVARCHAR(MAX)',
    bool: 'BIT',
    boolean: 'BIT',
    timestamp: 'DATETIME2',
    timestamptz: 'DATETIMEOFFSET',
    datetime: 'DATETIME2',
    json: 'NVARCHAR(MAX)',
    jsonb: 'NVARCHAR(MAX)',
    string: 'NVARCHAR(255)',
    varchar: 'VARCHAR(255)',
    nvarchar: 'NVARCHAR(255)',
    'character varying': 'VARCHAR(255)',
    number: 'DECIMAL(38,10)',
    double: 'FLOAT',
    blob: 'VARBINARY(MAX)',
    bytea: 'VARBINARY(MAX)',
    'timestamp without time zone': 'DATETIME2',
    'timestamp with time zone': 'DATETIMEOFFSET',
  },
};

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/));
const MYSQL_TYPES =
  'bit tinyint bool boolean smallint mediumint int integer bigint int1 int2 int3 int4 int8 middleint decimal dec numeric fixed float float4 float8 double real serial date datetime timestamp time year char character varchar varcharacter nchar nvarchar national long binary varbinary tinyblob blob mediumblob longblob tinytext text mediumtext longtext enum set json geometry point linestring polygon multipoint multilinestring multipolygon geometrycollection';

/** The first word of the types that each engine brings. SQLite takes any word as a type. */
const OWN_TYPES: Partial<Record<SqlDialect, ReadonlySet<string>>> = {
  postgres: words(
    'bigint int8 bigserial serial8 bit varbit boolean bool box bytea character char bpchar varchar national nchar cidr circle date double inet integer int int4 interval json jsonb jsonpath line lseg macaddr macaddr8 money name numeric decimal dec path pg_lsn pg_snapshot point polygon real float float4 float8 smallint int2 smallserial serial2 serial serial4 text time timetz timestamp timestamptz tsquery tsvector uuid xml oid regclass regtype regproc int4range int8range numrange tsrange tstzrange daterange int4multirange int8multirange nummultirange tsmultirange tstzmultirange datemultirange',
  ),
  mysql: words(`${MYSQL_TYPES} vector`),
  mariadb: words(`${MYSQL_TYPES} uuid inet4 inet6 vector`),
  sqlserver: words(
    'bigint numeric bit smallint decimal dec smallmoney int integer tinyint money float real double date datetimeoffset datetime2 smalldatetime datetime time char character varchar text nchar nvarchar ntext national binary varbinary image rowversion timestamp hierarchyid uniqueidentifier sql_variant sysname xml geometry geography json vector',
  ),
};
const ONLY_MYSQL = /\b(?:unsigned|zerofill|character set)\b/i;

/** Whether the engine brings the type. A name in quotes or with a schema is one that the person made. */
function isOwnType(written: string, dialect: SqlDialect): boolean {
  const own = OWN_TYPES[dialect];
  const first = /^[\p{L}\p{N}_]+(?!\.|[\p{L}\p{N}_])/u.exec(written)?.[0].toLowerCase();
  if (own === undefined || first === undefined) return true;
  return own.has(first) && (dialect === 'mysql' || dialect === 'mariadb' || !ONLY_MYSQL.test(written));
}

/** Types without a length, which these engines do not let in a key. */
const UNBOUNDED: Partial<Record<SqlDialect, RegExp>> = {
  mysql: /^(?:tiny|medium|long)?(?:text|blob)$/i,
  mariadb: /^(?:tiny|medium|long)?(?:text|blob)$/i,
  sqlserver: /^(?:n?text|n?varchar *\( *max *\)|varbinary *\( *max *\))$/i,
};
/** The longest name of a constraint. */
const CONSTRAINT_MAX: Record<SqlDialect, number> = { postgres: 63, mysql: 64, mariadb: 64, sqlite: Infinity, sqlserver: 128 };
/** The schema that is always there. */
const OWN_SCHEMA: Partial<Record<SqlDialect, string>> = { postgres: 'public', sqlite: 'main', sqlserver: 'dbo' };

const CONTROL = /[\u0000-\u001f\u007f]/;

function slugIdentifier(raw: string, fallback: string): string {
  const slug = stripMarks(raw)
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || fallback;
}

function cleanIdentifier(raw: string, fallback: string, report: (clean: string) => void): string {
  if (raw.trim() !== '' && !CONTROL.test(raw)) return raw;
  const clean = slugIdentifier(raw, fallback);
  report(clean);
  return clean;
}

function autoIncrementType(dialect: SqlDialect, size: IntSize): string {
  if (dialect === 'postgres') return size === 'big' ? 'BIGSERIAL' : size === 'small' ? 'SMALLSERIAL' : 'SERIAL';
  if (dialect === 'sqlite') return 'INTEGER';
  const base = size === 'big' ? 'BIGINT' : size === 'small' ? 'SMALLINT' : 'INT';
  if (dialect === 'sqlserver') return `${base} IDENTITY(1,1)`;
  return `${base} AUTO_INCREMENT`;
}

function quoteIdentifier(raw: string, dialect: SqlDialect): string {
  if (dialect === 'mysql' || dialect === 'mariadb') return `\`${raw.replaceAll('`', '``')}\``;
  if (dialect === 'sqlserver') return `[${raw.replaceAll(']', ']]')}]`;
  return `"${raw.replaceAll('"', '""')}"`;
}

/** Names of tables and columns, where capital letters make no difference. */
const sqlNames = (used: Iterable<string> = []): UniqueNames => new UniqueNames({ separator: '_', ignoreCase: true }, used);

/** What a table name may have in each engine: its database is only written in SQL Server. */
const NAME_PARTS: Record<SqlDialect, number> = { postgres: 2, mysql: 2, mariadb: 2, sqlite: 1, sqlserver: 3 };

/** The parts of a type: a word or a name in quotes, then the values between brackets. No part can hold a quote mark, a `;` or a comment. */
const WORD = '[\\p{L}\\p{N}_]+';
const NAME = `(?:${WORD}|"${WORD}(?: ${WORD})*"|\`${WORD}(?: ${WORD})*\`|\\[${WORD}(?: ${WORD})*\\])`;
const VALUE = `(?:'(?:[^'\\\\]|'')*'|-?\\d+|${WORD}(?: +${WORD})*)`;
const COLUMN_TYPE = new RegExp(`^${NAME}(?:(?: +|\\.)${NAME})*(?: *\\( *${VALUE}(?: *, *${VALUE})* *\\)(?: +${WORD})*)?(?: *\\[\\d*\\])*$`, 'u');

function mapColumnType(col: ColumnDef, table: TableDef, dialect: SqlDialect, losses: Losses): string {
  if (col.type === undefined) {
    const fallback = DEFAULTS[dialect];
    losses.add(convertTexts().toSql.untypedColumn(`${table.name}.${col.name}`, fallback));
    return fallback;
  }
  if (col.autoIncrement) return autoIncrementType(dialect, serialKind(col.type) ?? 'int');
  const alias = col.type.trim().toLowerCase().replace(/\s+/g, ' ');
  const tableAliases = ALIASES[dialect];
  if (Object.hasOwn(tableAliases, alias)) {
    const mapped = tableAliases[alias];
    if (mapped !== undefined) return mapped;
  }
  const sized = /^string ?\( ?(\d+) ?\)$/.exec(alias)?.[1];
  if (sized !== undefined) return `${dialect === 'sqlserver' ? 'NVARCHAR' : 'VARCHAR'}(${sized})`;
  const written = col.type.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (COLUMN_TYPE.test(written)) {
    if (!isOwnType(written, dialect)) losses.add(convertTexts().toSql.foreignType(`${table.name}.${col.name}`, written.slice(0, 60), SQL_DIALECT_LABELS[dialect]));
    return written;
  }
  const fallback = DEFAULTS[dialect];
  losses.add(convertTexts().toSql.invalidType(`${table.name}.${col.name}`, written.slice(0, 60), fallback));
  return fallback;
}

/** The type of a column of a key, which needs a length in some engines. */
function keyType(type: string, col: ColumnDef, table: TableDef, dialect: SqlDialect, losses: Losses): string {
  if (!UNBOUNDED[dialect]?.test(type)) return type;
  const bounded = /blob|binary/i.test(type) ? 'VARBINARY(255)' : DEFAULTS[dialect];
  losses.add(convertTexts().toSql.keyLength(`${table.name}.${col.name}`, type, bounded));
  return bounded;
}

function baseColumn(col: ErColumn, name: string): ColumnDef {
  const type = col.type?.trim();
  const column: ColumnDef = { name, autoIncrement: false };
  if (type !== undefined && type !== '') column.type = type;
  if (col.key !== undefined) column.key = col.key;
  if (col.nullable !== undefined) column.nullable = col.nullable;
  if (column.key === 'pk' && column.type !== undefined && serialKind(column.type) !== undefined) column.autoIncrement = true;
  return column;
}

/**
 * Finds the table that a column without a relation points to, by its name: `user_id`, then the name of the key alone,
 * then the name of the table. The first table with that name wins.
 */
function targetFinder(tables: readonly TableDef[]): (table: TableDef, col: ColumnDef) => TableDef | undefined {
  const byNameAndKey = new Map<string, TableDef[]>();
  const byKey = new Map<string, TableDef[]>();
  const byName = new Map<string, TableDef[]>();
  const put = (map: Map<string, TableDef[]>, name: string, table: TableDef): void => {
    const key = normalizeName(name);
    const same = map.get(key);
    // Two are enough: the one asking may be the first, and nobody asks for the third.
    if (!same) map.set(key, [table]);
    else if (same.length < 2) same.push(table);
  };
  for (const table of tables) {
    const [key, ...others] = table.pkColumns;
    if (key === undefined || others.length > 0) continue;
    put(byNameAndKey, `${table.name}_${key}`, table);
    put(byKey, key, table);
    put(byName, table.name, table);
  }
  return (table, col) => {
    const name = normalizeName(col.name);
    const other = (map: Map<string, TableDef[]>): TableDef | undefined => map.get(name)?.find((target) => target !== table);
    return byNameAndKey.get(name)?.[0] ?? other(byKey) ?? other(byName);
  };
}

/** Every table after the ones its keys point to. `onCycle` gets a table and one that it points to which comes later. */
function inOrderOfKeys(tables: readonly TableDef[], onCycle: (table: TableDef, target: TableDef) => void): TableDef[] {
  const ordered: TableDef[] = [];
  const state = new Map<TableDef, 'visiting' | 'done'>();
  // A list of our own and not recursion: a chain of thousands of tables does not fit in the stack of calls.
  const open: { table: TableDef; targets: TableDef[] }[] = [];
  const enter = (table: TableDef): void => {
    state.set(table, 'visiting');
    open.push({ table, targets: [...new Set(table.fks.map((fk) => fk.refTable))].sort((a, b) => b.index - a.index) });
  };
  for (const root of tables) {
    if (!state.has(root)) enter(root);
    for (let at = open.at(-1); at; at = open.at(-1)) {
      const target = at.targets.pop();
      if (target === undefined) {
        state.set(at.table, 'done');
        ordered.push(at.table);
        open.pop();
      } else if (target !== at.table && state.get(target) === 'visiting') onCycle(at.table, target);
      else if (!state.has(target)) enter(target);
    }
  }
  return ordered;
}

export function toSql(spec: ErSpec, dialect: SqlDialect): { text: string; losses: string[] } {
  const type = typeof spec === 'object' && spec !== null ? (spec as { type?: unknown }).type : undefined;
  if (type !== 'er') throw new UnsupportedConversionError(sqlOnlyErMessage());
  const losses = new Losses();
  const quote = (raw: string): string => quoteIdentifier(raw, dialect);
  const tableRef = (table: TableDef): string => table.parts.map(quote).join('.');
  const constraintNames = new UniqueNames({ separator: '_', ignoreCase: true, max: CONSTRAINT_MAX[dialect] });
  const constraintName = (base: string): string => constraintNames.take(base);
  const tableNames = sqlNames();

  const addUnique = (table: TableDef, columns: string[]): void => {
    const key = columns.map((name) => name.toLowerCase()).join('\u0000');
    if (table.uniqueKeys.has(key)) return;
    table.uniqueKeys.add(key);
    table.uniques.push({ name: constraintName(`uq_${table.name}_${columns.join('_')}`), columns: [...columns] });
  };

  const entityTables: TableDef[] = [];
  const joinTables: TableDef[] = [];
  const tablesById = new Map<string, TableDef>();
  const keyEntities = new Map<string, KeyEntity>();
  const columnNamesByEntity = new Map<string, Map<string, string>>();
  const diagram = tablesOnly(spec, losses);
  for (const entity of diagram.entities) {
    const cleanedParts = entity.id.split('.').map((part) =>
      cleanIdentifier(part, convertTexts().toSql.table, (clean) => losses.add(convertTexts().toSql.invalidTable(entity.id, clean))),
    );
    const cleanedId = cleanedParts.join('.');
    const qualified = tableNames.take(cleanedId);
    const last = cleanedParts.at(-1) ?? convertTexts().toSql.table;
    // What makes the name another one goes at its end, so only the last part changes.
    const parts = [...cleanedParts.slice(0, -1), `${last}${qualified.slice(cleanedId.length)}`];
    if (qualified !== cleanedId) losses.add(convertTexts().toSql.repeatedTable(cleanedId, qualified));
    const name = parts[parts.length - 1] ?? convertTexts().toSql.table;
    const usedNames = sqlNames();
    const columns: ColumnDef[] = [];
    const columnNames = new Map<string, string>();
    for (const col of entity.columns) {
      const rawName = cleanIdentifier(col.name, convertTexts().toSql.column, (clean) => losses.add(convertTexts().toSql.invalidColumn(col.name, name, clean)));
      const colName = usedNames.take(rawName);
      if (colName !== rawName) losses.add(convertTexts().toSql.repeatedColumn(rawName, name, colName));
      if (!columnNames.has(col.name)) columnNames.set(col.name, colName);
      columns.push(baseColumn(col, colName));
    }
    if (columns.length === 0) {
      columns.push({ name: 'id', type: DEFAULTS[dialect], autoIncrement: false });
      losses.add(convertTexts().toSql.noColumns(name));
    }
    const table: TableDef = {
      index: entityTables.length,
      id: qualified,
      name,
      parts,
      columns,
      pkColumns: columns.filter((col) => col.key === 'pk').map((col) => col.name),
      uniques: [],
      uniqueKeys: new Set(),
      fks: [],
    };
    if (table.pkColumns.length > 0) table.pkName = constraintName(`pk_${table.name}`);
    for (const col of columns) if (col.key === 'uk') addUnique(table, [col.name]);
    entityTables.push(table);
    tablesById.set(entity.id, table);
    keyEntities.set(entity.id, { id: qualified, columns });
    columnNamesByEntity.set(entity.id, columnNames);
  }

  const usedColumns = new Map<TableDef, Set<ColumnDef>>();
  const isUsed = (table: TableDef, col: ColumnDef): boolean => usedColumns.get(table)?.has(col) ?? false;
  const markUsed = (table: TableDef, col: ColumnDef): void => {
    const set = usedColumns.get(table) ?? new Set<ColumnDef>();
    set.add(col);
    usedColumns.set(table, set);
  };
  const columnOf = (table: TableDef, name: string): ColumnDef | undefined => table.columns.find((col) => col.name === name);

  const addJoinTable = (from: TableDef, to: TableDef, rel: ErSpec['relations'][number]): void => {
    if (from.pkColumns.length === 0 || to.pkColumns.length === 0) {
      losses.add(convertTexts().toSql.joinWithoutKey(rel.from, rel.to));
      return;
    }
    const baseName = `${from.name}_${to.name}`;
    const name = tableNames.take(baseName);
    if (name !== baseName) losses.add(convertTexts().toSql.joinExists(baseName, name));
    const columns: ColumnDef[] = [];
    const usedNames = sqlNames();
    const joinColumn = (side: TableDef, pkName: string): string => {
      const pk = columnOf(side, pkName);
      const base = `${side.name}_${pkName}`;
      const colName = usedNames.take(base);
      const type = keyColumnType(pk?.type) ?? DEFAULTS[dialect];
      columns.push({ name: colName, type, key: 'pk', autoIncrement: false });
      return colName;
    };
    const fromColumns = from.pkColumns.map((pkName) => joinColumn(from, pkName));
    const toColumns = to.pkColumns.map((pkName) => joinColumn(to, pkName));
    const table: TableDef = {
      index: entityTables.length + joinTables.length,
      id: name,
      name,
      parts: [name],
      columns,
      pkColumns: [...fromColumns, ...toColumns],
      uniques: [],
      uniqueKeys: new Set(),
      fks: [],
    };
    table.pkName = constraintName(`pk_${table.name}`);
    table.fks.push({ name: constraintName(`fk_${table.name}_${from.name}`), columns: fromColumns, refTable: from, refColumns: [...from.pkColumns], deferred: false });
    table.fks.push({ name: constraintName(`fk_${table.name}_${to.name}`), columns: toColumns, refTable: to, refColumns: [...to.pkColumns], deferred: false });
    joinTables.push(table);
  };

  /** A child that can go without its parent leaves the key empty, unless its column says something else. */
  const allowNull = (parentCard: Cardinality, child: TableDef, columns: readonly ColumnDef[]): void => {
    if (parentCard !== 'zero-one') return;
    for (const col of columns) if (!child.pkColumns.includes(col.name)) col.nullable ??= true;
  };

  /** A foreign key can only point to columns that cannot repeat. */
  const ensureUnique = (table: TableDef, columns: string[]): void => {
    const isSame = (key: readonly string[]): boolean => key.length === columns.length && columns.every((name) => key.includes(name));
    if (isSame(table.pkColumns) || table.uniques.some((unique) => isSame(unique.columns))) return;
    addUnique(table, columns);
    losses.add(convertTexts().toSql.uniqueTarget(`${table.name} (${columns.join(', ')})`));
  };

  const addBoundFk = (parent: TableDef, child: TableDef, oneToOne: boolean, parentCard: Cardinality, pairs: readonly { parent: string; child: string }[]): void => {
    const chosen: ColumnDef[] = [];
    for (const pair of pairs) {
      const col = columnOf(child, pair.child);
      if (col === undefined) return;
      chosen.push(col);
    }
    for (const col of chosen) markUsed(child, col);
    allowNull(parentCard, child, chosen);
    const names = chosen.map((col) => col.name);
    child.fks.push({
      name: constraintName(`fk_${child.name}_${parent.name}`),
      columns: names,
      refTable: parent,
      refColumns: pairs.map((pair) => pair.parent),
      deferred: false,
    });
    ensureUnique(parent, pairs.map((pair) => pair.parent));
    if (oneToOne) addUnique(child, names);
  };

  const addRelationFk = (parent: TableDef, child: TableDef, rel: ErSpec['relations'][number], oneToOne: boolean, parentCard: Cardinality): void => {
    if (parent.pkColumns.length === 0) {
      losses.add(convertTexts().toSql.noParentKey(child.name, parent.name));
      return;
    }
    const taken = new Set(child.columns.filter((col) => isUsed(child, col)).map((col) => col.name));
    const match = matchKey({ id: parent.id, columns: parent.columns }, { id: child.id, columns: child.columns }, {
      identifying: rel.identifying,
      taken,
    });
    const matched = new Map(match.pairs.map((pair) => [pair.parent, pair.child]));
    const childColumnNames = new Set(child.columns.map((col) => col.name));
    const chosen: ColumnDef[] = [];
    const generated: string[] = [];
    for (const pkName of parent.pkColumns) {
      const pk = columnOf(parent, pkName);
      if (!pk) continue;
      const matchedName = matched.get(pkName);
      if (matchedName !== undefined) {
        const col = columnOf(child, matchedName);
        if (col !== undefined) {
          chosen.push(col);
          continue;
        }
      }
      const name = keyColumnName(parent.id, pkName, childColumnNames);
      childColumnNames.add(name);
      const type = keyColumnType(pk.type) ?? DEFAULTS[dialect];
      const created: ColumnDef = { name, type, key: 'fk', autoIncrement: false };
      child.columns.push(created);
      chosen.push(created);
      generated.push(name);
    }
    if (chosen.length === 0) return;
    for (const col of chosen) markUsed(child, col);
    allowNull(parentCard, child, chosen);
    if (generated.length > 0) {
      losses.add(convertTexts().toSql.addedKey(rel.from, rel.to, generated.map((name) => `"${name}"`).join(', '), child.name));
    }
    const names = chosen.map((col) => col.name);
    child.fks.push({
      name: constraintName(`fk_${child.name}_${parent.name}`),
      columns: names,
      refTable: parent,
      refColumns: [...parent.pkColumns],
      deferred: false,
    });
    if (oneToOne) addUnique(child, names);
  };

  const prepareRelation = (rel: ErSpec['relations'][number]): KeyRelation => {
    const mapColumns = (names: readonly string[] | undefined, entityId: string): string[] | undefined => {
      if (names === undefined) return undefined;
      const map = columnNamesByEntity.get(entityId);
      return names.map((name) => map?.get(name) ?? name);
    };
    return {
      from: rel.from,
      to: rel.to,
      fromCard: rel.fromCard,
      toCard: rel.toCard,
      identifying: rel.identifying,
      fromColumns: mapColumns(rel.fromColumns, rel.from),
      toColumns: mapColumns(rel.toColumns, rel.to),
    };
  };

  const unbound: ErSpec['relations'][number][] = [];
  for (const rel of diagram.relations) {
    if (rel.fromColumns === undefined && rel.toColumns === undefined) {
      unbound.push(rel);
      continue;
    }
    const prepared = prepareRelation(rel);
    const problem = keyProblem(prepared, keyEntities);
    if (problem !== undefined) {
      losses.add(problem);
      unbound.push(rel);
      continue;
    }
    const role = keyRole(prepared);
    const pairs = keyPairs(prepared);
    if (role === undefined || pairs === undefined) {
      unbound.push(rel);
      continue;
    }
    const from = tablesById.get(rel.from);
    const to = tablesById.get(rel.to);
    if (!from || !to) {
      losses.add(convertTexts().toSql.missingEntity(rel.from, rel.to));
      continue;
    }
    const parent = role.parent === 'from' ? from : to;
    const child = role.child === 'from' ? from : to;
    addBoundFk(parent, child, role.unique, role.parent === 'from' ? rel.fromCard : rel.toCard, pairs);
  }

  for (const rel of unbound) {
    const from = tablesById.get(rel.from);
    const to = tablesById.get(rel.to);
    if (!from || !to) {
      losses.add(convertTexts().toSql.missingEntity(rel.from, rel.to));
      continue;
    }
    const role = keyRole(rel);
    if (role === undefined) {
      addJoinTable(from, to, rel);
      continue;
    }
    const parent = role.parent === 'from' ? from : to;
    const child = role.child === 'from' ? from : to;
    addRelationFk(parent, child, rel, role.unique, role.parent === 'from' ? rel.fromCard : rel.toCard);
  }

  const inferFkTarget = targetFinder(entityTables);
  for (const table of entityTables) {
    for (const col of table.columns) {
      if (col.key !== 'fk' || isUsed(table, col)) continue;
      const target = inferFkTarget(table, col);
      if (!target) {
        losses.add(convertTexts().toSql.unknownTarget(`${table.name}.${col.name}`));
        continue;
      }
      const pkName = target.pkColumns[0];
      if (pkName === undefined) continue;
      table.fks.push({
        name: constraintName(`fk_${table.name}_${target.name}`),
        columns: [col.name],
        refTable: target,
        refColumns: [pkName],
        deferred: false,
      });
      markUsed(table, col);
    }
  }

  const allTables = [...entityTables, ...joinTables];
  const flatNames = sqlNames(allTables.filter(({ parts }) => parts.length === 1).map(({ name }) => name));
  const ordered = inOrderOfKeys(allTables, (table, target) => {
    if (dialect !== 'sqlite') for (const fk of table.fks) if (fk.refTable === target) fk.deferred = true;
  });

  const maxParts = NAME_PARTS[dialect];
  const isLong = (table: TableDef): boolean => dialect !== 'sqlite' && table.parts.length > maxParts;
  const fullNames = sqlNames(allTables.filter((table) => !isLong(table)).map(({ parts }) => parts.join('.')));
  const schemas = new Map<string, string>();
  for (const table of allTables) {
    if (isLong(table)) {
      const written = table.parts.join('.');
      const schema = table.parts.slice(-maxParts, -1);
      const short = fullNames.take([...schema, table.name].join('.'));
      losses.add(convertTexts().toSql.longName(written, short, SQL_DIALECT_LABELS[dialect]));
      table.parts = [...schema, short.slice(schema.join('.').length + 1)];
    }
    if (table.parts.length < 2) continue;
    const schema = table.parts.slice(0, -1);
    const isOwn = schema.join('.').toLowerCase() === OWN_SCHEMA[dialect];
    if (dialect === 'sqlite') {
      // A schema of SQLite is another file, and a key cannot go from one to the other.
      const flat = flatNames.take(isOwn ? table.name : table.parts.join('_'));
      if (!isOwn || flat !== table.name) losses.add(convertTexts().toSql.flatSchema(table.parts.join('.'), flat));
      table.parts = [flat];
    } else if (!isOwn) schemas.set(schema.join('.'), schema.map(quote).join('.'));
  }
  if (dialect !== 'postgres' && schemas.size > 0) losses.add(convertTexts().toSql.missingSchemas([...schemas.keys()].join(', ')));

  const createSql = (table: TableDef): string => {
    const defs: string[] = [];
    const inKeys = new Set([...table.pkColumns, ...[...table.uniques, ...table.fks].flatMap(({ columns }) => columns)]);
    for (const col of table.columns) {
      const mapped = mapColumnType(col, table, dialect, losses);
      const type = inKeys.has(col.name) ? keyType(mapped, col, table, dialect, losses) : mapped;
      const notNull = col.nullable !== true || table.pkColumns.includes(col.name);
      defs.push(`  ${quote(col.name)} ${type}${notNull ? ' NOT NULL' : ''}`);
    }
    if (table.pkColumns.length > 0 && table.pkName !== undefined) {
      defs.push(`  CONSTRAINT ${quote(table.pkName)} PRIMARY KEY (${table.pkColumns.map(quote).join(', ')})`);
    }
    for (const unique of table.uniques) defs.push(`  CONSTRAINT ${quote(unique.name)} UNIQUE (${unique.columns.map(quote).join(', ')})`);
    for (const fk of table.fks) {
      if (fk.deferred) continue;
      defs.push(
        `  CONSTRAINT ${quote(fk.name)} FOREIGN KEY (${fk.columns.map(quote).join(', ')}) REFERENCES ${tableRef(fk.refTable)} (${fk.refColumns.map(quote).join(', ')})`,
      );
    }
    return `CREATE TABLE ${tableRef(table)} (\n${defs.join(',\n')}\n);`;
  };

  const title = spec.title?.replace(/\s+/g, ' ').trim();
  const blocks: string[] = [`-- ${convertTexts().toSql.header} · ${SQL_DIALECT_LABELS[dialect]}${title ? ` · ${title}` : ''}`];
  if (dialect === 'sqlite') blocks.push('PRAGMA foreign_keys = ON;');
  if (dialect === 'postgres') for (const schema of schemas.values()) blocks.push(`CREATE SCHEMA IF NOT EXISTS ${schema};`);
  for (const table of ordered) blocks.push(createSql(table));
  for (const table of ordered) {
    for (const fk of table.fks) {
      if (!fk.deferred) continue;
      blocks.push(
        `ALTER TABLE ${tableRef(table)} ADD CONSTRAINT ${quote(fk.name)} FOREIGN KEY (${fk.columns.map(quote).join(', ')}) REFERENCES ${tableRef(fk.refTable)} (${fk.refColumns.map(quote).join(', ')});`,
      );
    }
  }
  return { text: `${blocks.join('\n\n')}\n`, losses: losses.list() };
}
