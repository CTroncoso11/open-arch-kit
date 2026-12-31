import * as Effect from 'effect/Effect';
import { SQL_DIALECT_LABELS, type SqlDialect } from './convert/to-sql/dialects.js';
import { inferDialect, maskUrl, parseConnection, secretsFrom, sqlitePathFrom, type ConnectionParts } from './discover/db/connection-url.js';
import { catalogToModel, type Catalog } from './discover/db/catalog.js';
import { loadCatalog, type CatalogFilter, type QueryFn, type QueryRow } from './discover/db/queries.js';
import { erDiagram, type ErDiagram } from './discover/er.js';
import { attempt, backoff, closeQuietly, hasUntrustedCertificate, isTransient, messageOf, outsideFailure, type OutsideFailure } from './effects.js';
import { convertTexts } from './i18n/convert.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export { maskUrl };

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

interface IntrospectOptions {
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
  new (path: string, options?: { readOnly?: boolean; timeout?: number }): SqliteDatabase;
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

/** Whether the package itself is not there: one that is there and fails to load has another problem. */
function isMissing(error: unknown, name: string): boolean {
  if (isRecord(error) && error.code === 'ERR_UNKNOWN_BUILTIN_MODULE') return true;
  const wanted = /^Cannot find (?:module|package) '([^']+)'/.exec(messageOf(error))?.[1];
  return wanted === name;
}

async function loadDriver(dialect: SqlDialect, loader: ModuleLoader): Promise<unknown> {
  const specifier = dialect === 'sqlite' ? SQLITE_DRIVER : DRIVER_SPECIFIER[dialect];
  const name = dialect === 'sqlite' ? SQLITE_DRIVER : DRIVER_PACKAGE[dialect];
  try {
    return await loader(specifier);
  } catch (cause) {
    if (isMissing(cause, name) || isMissing(cause, specifier)) throw missingDriverError(dialect);
    throw new Error(convertTexts().database.brokenDriver(name, messageOf(cause)), { cause });
  }
}

const escapedPattern = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

/** `anyCase` is for errors, where a driver may write in lower case what it took for a server name. */
function sanitize(text: string, secrets: readonly string[], url?: string, anyCase = false): string {
  let result = text;
  if (url) result = result.split(url).join(maskUrl(url));
  for (const secret of secrets) result = result.replace(new RegExp(escapedPattern(secret), anyCase ? 'gi' : 'g'), '***');
  // From the `://` and not from the scheme, or a long word would be read again from each of its letters.
  return result.replace(/(:\/\/[^/\s:@]*:)[^@\s/]+@/g, '$1***@');
}

/** From here on, no text holds a secret by chance: one of letters alone can be a whole word, and has to be longer. */
const TELLING_LENGTH = 8;
const TELLING_LETTERS = 12;
const isTelling = (secret: string): boolean => secret.length >= (/^\p{L}+$/u.test(secret) ? TELLING_LETTERS : TELLING_LENGTH);

/** The secrets out of a text of the database, where a password such as `app` is also a piece of other words: those stay. */
function cleanText(text: string, secrets: readonly string[], url?: string): string {
  let result = sanitize(text, secrets.filter(isTelling), url);
  for (const secret of secrets) {
    if (!isTelling(secret)) result = result.replace(new RegExp(`(?<![\\p{L}\\p{N}_-])${escapedPattern(secret)}(?![\\p{L}\\p{N}_-])`, 'gu'), '***');
  }
  return result;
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

function resolveSource(src: DbSource): ResolvedSource {
  let rawUrl = src.url;
  if (rawUrl === undefined && src.urlEnv !== undefined) {
    rawUrl = process.env[src.urlEnv];
    if (rawUrl === undefined || rawUrl === '') throw new Error(serverTexts().database.noEnvVariable(maskUrl(src.urlEnv)));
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

function connectionParts(url: string, sqlServer = false): ConnectionParts {
  const parts = parseConnection(url, sqlServer);
  if (!parts) throw new Error(convertTexts().database.unsafeUrl);
  return parts;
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
  connectionParts(url);
  const client = new Client({ connectionString: url, connectionTimeoutMillis: timeoutMs });
  surviveBreak(client);
  return {
    open: () => client.connect(),
    query: async (sql) => {
      try {
        // One message, so a pooler that shares sessions sees a whole transaction, and nothing stays set for the next client.
        const results = await client.query(`BEGIN TRANSACTION READ ONLY;${sql}\n;ROLLBACK`);
        return extractRows(Array.isArray(results) ? results[1] : results, 'rows');
      } catch (error) {
        // A query that fails leaves the transaction open and useless.
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }
    },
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
  const parts = connectionParts(url);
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

/** A table that is being changed holds its rows of the catalog: this ends the wait well before the time limit does. */
const LOCK_WAIT_MS = 5000;
const LOCK_TIMEOUT_ERROR = 1222;

async function sqlServerConnection(url: string, loader: ModuleLoader, timeoutMs: number): Promise<Connection> {
  const ConnectionPool = functionMember<MssqlPoolConstructor>(await loadDriver('sqlserver', loader), 'ConnectionPool');
  if (!ConnectionPool) throw missingDriverError('sqlserver');
  const parts = connectionParts(url, true);
  const encrypt = parts.search.get('encrypt') !== 'false';
  const trust = ['true', '1', 'yes'].includes((parts.search.get('trustServerCertificate') ?? '').toLowerCase());
  const pool = new ConnectionPool({
    server: parts.host,
    user: parts.user,
    password: parts.password,
    connectionTimeout: timeoutMs,
    requestTimeout: timeoutMs,
    options: { encrypt, trustServerCertificate: trust, ...(parts.instance !== undefined && { instanceName: parts.instance }) },
    ...(parts.port !== undefined && { port: parts.port }),
    ...(parts.database !== '' && { database: parts.database }),
  });
  surviveBreak(pool);
  const lockWait = Math.max(1, Math.min(LOCK_WAIT_MS, Math.floor(timeoutMs / 3)));
  return {
    open: async () => void (await pool.connect()),
    query: async (sql) => {
      try {
        // In the batch of the query: the pool may give another session to the next one.
        return extractRows(await pool.request().query(`SET LOCK_TIMEOUT ${lockWait};\n${sql}`), 'recordset');
      } catch (error) {
        throw isRecord(error) && error.number === LOCK_TIMEOUT_ERROR ? new Error(convertTexts().database.locked, { cause: error }) : error;
      }
    },
    close: () => pool.close(),
  };
}

const nextTurn = (): Promise<void> => new Promise((done) => setImmediate(done));

/** How long SQLite waits for another program to finish writing. The driver blocks meanwhile, so it is short. */
const SQLITE_WAIT_MS = 2000;
/** Failures of the whole file, by the number SQLite gives them, and not of one query. */
const SQLITE_FILE_ERRORS = new Set([5, 6, 8, 10, 11, 14, 26]);
const SQLITE_READONLY = 8;

/** The error with the name of the file, which SQLite leaves out, and what to do when there is something to do. */
function sqliteError(error: unknown, path: string): unknown {
  // The low byte is the kind of error; the rest, its details.
  const kind = isRecord(error) && typeof error.errcode === 'number' ? error.errcode & 0xff : undefined;
  if (kind === undefined || !SQLITE_FILE_ERRORS.has(kind)) return error;
  const hint = kind === SQLITE_READONLY ? ` ${convertTexts().database.walFolder}` : '';
  return new Error(`${path}: ${messageOf(error)}.${hint}`, { cause: error });
}

async function sqliteConnection(path: string, loader: ModuleLoader, timeoutMs: number): Promise<Connection> {
  const DatabaseSync = functionMember<SqliteDatabaseConstructor>(await loadDriver('sqlite', loader), 'DatabaseSync');
  if (!DatabaseSync) throw missingDriverError('sqlite');
  const named = <T>(work: () => T): T => {
    try {
      return work();
    } catch (error) {
      throw sqliteError(error, path);
    }
  };
  const db = named(() => new DatabaseSync(path, { readOnly: true, timeout: Math.min(SQLITE_WAIT_MS, timeoutMs) }));
  return {
    open: async () => undefined,
    // The driver blocks: letting other work run between queries is what lets the time limit stop them.
    query: async (sql) => {
      await nextTurn();
      return named(() => recordsFrom(db.prepare(sql).all()));
    },
    close: () => db.close(),
  };
}

function connectionTo(resolved: ResolvedSource, loader: ModuleLoader, timeoutMs: number): Promise<Connection> {
  const { dialect, url } = resolved;
  if (dialect === 'sqlite') {
    if (resolved.sqlitePath === undefined) throw new Error(serverTexts().database.noSqlitePath);
    return sqliteConnection(resolved.sqlitePath, loader, timeoutMs);
  }
  if (url === undefined) throw new Error(serverTexts().database.noUrl(SQL_DIALECT_LABELS[dialect]));
  if (dialect === 'postgres') return postgresConnection(url, loader, timeoutMs);
  if (dialect === 'sqlserver') return sqlServerConnection(url, loader, timeoutMs);
  return mysqlConnection(dialect, url, loader, timeoutMs);
}

/** What to add to the URL to accept any certificate, as each driver reads it. */
const TRUST_OPTION: Readonly<Record<DriverDialect, string>> = {
  postgres: 'sslmode=no-verify',
  mysql: 'ssl-mode=required',
  mariadb: 'ssl-mode=required',
  sqlserver: 'trustServerCertificate=true',
};

/** The error of a connection that did not open, with what to do when the certificate is the reason. */
const openingError = (error: unknown, dialect: SqlDialect): unknown =>
  dialect !== 'sqlite' && hasUntrustedCertificate(error)
    ? new Error(convertTexts().database.untrustedCertificate(messageOf(error), TRUST_OPTION[dialect]), { cause: error })
    : error;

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
        yield* attempt(() =>
          connection.open().catch((error: unknown) => {
            throw openingError(error, resolved.dialect);
          }),
        );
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
  // Before anything reads it: any error may repeat a part of it, also when it is not a URL.
  const rawUrl = src.url ?? (src.urlEnv === undefined ? src.sqlitePath : (process.env[src.urlEnv] || src.urlEnv));
  const secrets = rawUrl === undefined ? [] : secretsFrom(rawUrl);
  try {
    const resolved = resolveSource(src);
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
    if (src.full) cleanFreeText(catalog, (text) => cleanText(text, secrets, rawUrl));
    const warnings = [...(catalog.warnings ?? [])];
    const model = catalogToModel(catalog, warnings);
    const diagram = erDiagram(model, options.name !== undefined ? { name: options.name } : {});
    const clean = warnings.map(hide);
    return { diagram, dialect: resolved.dialect, catalog: { ...catalog, warnings: clean }, warnings: clean };
  } catch (error) {
    throw new Error(sanitize(messageOf(error), secrets, rawUrl, true));
  }
}
