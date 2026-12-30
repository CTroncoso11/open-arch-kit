import * as Effect from 'effect/Effect';
import { SQL_DIALECT_LABELS, type SqlDialect } from './convert/to-sql/dialects.js';
import { catalogToModel, type Catalog } from './discover/db/catalog.js';
import { loadCatalog, type CatalogFilter, type QueryFn, type QueryRow } from './discover/db/queries.js';
import { erDiagram, type ErDiagram } from './discover/er.js';
import { attempt, backoff, closeQuietly, isTransient, messageOf, outsideFailure, type OutsideFailure } from './effects.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export interface DbSource {
  url?: string;
  urlEnv?: string;
  sqlitePath?: string;
  dialect?: SqlDialect;
  schemas?: string[];
  tables?: string[];
  /** Also read and draw indexes, views, routines, checks, triggers and column details. */
  full?: boolean;
}

export interface IntrospectOptions {
  /** Replaces the real connection with a query function (useful in tests). */
  query?: QueryFn;
  /** Replaces the dynamic import of driver modules. */
  loadModule?: (specifier: string) => Promise<unknown>;
  timeoutMs?: number;
  name?: string;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const SQLITE_DRIVER = 'node:sqlite';

type DriverDialect = Exclude<SqlDialect, 'sqlite'>;

const DRIVER_SPECIFIER: Readonly<Record<DriverDialect, string>> = {
  postgres: 'pg',
  mysql: 'mysql2/promise',
  mariadb: 'mysql2/promise',
  sqlserver: 'mssql',
};

/** Written out, and not computed, so that the bundle of the npm package can hold them. */
const DRIVERS: Readonly<Record<string, () => Promise<unknown>>> = {
  pg: () => import('pg'),
  'mysql2/promise': () => import('mysql2/promise'),
  mssql: () => import('mssql'),
};

const DRIVER_PACKAGE: Readonly<Record<DriverDialect, string>> = {
  postgres: 'pg',
  mysql: 'mysql2',
  mariadb: 'mysql2',
  sqlserver: 'mssql',
};

interface ResolvedSource {
  dialect: SqlDialect;
  url?: string;
  sqlitePath?: string;
}

interface ConnectionParts {
  host: string;
  port?: number;
  database: string;
  user: string;
  password: string;
  search: URLSearchParams;
}

/** Drivers report a connection lost between queries as an `error` event, which ends the process when nobody listens. */
interface MayBreak {
  on?(event: 'error', listener: () => void): unknown;
}

interface PgClient extends MayBreak {
  connect(): Promise<void>;
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
}

interface PgClientConstructor {
  new (config: Record<string, unknown>): PgClient;
}

interface MysqlConnection extends MayBreak {
  query(sql: string): Promise<unknown>;
  end(): Promise<void>;
}

type MysqlCreateConnection = (config: Record<string, unknown>) => Promise<MysqlConnection>;

interface MssqlRequest {
  query(sql: string): Promise<unknown>;
}

interface MssqlPool extends MayBreak {
  connect(): Promise<unknown>;
  request(): MssqlRequest;
  close(): Promise<void>;
}

interface MssqlPoolConstructor {
  new (config: Record<string, unknown>): MssqlPool;
}

interface SqliteStatement {
  all(): unknown;
}

interface SqliteDatabase {
  prepare(sql: string): SqliteStatement;
  close(): void;
}

interface SqliteDatabaseConstructor {
  new (path: string, options?: { readOnly?: boolean }): SqliteDatabase;
}

type ModuleLoader = (specifier: string) => Promise<unknown>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function recordsFrom(value: unknown): QueryRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is QueryRow => isRecord(row));
}

function extractRows(result: unknown, key: 'rows' | 'recordset'): QueryRow[] {
  if (Array.isArray(result)) return recordsFrom(result);
  if (isRecord(result)) return recordsFrom(result[key]);
  return [];
}

function extractMysqlRows(result: unknown): QueryRow[] {
  if (!Array.isArray(result)) return [];
  const first: unknown = result[0];
  if (Array.isArray(first)) return recordsFrom(first);
  return recordsFrom(result);
}

function moduleMember(module: unknown, name: string): unknown {
  if (!isRecord(module)) return undefined;
  if (Object.hasOwn(module, name)) return module[name];
  const fallback = module.default;
  if (isRecord(fallback) && Object.hasOwn(fallback, name)) return fallback[name];
  return undefined;
}

function functionMember<T>(module: unknown, name: string): T | undefined {
  const member = moduleMember(module, name);
  return typeof member === 'function' ? (member as unknown as T) : undefined;
}

function missingDriverError(dialect: SqlDialect): Error {
  if (dialect === 'sqlite') {
    return new Error(serverTexts().database.noSqliteDriver);
  }
  const pkg = DRIVER_PACKAGE[dialect];
  return new Error(serverTexts().database.noDriver(SQL_DIALECT_LABELS[dialect], pkg));
}

async function defaultLoadModule(specifier: string): Promise<unknown> {
  const loaded: unknown = await (DRIVERS[specifier]?.() ?? import(/* @vite-ignore */ specifier));
  return loaded;
}

async function loadDriver(dialect: SqlDialect, loader: ModuleLoader): Promise<unknown> {
  if (dialect === 'sqlite') {
    try {
      return await loader(SQLITE_DRIVER);
    } catch {
      throw missingDriverError('sqlite');
    }
  }
  try {
    return await loader(DRIVER_SPECIFIER[dialect]);
  } catch {
    throw missingDriverError(dialect);
  }
}

export function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

const SECRET_KEY = /(?:password|passwd|pwd)/i;
const SECRET_PARAM = /([?&;]([^=&#;\s]*)=)([^&#;\s]*)/g;

function maskQuerySecrets(url: string): string {
  const start = url.indexOf('?');
  if (start < 0) return url;
  const query = url.slice(start).replace(SECRET_PARAM, (whole, head: string, key: string, value: string) =>
    SECRET_KEY.test(key) ? `${head}***` : whole,
  );
  return `${url.slice(0, start)}${query}`;
}

export function maskUrl(url: string): string {
  const masked = maskQuerySecrets(url);
  const match = /^([A-Za-z][A-Za-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/.exec(masked);
  if (!match) return masked;
  const [, prefix = '', authority = '', rest = ''] = match;
  const at = authority.lastIndexOf('@');
  if (at < 0) return masked;
  const userinfo = authority.slice(0, at);
  const colon = userinfo.indexOf(':');
  if (colon < 0) return masked;
  const user = userinfo.slice(0, colon);
  return `${prefix}${user}:***@${authority.slice(at + 1)}${rest}`;
}

function secretsFrom(input: string): string[] {
  const found = new Set<string>();
  const add = (value: string | undefined): void => {
    if (!value) return;
    found.add(value);
    const encoded = encodeURIComponent(value);
    if (encoded !== value) found.add(encoded);
  };
  const addQuerySecrets = (text: string): void => {
    for (const match of text.matchAll(SECRET_PARAM)) {
      const key = match[2] ?? '';
      const value = match[3];
      if (SECRET_KEY.test(key) && value !== undefined) {
        add(value);
        add(safeDecode(value));
      }
    }
  };
  try {
    const parsed = new URL(input);
    add(parsed.password);
    add(safeDecode(parsed.password));
    for (const [key, value] of parsed.searchParams) {
      if (SECRET_KEY.test(key)) {
        add(value);
        add(safeDecode(value));
      }
    }
  } catch {
    const match = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^:/@\s]*:([^@/\s]*)@/.exec(input);
    const raw = match?.[1];
    if (raw) {
      add(raw);
      add(safeDecode(raw));
    }
    addQuerySecrets(input);
  }
  return [...found].sort((a, b) => b.length - a.length);
}

function sanitize(text: string, secrets: readonly string[], url?: string): string {
  let result = text;
  if (url) result = result.split(url).join(maskUrl(url));
  for (const secret of secrets) result = result.split(secret).join('***');
  return result.replace(/([A-Za-z][A-Za-z0-9+.-]*:\/\/[^/\s:@]*:)([^@\s/]+)(@)/g, '$1***$3');
}

/** The parts of a catalog where people write what they like. Names stay, or tables would lose their links. */
const FREE_TEXT = new Set(['default', 'expression', 'where', 'comment']);

function cleanFreeText(value: object, clean: (text: string) => string): void {
  for (const [key, inner] of Object.entries(value)) {
    if (typeof inner === 'string') {
      if (FREE_TEXT.has(key)) Reflect.set(value, key, clean(inner));
    } else if (typeof inner === 'object' && inner !== null) cleanFreeText(inner, clean);
  }
}

function timeoutError(timeoutMs: number): Error {
  const seconds = timeoutMs % 1000 === 0 ? String(timeoutMs / 1000) : (timeoutMs / 1000).toFixed(1);
  return new Error(serverTexts().database.timeout(seconds));
}

function sqlitePathFrom(input: string): string {
  const trimmed = input.trim();
  if (/^sqlite:/i.test(trimmed)) {
    let rest = trimmed.replace(/^sqlite:(\/\/)?/i, '');
    if (/^\/[A-Za-z]:\//.test(rest)) rest = rest.slice(1);
    return safeDecode(rest);
  }
  if (/^file:/i.test(trimmed)) {
    let rest = trimmed.replace(/^file:(\/\/)?/i, '');
    if (/^\/[A-Za-z]:\//.test(rest)) rest = rest.slice(1);
    return safeDecode(rest);
  }
  return trimmed;
}

function inferDialect(value: string): { dialect?: SqlDialect; scheme?: string } {
  if (value === '') return {};
  if (/^[A-Za-z]:[\\/]/.test(value)) return { dialect: 'sqlite' };
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(value);
  if (!match) return { dialect: 'sqlite' };
  const scheme = (match[1] ?? '').toLowerCase();
  switch (scheme) {
    case 'postgres':
    case 'postgresql':
      return { dialect: 'postgres', scheme };
    case 'mysql':
      return { dialect: 'mysql', scheme };
    case 'mariadb':
      return { dialect: 'mariadb', scheme };
    case 'mssql':
    case 'sqlserver':
      return { dialect: 'sqlserver', scheme };
    case 'sqlite':
    case 'file':
      return { dialect: 'sqlite', scheme };
    default:
      return { scheme };
  }
}

function resolveSource(src: DbSource): ResolvedSource {
  let rawUrl = src.url;
  if (rawUrl === undefined && src.urlEnv !== undefined) {
    rawUrl = process.env[src.urlEnv];
    if (rawUrl === undefined || rawUrl === '') throw new Error(serverTexts().database.noEnvVariable(src.urlEnv));
  }
  if (rawUrl === undefined && src.sqlitePath === undefined) {
    throw new Error(serverTexts().database.noSource);
  }
  const input = rawUrl ?? src.sqlitePath ?? '';
  let dialect = src.dialect;
  if (dialect === undefined) {
    const inferred = inferDialect(input);
    if (!inferred.dialect) {
      throw new Error(serverTexts().database.unknownEngine(inferred.scheme));
    }
    dialect = inferred.dialect;
  }
  if (dialect === 'sqlite') {
    const path = sqlitePathFrom(src.sqlitePath ?? rawUrl ?? '');
    if (path === '') throw new Error(serverTexts().database.noSqlitePath);
    return { dialect, sqlitePath: path };
  }
  if (rawUrl === undefined || rawUrl === '') {
    throw new Error(serverTexts().database.noUrl(SQL_DIALECT_LABELS[dialect]));
  }
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(rawUrl)?.[1]?.toLowerCase();
  if (scheme === undefined || scheme === 'sqlite' || /^[A-Za-z]:[\\/]/.test(rawUrl)) {
    throw new Error(serverTexts().database.invalidUrl(SQL_DIALECT_LABELS[dialect]));
  }
  return { dialect, url: rawUrl };
}

function parseConnection(url: string): ConnectionParts {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(serverTexts().database.unreadableUrl);
  }
  const port = parsed.port === '' ? undefined : Number(parsed.port);
  const databasePath = parsed.pathname.replace(/^\//, '');
  return {
    host: parsed.hostname.replace(/^\[|\]$/g, ''),
    ...(port !== undefined && Number.isFinite(port) && { port }),
    database: safeDecode(databasePath),
    user: safeDecode(parsed.username),
    password: safeDecode(parsed.password),
    search: parsed.searchParams,
  };
}

/** A connection of any driver, not open yet. */
interface Connection {
  open(): Promise<void>;
  /** Run once after opening, so the server itself refuses to write. */
  readOnly?: string;
  query: QueryFn;
  /** Also valid before `open` ends: what opens late is closed. */
  close(): Promise<void> | void;
}

const surviveBreak = (connection: MayBreak): void => void connection.on?.('error', () => undefined);

async function postgresConnection(url: string, loader: ModuleLoader, timeoutMs: number): Promise<Connection> {
  const Client = functionMember<PgClientConstructor>(await loadDriver('postgres', loader), 'Client');
  if (!Client) throw missingDriverError('postgres');
  const client = new Client({ connectionString: url, connectionTimeoutMillis: timeoutMs });
  surviveBreak(client);
  return {
    open: () => client.connect(),
    readOnly: 'SET default_transaction_read_only = on',
    query: async (sql) => extractRows(await client.query(sql), 'rows'),
    close: () => client.end(),
  };
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * How to protect the MySQL password, from the `ssl-mode` of the URL (the names of the MySQL client). MySQL 8 sends it
 * encrypted with a key it hands out; over a network without TLS someone could swap that key, so only a server on this
 * machine is trusted with it.
 */
function mysqlSecurity({ host, search }: ConnectionParts): Record<string, unknown> {
  const mode = (search.get('ssl-mode') ?? search.get('sslmode'))?.toLowerCase().replace('-', '_');
  if (mode === undefined || mode === 'disabled' || mode === 'disable') return LOOPBACK.has(host) ? { allowPublicKeyRetrieval: true } : {};
  return { ssl: { rejectUnauthorized: !['required', 'require', 'preferred', 'prefer'].includes(mode) } };
}

const needsTls = (error: unknown): boolean => isRecord(error) && error.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED';

async function mysqlConnection(dialect: 'mysql' | 'mariadb', url: string, loader: ModuleLoader, timeoutMs: number): Promise<Connection> {
  const createConnection = functionMember<MysqlCreateConnection>(await loadDriver(dialect, loader), 'createConnection');
  if (!createConnection) throw missingDriverError(dialect);
  const parts = parseConnection(url);
  let active: MysqlConnection | undefined;
  let closed = false;
  return {
    open: async () => {
      const opened = await createConnection({
        host: parts.host,
        user: parts.user,
        password: parts.password,
        connectTimeout: timeoutMs,
        ...(parts.port !== undefined && { port: parts.port }),
        ...(parts.database !== '' && { database: parts.database }),
        ...mysqlSecurity(parts),
      }).catch((e: unknown) => {
        throw needsTls(e) ? new Error(serverTexts().database.mysqlNeedsTls) : e;
      });
      surviveBreak(opened);
      if (closed) await opened.end();
      else active = opened;
    },
    readOnly: 'START TRANSACTION READ ONLY',
    query: async (sql) => extractMysqlRows(await active?.query(sql)),
    close: () => {
      closed = true;
      return active?.end();
    },
  };
}

async function sqlServerConnection(url: string, loader: ModuleLoader, timeoutMs: number): Promise<Connection> {
  const ConnectionPool = functionMember<MssqlPoolConstructor>(await loadDriver('sqlserver', loader), 'ConnectionPool');
  if (!ConnectionPool) throw missingDriverError('sqlserver');
  const parts = parseConnection(url);
  const encrypt = parts.search.get('encrypt') !== 'false';
  const trust = ['true', '1', 'yes'].includes((parts.search.get('trustServerCertificate') ?? '').toLowerCase());
  const pool = new ConnectionPool({
    server: parts.host,
    user: parts.user,
    password: parts.password,
    connectionTimeout: timeoutMs,
    requestTimeout: timeoutMs,
    options: { encrypt, trustServerCertificate: trust },
    ...(parts.port !== undefined && { port: parts.port }),
    ...(parts.database !== '' && { database: parts.database }),
  });
  surviveBreak(pool);
  return {
    open: async () => void (await pool.connect()),
    query: async (sql) => extractRows(await pool.request().query(sql), 'recordset'),
    close: () => pool.close(),
  };
}

const nextTurn = (): Promise<void> => new Promise((done) => setImmediate(done));

async function sqliteConnection(path: string, loader: ModuleLoader): Promise<Connection> {
  const DatabaseSync = functionMember<SqliteDatabaseConstructor>(await loadDriver('sqlite', loader), 'DatabaseSync');
  if (!DatabaseSync) throw missingDriverError('sqlite');
  const db = new DatabaseSync(path, { readOnly: true });
  return {
    open: async () => undefined,
    // The driver blocks: letting other work run between queries is what lets the time limit stop them.
    query: async (sql) => {
      await nextTurn();
      return recordsFrom(db.prepare(sql).all());
    },
    close: () => db.close(),
  };
}

function connectionTo(resolved: ResolvedSource, loader: ModuleLoader, timeoutMs: number): Promise<Connection> {
  const { dialect, url } = resolved;
  if (dialect === 'sqlite') {
    if (resolved.sqlitePath === undefined) throw new Error(serverTexts().database.noSqlitePath);
    return sqliteConnection(resolved.sqlitePath, loader);
  }
  if (url === undefined) throw new Error(serverTexts().database.noUrl(SQL_DIALECT_LABELS[dialect]));
  if (dialect === 'postgres') return postgresConnection(url, loader, timeoutMs);
  if (dialect === 'sqlserver') return sqlServerConnection(url, loader, timeoutMs);
  return mysqlConnection(dialect, url, loader, timeoutMs);
}

/** Reads the catalog; once the time is up it asks for nothing more. */
const readCatalog = (dialect: SqlDialect, query: QueryFn, filter: CatalogFilter, details: boolean): Effect.Effect<Catalog, OutsideFailure> =>
  attempt((signal) =>
    loadCatalog(
      dialect,
      async (sql) => {
        signal.throwIfAborted();
        return query(sql);
      },
      filter,
      { details, isFatal: (error) => signal.aborted || isTransient(error) },
    ),
  );

/** One try: connects, reads and always closes. It only reads, so it can run again from the start. */
const readOnce = (resolved: ResolvedSource, loader: ModuleLoader, timeoutMs: number, filter: CatalogFilter, details: boolean): Effect.Effect<Catalog, OutsideFailure> =>
  Effect.acquireUseRelease(
    attempt(() => connectionTo(resolved, loader, timeoutMs)),
    (connection) =>
      Effect.gen(function* () {
        yield* attempt(() => connection.open());
        const { readOnly } = connection;
        if (readOnly !== undefined) yield* attempt(() => connection.query(readOnly));
        return yield* readCatalog(resolved.dialect, connection.query, filter, details);
      }),
    (connection) => closeQuietly(() => connection.close()),
  );

export async function introspectDatabase(
  src: DbSource,
  options: IntrospectOptions = {},
): Promise<{ diagram: ErDiagram; dialect: SqlDialect; warnings: string[]; catalog: Catalog }> {
  const timeoutMs = options.timeoutMs !== undefined && options.timeoutMs > 0 ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
  let secrets: string[] = [];
  let rawUrl: string | undefined;
  try {
    const resolved = resolveSource(src);
    rawUrl = resolved.url;
    if (rawUrl !== undefined) secrets = secretsFrom(rawUrl);
    const filter: CatalogFilter = {
      ...(src.schemas !== undefined && { schemas: src.schemas }),
      ...(src.tables !== undefined && { tables: src.tables }),
    };
    const reading = options.query
      ? readCatalog(resolved.dialect, options.query, filter, src.full === true)
      : readOnce(resolved, options.loadModule ?? defaultLoadModule, timeoutMs, filter, src.full === true);
    const catalog = await Effect.runPromise(
      reading.pipe(
        Effect.retry(backoff()),
        Effect.timeoutOrElse({ duration: timeoutMs, orElse: () => Effect.fail(outsideFailure(timeoutError(timeoutMs))) }),
      ),
    );
    const hide = (text: string): string => sanitize(text, secrets, rawUrl);
    if (src.full) cleanFreeText(catalog, hide);
    const warnings = [...(catalog.warnings ?? [])];
    const model = catalogToModel(catalog, warnings);
    const diagram = erDiagram(model, options.name !== undefined ? { name: options.name } : {});
    const clean = warnings.map(hide);
    return { diagram, dialect: resolved.dialect, catalog: { ...catalog, warnings: clean }, warnings: clean };
  } catch (error) {
    throw new Error(sanitize(messageOf(error), secrets, rawUrl));
  }
}
