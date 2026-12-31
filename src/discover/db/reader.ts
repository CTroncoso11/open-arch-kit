import type { DetailPart } from 'oak-format/engine/discover/db/detail-part.js';
import type { SqlDialect } from '../../convert/to-sql/dialects.js';
import type { Catalog, CatalogTable } from './catalog.js';
import type { QueryRow } from './rows.js';

export type QueryFn = (sql: string) => Promise<readonly QueryRow[]>;

export interface CatalogFilter {
  schemas?: readonly string[];
  tables?: readonly string[];
}

interface ServerQueries {
  columns: string;
  primaryKeys: string;
  uniques: string;
  foreignKeys: string;
}

/** What a reader gets to fill in the details of an already loaded catalog. */
export interface DetailContext {
  dialect: SqlDialect;
  /** Runs one catalog query. When the server refuses it, adds a warning that names `what` and returns no rows. */
  read(what: DetailPart, sql: string): Promise<readonly QueryRow[]>;
  /** Tables, columns, keys and foreign keys, already filtered. Readers add to it in place. */
  catalog: Catalog;
  table(schema: string, name: string): CatalogTable | undefined;
  /** The schemas asked for, spelled as the server does. */
  schemas: readonly string[];
  /** Whether views and routines of `schema` were asked for. */
  wantsSchema(schema: string): boolean;
}

/** How one database server names and types things. */
export interface ServerReader {
  /** Read when nothing was asked for and the schema of the session has no tables. */
  defaultSchema: string;
  /** Gives the schema of the session as `db`. */
  currentSchema: string;
  /** Every schema as `schema_name`, with `has_tables`, for a server that answers sooner about fewer schemas. */
  schemas?: string;
  /** The queries may bring more schemas than the ones asked for. */
  queries(schemas: readonly string[]): ServerQueries;
  typeOf(row: QueryRow): string;
  sameName(a: string, b: string): boolean;
  isSystemSchema(schema: string): boolean;
  /** Indexes, views, routines, checks, triggers and what else the columns say. */
  details(context: DetailContext): Promise<void>;
}
