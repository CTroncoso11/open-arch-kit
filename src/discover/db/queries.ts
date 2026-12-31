import type { SqlDialect } from '../../convert/to-sql/dialects.js';
import type { Catalog, CatalogUse } from './catalog.js';
import { MYSQL_READER } from './mysql.js';
import { POSTGRES_READER } from './postgres.js';
import type { CatalogFilter, DetailContext, QueryFn, ServerReader } from './reader.js';
import { sameNameIgnoringCase, tableKey } from './rows.js';
import { loadServerCatalog } from './server.js';
import { loadSqliteCatalog, sqliteDetails } from './sqlite.js';
import { SQLSERVER_READER } from './sqlserver.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export type { CatalogFilter, QueryFn } from './reader.js';
export type { QueryRow } from './rows.js';

const READERS: Readonly<Record<Exclude<SqlDialect, 'sqlite'>, ServerReader>> = {
  postgres: POSTGRES_READER,
  mysql: MYSQL_READER,
  mariadb: MYSQL_READER,
  sqlserver: SQLSERVER_READER,
};

interface LoadOptions {
  /** Also read indexes, views, routines, checks, triggers and column details. */
  details?: boolean;
  /** Whether an error is about the connection, so reading on makes no sense. The others leave out one part. */
  isFatal?: (error: unknown) => boolean;
}

export async function loadCatalog(dialect: SqlDialect, query: QueryFn, filter: CatalogFilter = {}, options: LoadOptions = {}): Promise<Catalog> {
  const { catalog, schemas } =
    dialect === 'sqlite'
      ? { catalog: await loadSqliteCatalog(query, filter), schemas: filter.schemas ?? [] }
      : await loadServerCatalog(dialect, READERS[dialect], query, filter);
  if (!options.details) return catalog;

  const byKey = new Map(catalog.tables.map((table) => [tableKey(table.schema, table.name), table]));
  const sameName = dialect === 'sqlite' ? sameNameIgnoringCase : READERS[dialect].sameName;
  const wanted = schemas.length > 0 ? schemas : [catalog.defaultSchema];
  catalog.views = [];
  catalog.routines = [];
  const warnings = (catalog.warnings ??= []);
  const context: DetailContext = {
    dialect,
    catalog,
    table: (schema, name) => byKey.get(tableKey(schema, name)),
    schemas: wanted,
    wantsSchema: (schema) => wanted.some((name) => sameName(name, schema)),
    read: async (what, sql) => {
      try {
        return await query(sql);
      } catch (error) {
        if (options.isFatal?.(error)) throw error;
        const warning = serverTexts().database.partUnread(what, error instanceof Error ? error.message : String(error));
        if (!warnings.includes(warning)) warnings.push(warning);
        return [];
      }
    },
  };
  await (dialect === 'sqlite' ? sqliteDetails(context) : READERS[dialect].details(context));

  if (filter.tables && filter.tables.length > 0) {
    const touches = (uses: readonly CatalogUse[]): boolean => uses.some((use) => use.access !== 'call' && byKey.has(tableKey(use.schema, use.name)));
    catalog.views = catalog.views.filter((view) => filter.tables?.some((name) => sameName(name, view.name)) || touches(view.uses));
    catalog.routines = catalog.routines.filter((routine) => touches(routine.uses));
  }
  const order = (a: { schema: string; name: string }, b: { schema: string; name: string }): number => a.schema.localeCompare(b.schema) || a.name.localeCompare(b.name);
  catalog.views.sort(order);
  catalog.routines.sort(order);
  return catalog;
}
