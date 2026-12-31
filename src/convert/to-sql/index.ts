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
import type { ColumnKey, ErColumn, ErSpec } from 'oak-format/engine/types.js';
import { SQL_DIALECT_LABELS, type SqlDialect } from './dialects.js';
import { convertTexts } from '../../i18n/convert.js';
import { tablesOnly } from '../er-objects.js';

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
  },
};

class SqlLosses {
  private readonly counts = new Map<string, number>();

  add(message: string): void {
    this.counts.set(message, (this.counts.get(message) ?? 0) + 1);
  }

  list(): string[] {
    return [...this.counts].map(([message, count]) => (count > 1 ? convertTexts().common.repeated(message, count) : message));
  }
}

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

function uniqueName(base: string, used: Set<string>): string {
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${base}_${n}`;
  used.add(candidate.toLowerCase());
  return candidate;
}

/** The parts of a type: a word or a name in quotes, then the values between brackets. No part can hold a quote mark, a `;` or a comment. */
const WORD = '[\\p{L}\\p{N}_]+';
const NAME = `(?:${WORD}|"${WORD}(?: ${WORD})*"|\`${WORD}(?: ${WORD})*\`|\\[${WORD}(?: ${WORD})*\\])`;
const VALUE = `(?:'(?:[^'\\\\]|'')*'|-?\\d+|${WORD}(?: +${WORD})*)`;
const COLUMN_TYPE = new RegExp(`^${NAME}(?:(?: +|\\.)${NAME})*(?: *\\( *${VALUE}(?: *, *${VALUE})* *\\)(?: +${WORD})*)?(?: *\\[\\d*\\])*$`, 'u');

function mapColumnType(col: ColumnDef, table: TableDef, dialect: SqlDialect, losses: SqlLosses): string {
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
  const written = col.type.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  if (COLUMN_TYPE.test(written)) return written;
  const fallback = DEFAULTS[dialect];
  losses.add(convertTexts().toSql.invalidType(`${table.name}.${col.name}`, written.slice(0, 60), fallback));
  return fallback;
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

export function toSql(spec: ErSpec, dialect: SqlDialect): { text: string; losses: string[] } {
  const type = typeof spec === 'object' && spec !== null ? (spec as { type?: unknown }).type : undefined;
  if (type !== 'er') throw new UnsupportedConversionError(sqlOnlyErMessage());
  const losses = new SqlLosses();
  const quote = (raw: string): string => quoteIdentifier(raw, dialect);
  const tableRef = (table: TableDef): string => table.parts.map(quote).join('.');
  const constraintNames = new Set<string>();
  const constraintName = (base: string): string => {
    let candidate = dialect === 'postgres' ? base.slice(0, 63) : base;
    let n = 2;
    while (constraintNames.has(candidate.toLowerCase())) {
      const suffix = `_${n++}`;
      candidate = dialect === 'postgres' ? `${base.slice(0, 63 - suffix.length)}${suffix}` : `${base}${suffix}`;
    }
    constraintNames.add(candidate.toLowerCase());
    return candidate;
  };
  const usedTableNames = new Set<string>();

  const addUnique = (table: TableDef, columns: string[]): void => {
    const key = columns.map((name) => name.toLowerCase()).join('\u0000');
    if (table.uniques.some((unique) => unique.columns.map((name) => name.toLowerCase()).join('\u0000') === key)) return;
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
    let parts = cleanedParts;
    let qualified = cleanedId;
    if (usedTableNames.has(qualified.toLowerCase())) {
      const base = parts[parts.length - 1] ?? convertTexts().toSql.table;
      const prefix = parts.slice(0, -1);
      let n = 2;
      do {
        parts = [...prefix, `${base}_${n++}`];
        qualified = parts.join('.');
      } while (usedTableNames.has(qualified.toLowerCase()));
      losses.add(convertTexts().toSql.repeatedTable(cleanedId, qualified));
    }
    usedTableNames.add(qualified.toLowerCase());
    const name = parts[parts.length - 1] ?? convertTexts().toSql.table;
    const usedColumns = new Set<string>();
    const columns: ColumnDef[] = [];
    const columnNames = new Map<string, string>();
    for (const col of entity.columns) {
      const rawName = cleanIdentifier(col.name, convertTexts().toSql.column, (clean) => losses.add(convertTexts().toSql.invalidColumn(col.name, name, clean)));
      const colName = uniqueName(rawName, usedColumns);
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
    const name = uniqueName(baseName, usedTableNames);
    if (name !== baseName) losses.add(convertTexts().toSql.joinExists(baseName, name));
    const columns: ColumnDef[] = [];
    const usedColumnsInJoin = new Set<string>();
    const joinColumn = (side: TableDef, pkName: string): string => {
      const pk = columnOf(side, pkName);
      const base = `${side.name}_${pkName}`;
      const colName = uniqueName(base, usedColumnsInJoin);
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
      fks: [],
    };
    table.pkName = constraintName(`pk_${table.name}`);
    table.fks.push({ name: constraintName(`fk_${table.name}_${from.name}`), columns: fromColumns, refTable: from, refColumns: [...from.pkColumns], deferred: false });
    table.fks.push({ name: constraintName(`fk_${table.name}_${to.name}`), columns: toColumns, refTable: to, refColumns: [...to.pkColumns], deferred: false });
    joinTables.push(table);
  };

  const addBoundFk = (parent: TableDef, child: TableDef, oneToOne: boolean, pairs: readonly { parent: string; child: string }[]): void => {
    const chosen: ColumnDef[] = [];
    for (const pair of pairs) {
      const col = columnOf(child, pair.child);
      if (col === undefined) return;
      chosen.push(col);
    }
    for (const col of chosen) markUsed(child, col);
    const names = chosen.map((col) => col.name);
    child.fks.push({
      name: constraintName(`fk_${child.name}_${parent.name}`),
      columns: names,
      refTable: parent,
      refColumns: pairs.map((pair) => pair.parent),
      deferred: false,
    });
    if (oneToOne) addUnique(child, names);
  };

  const addRelationFk = (parent: TableDef, child: TableDef, rel: ErSpec['relations'][number], oneToOne: boolean): void => {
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
    addBoundFk(parent, child, role.unique, pairs);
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
    addRelationFk(parent, child, rel, role.unique);
  }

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

  function inferFkTarget(table: TableDef, col: ColumnDef): TableDef | undefined {
    const value = normalizeName(col.name);
    for (const target of entityTables) {
      if (target.pkColumns.length !== 1) continue;
      const pkName = target.pkColumns[0];
      if (pkName !== undefined && value === normalizeName(`${target.name}_${pkName}`)) return target;
    }
    for (const target of entityTables) {
      if (target.pkColumns.length !== 1) continue;
      const pkName = target.pkColumns[0];
      if (pkName !== undefined && value === normalizeName(pkName) && target !== table) return target;
    }
    for (const target of entityTables) {
      if (target.pkColumns.length !== 1 || target === table) continue;
      if (value === normalizeName(target.name)) return target;
    }
    return undefined;
  }

  const allTables = [...entityTables, ...joinTables];
  const ordered: TableDef[] = [];
  const state = new Map<TableDef, 'visiting' | 'done'>();
  const visit = (table: TableDef): void => {
    const current = state.get(table);
    if (current !== undefined) return;
    state.set(table, 'visiting');
    const refs = [...new Set(table.fks.map((fk) => fk.refTable))].sort((a, b) => a.index - b.index);
    for (const ref of refs) {
      if (ref === table) continue;
      if (state.get(ref) === 'visiting') {
        if (dialect !== 'sqlite') for (const fk of table.fks) if (fk.refTable === ref) fk.deferred = true;
      } else if (state.get(ref) === undefined) visit(ref);
    }
    state.set(table, 'done');
    ordered.push(table);
  };
  for (const table of allTables) visit(table);

  const createSql = (table: TableDef): string => {
    const defs: string[] = [];
    for (const col of table.columns) {
      const type = mapColumnType(col, table, dialect, losses);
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
