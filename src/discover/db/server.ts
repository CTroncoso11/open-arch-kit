import type { SqlDialect } from '../../convert/to-sql/dialects.js';
import type { Catalog, CatalogForeignKey, CatalogTable, CatalogUnique } from './catalog.js';
import type { CatalogFilter, QueryFn, ServerReader } from './reader.js';
import { findField, flagValue, numberAt, tableKey, tableNameOfRow, tableOfRow, textAt, type QueryRow } from './rows.js';

function nullableOf(row: QueryRow): boolean {
  return flagValue(findField(row, ['is_nullable', 'nullable']));
}

interface UniqueGroup {
  table: CatalogTable;
  name?: string;
  entries: { position: number; order: number; column: string }[];
}

interface ForeignKeyGroup {
  table: CatalogTable;
  name?: string;
  entries: {
    position: number;
    order: number;
    column: string;
    refSchema: string;
    refTable: string;
    refColumn: string;
  }[];
}

export async function loadServerCatalog(
  dialect: Exclude<SqlDialect, 'sqlite'>,
  reader: ServerReader,
  query: QueryFn,
  filter: CatalogFilter,
): Promise<Catalog> {
  const sql = reader.queries;
  let defaultSchema = reader.defaultSchema;
  if (sql.currentDatabase) {
    const currentRows = await query(sql.currentDatabase);
    const currentRow = currentRows[0];
    const current = currentRow ? textAt(currentRow, ['db', 'database', 'current_database']) : undefined;
    defaultSchema = current ?? '';
  }

  const columnRows = await query(sql.columns);
  const pkRows = await query(sql.primaryKeys);
  const uniqueRows = await query(sql.uniques);
  const fkRows = await query(sql.foreignKeys);

  const tables = new Map<string, CatalogTable>();
  for (const row of columnRows) {
    const found = tableNameOfRow(row);
    if (!found || reader.isSystemSchema(found.schema)) continue;
    const key = tableKey(found.schema, found.table);
    let table = tables.get(key);
    if (!table) {
      table = { schema: found.schema, name: found.table, columns: [], uniques: [], foreignKeys: [] };
      tables.set(key, table);
    }
    const column = textAt(row, ['column_name']);
    // A table with no column at all still gives one row.
    if (column) table.columns.push({ name: column, type: reader.typeOf(row), nullable: nullableOf(row) });
  }

  const pkCounts = new Map<string, number>();
  for (const row of pkRows) {
    const found = tableOfRow(row);
    if (!found) continue;
    const table = tables.get(tableKey(found.schema, found.table));
    if (!table) continue;
    const column = table.columns.find((entry) => entry.name === found.column);
    if (!column) continue;
    const key = tableKey(found.schema, found.table);
    const next = (pkCounts.get(key) ?? 0) + 1;
    pkCounts.set(key, next);
    const position = numberAt(row, ['position', 'ordinal_position', 'pk', 'pk_position']);
    column.pk = position !== undefined && position > 0 ? position : next;
  }

  const uniqueGroups = new Map<string, UniqueGroup>();
  let uniqueOrder = 0;
  for (const row of uniqueRows) {
    const found = tableOfRow(row);
    if (!found) continue;
    const table = tables.get(tableKey(found.schema, found.table));
    if (!table) continue;
    const constraint = textAt(row, ['constraint_name', 'index_name']);
    const groupKey = `${tableKey(found.schema, found.table)}\u0000${constraint ?? found.column}`;
    let group = uniqueGroups.get(groupKey);
    if (!group) {
      group = { table, ...(constraint !== undefined && { name: constraint }), entries: [] };
      uniqueGroups.set(groupKey, group);
    }
    const position = numberAt(row, ['position', 'ordinal_position', 'key_ordinal']);
    uniqueOrder++;
    group.entries.push({ position: position ?? uniqueOrder, order: uniqueOrder, column: found.column });
  }
  for (const group of uniqueGroups.values()) {
    const columns = [...group.entries]
      .sort((a, b) => a.position - b.position || a.order - b.order)
      .map((entry) => entry.column);
    if (columns.length === 0) continue;
    const unique: CatalogUnique = { ...(group.name !== undefined && { name: group.name }), columns };
    group.table.uniques.push(unique);
  }

  const fkGroups = new Map<string, ForeignKeyGroup>();
  let fkOrder = 0;
  for (const row of fkRows) {
    const found = tableOfRow(row);
    if (!found) continue;
    const table = tables.get(tableKey(found.schema, found.table));
    if (!table) continue;
    const refTable = textAt(row, ['ref_table', 'referenced_table_name']);
    const refColumn = textAt(row, ['ref_column', 'referenced_column_name']);
    if (!refTable || !refColumn) continue;
    const refSchema = textAt(row, ['ref_schema', 'referenced_table_schema']) ?? found.schema;
    const constraint = textAt(row, ['constraint_name', 'fk_name']);
    const groupKey = `${tableKey(found.schema, found.table)}\u0000${constraint ?? `${refSchema}.${refTable}`}`;
    let group = fkGroups.get(groupKey);
    if (!group) {
      group = { table, ...(constraint !== undefined && { name: constraint }), entries: [] };
      fkGroups.set(groupKey, group);
    }
    const position = numberAt(row, ['position', 'ordinal_position', 'constraint_column_id', 'key_ordinal']);
    fkOrder++;
    group.entries.push({
      position: position ?? fkOrder,
      order: fkOrder,
      column: found.column,
      refSchema,
      refTable,
      refColumn,
    });
  }
  for (const group of fkGroups.values()) {
    const sorted = [...group.entries].sort((a, b) => a.position - b.position || a.order - b.order);
    const first = sorted[0];
    if (!first) continue;
    const foreignKey: CatalogForeignKey = {
      ...(group.name !== undefined && { name: group.name }),
      columns: sorted.map((entry) => entry.column),
      refSchema: first.refSchema,
      refTable: first.refTable,
      refColumns: sorted.map((entry) => entry.refColumn),
    };
    group.table.foreignKeys.push(foreignKey);
  }

  const requestedSchemas = filter.schemas && filter.schemas.length > 0 ? filter.schemas : undefined;
  const effectiveSchemas = requestedSchemas ?? (defaultSchema !== '' ? [defaultSchema] : []);
  const requestedTables = filter.tables && filter.tables.length > 0 ? filter.tables : undefined;
  const selected = [...tables.values()].filter((table) => {
    if (!effectiveSchemas.some((schema) => reader.sameName(schema, table.schema))) return false;
    if (requestedTables && !requestedTables.some((name) => reader.sameName(name, table.name))) return false;
    return true;
  });
  selected.sort((a, b) => a.schema.localeCompare(b.schema) || a.name.localeCompare(b.name));

  return { dialect, defaultSchema, tables: selected, warnings: [] };
}
