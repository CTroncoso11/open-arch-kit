import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { Logger } from '@nestjs/common';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { DDL } from './ddl.js';
import { failureReason } from './failure.js';
import { makeIndexes, migrate, migrateLive, type Runner } from './migrate.js';
import { schema } from './schema.js';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  close(): Promise<void>;
}

interface DatabaseOptions {
  /** Postgres connection string; when absent, PGlite is used. */
  databaseUrl?: string;
  /**
   * PGlite keeps its files in `<dataDir>/db`. null makes a throwaway database: PGlite in memory or, when
   * OAK_TEST_DATABASE_URL is set, a fresh schema on that Postgres that is dropped on close (tests on a real Postgres).
   */
  dataDir: string | null;
}

/**
 * Postgres' default shared_buffers (128 MB) is most of an idle local server's memory, and PGlite keeps it in its
 * WebAssembly heap; a local database fits in far less. PGlite writes it to its postgresql.conf on every start.
 */
const PGLITE_CONF = 'shared_buffers = 16MB';

const isErrno = (err: unknown, code: string): boolean => err instanceof Error && 'code' in err && err.code === code;

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return isErrno(err, 'EPERM');
  }
}

/**
 * Takes `<dataDir>/db.lock` for this process: PGlite has no lock of its own, and two servers on one folder split
 * their data and then corrupt it. A lock left by a process that is gone is taken over. Returns the release.
 */
function lockDataDir(dataDir: string): () => void {
  const path = join(dataDir, 'db.lock');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return () => rmSync(path, { force: true });
    } catch (err) {
      if (!isErrno(err, 'EEXIST')) throw err;
      const pid = Number(readFileSync(path, 'utf8').trim());
      if (Number.isInteger(pid) && pid > 0 && running(pid)) throw new Error(`Ya hay un servidor usando la carpeta de datos ${dataDir} (PID ${pid}). Ciérralo o usa otra carpeta.`);
      rmSync(path, { force: true });
    }
  }
  throw new Error(`No se pudo tomar la carpeta de datos ${dataDir}.`);
}

const pgliteClient = (dataDir?: string): PGlite => new PGlite({ ...(dataDir === undefined ? {} : { dataDir }), postgresqlconf: PGLITE_CONF });

interface LocalDatabase extends Database {
  runner: Runner;
}

const runnerOf = (client: PGlite): Runner => ({ query: async (statement) => (await client.query<Record<string, unknown>>(statement)).rows });

function pglite(dataDir: string | null): LocalDatabase {
  if (dataDir === null) {
    const client = pgliteClient();
    return { db: drizzlePglite(client, { schema }), runner: runnerOf(client), close: () => client.close() };
  }
  mkdirSync(dataDir, { recursive: true });
  const unlock = lockDataDir(dataDir);
  try {
    const client = pgliteClient(join(dataDir, 'db'));
    return {
      db: drizzlePglite(client, { schema }),
      runner: runnerOf(client),
      close: async () => {
        try {
          await client.close();
        } finally {
          unlock();
        }
      },
    };
  } catch (err) {
    unlock();
    throw err;
  }
}

/**
 * Time limits of the database. Without them a database that stopped answering keeps every request, and the server that
 * wants to close, waiting for it. Whoever waits for a lock gives up before the ones who wait for its connection do.
 */
const CONNECT_MS = 5000;
const LOCK_MS = 4000;
/** Above the longest work of the hourly cleanup. */
const STATEMENT_MS = 30_000;
/** For a database that does not even answer that the time is over. */
const ANSWER_MS = STATEMENT_MS + 2000;
const LIMITS = `SET statement_timeout = ${STATEMENT_MS}; SET lock_timeout = ${LOCK_MS}; SET idle_in_transaction_session_timeout = ${STATEMENT_MS}`;

const logger = new Logger('db');

type Connected = Parameters<pg.Pool['connect']>[0];

/**
 * Drizzle asks for `begin` before the part that gives the connection back, so one that broke right then would never
 * come back to the pool; ten of them would leave the server without a database until it starts again. And one whose
 * query got no answer goes back as if it were fine. Here both are thrown away.
 */
function leased(client: pg.PoolClient): pg.PoolClient {
  const query = client.query.bind(client) as unknown as (...args: unknown[]) => unknown;
  const release = client.release.bind(client);
  let broken: Error | undefined;
  let isFirst = true;
  let isReleased = false;
  const giveBack = (err?: Error | boolean): void => {
    if (isReleased) return;
    isReleased = true;
    Reflect.deleteProperty(client, 'query');
    release(err ?? broken);
  };
  Object.assign(client, {
    query: (...args: unknown[]): unknown => {
      const opens = isFirst;
      isFirst = false;
      const answer = query(...args);
      if (answer instanceof Promise) {
        answer.catch((err: unknown) => {
          if (!(err instanceof pg.DatabaseError)) broken = err instanceof Error ? err : new Error(String(err));
          if (opens && broken) giveBack();
        });
      }
      return answer;
    },
    release: giveBack,
  });
  return client;
}

class SafePool extends pg.Pool {
  override connect(): Promise<pg.PoolClient>;
  override connect(callback: Connected): void;
  override connect(callback?: Connected): Promise<pg.PoolClient> | void {
    return callback ? super.connect(callback) : super.connect().then(leased);
  }
}

function safePool(url: string, max?: number): pg.Pool {
  const pool = new SafePool({
    connectionString: url,
    ...(max === undefined ? {} : { max }),
    keepAlive: true,
    connectionTimeoutMillis: CONNECT_MS,
    query_timeout: ANSWER_MS,
    // Not in the connection string: a pooler in front of Postgres refuses the settings it does not know there.
    onConnect: (client) => client.query(LIMITS) as unknown as void,
  });
  // Without a listener, a connection that Postgres closes stops the whole process, whether it was at rest or lent.
  const lost = (err: Error): void => logger.warn(`Se perdió una conexión con la base: ${failureReason(err)}`);
  pool.on('error', lost);
  pool.on('connect', (client) => client.on('error', lost));
  return pool;
}

/** A connection apart from the pool, without its limits, for the changes of the tables. */
async function withRunner<T>(url: string, work: (db: Runner) => Promise<T>, onOpen?: (client: pg.Client) => void): Promise<T> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: CONNECT_MS, keepAlive: true });
  client.on('error', () => undefined);
  await client.connect();
  onOpen?.(client);
  try {
    return await work({ query: async (statement) => (await client.query<Record<string, unknown>>(statement)).rows });
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** Brings the tables of `url` up to date. The indexes it may start without are made after; `stop` leaves the ones that are not done for the next start. */
async function prepare(url: string): Promise<{ stop: () => Promise<void> }> {
  const later = await withRunner(url, (db) => migrateLive(db, DDL));
  if (later.length === 0) return { stop: async () => undefined };
  let connection: pg.Client | undefined;
  let isStopped = false;
  const work = withRunner(url, async (db) => { if (!isStopped) await makeIndexes(db, later); }, (client) => (connection = client)).catch((err: unknown) => {
    if (!isStopped) logger.warn(`Faltan índices de la base; se harán al volver a arrancar: ${failureReason(err)}`);
  });
  return {
    stop: async () => {
      isStopped = true;
      await connection?.end().catch(() => undefined);
      await work;
    },
  };
}

async function postgres(url: string): Promise<Database> {
  const indexes = await prepare(url);
  const pool = safePool(url);
  return {
    db: drizzlePg(pool, { schema }),
    close: async () => {
      await indexes.stop();
      await pool.end();
    },
  };
}

interface ScratchPool {
  pool: pg.Pool;
  /** `url` with that schema as search_path, for another connection to the same schema. */
  url: string;
  /** Drops the schema and ends the pool. */
  drop(): Promise<void>;
}

/** A pool whose search_path is a fresh schema of `url`. */
export async function scratchPool(url: string): Promise<ScratchPool> {
  const name = `oak_test_${randomBytes(8).toString('hex')}`;
  const scoped = new URL(url);
  scoped.searchParams.set('options', `-c search_path=${name}`);
  const pool = safePool(scoped.href, 4);
  try {
    await pool.query(`CREATE SCHEMA ${name}`);
  } catch (err) {
    await pool.end();
    throw err;
  }
  return {
    pool,
    url: scoped.href,
    drop: async () => {
      try {
        await pool.query(`DROP SCHEMA ${name} CASCADE`);
      } finally {
        await pool.end();
      }
    },
  };
}

async function postgresScratch(url: string): Promise<Database> {
  const { pool, url: scoped, drop } = await scratchPool(url);
  try {
    const indexes = await prepare(scoped);
    return {
      db: drizzlePg(pool, { schema }),
      close: async () => {
        await indexes.stop();
        await drop();
      },
    };
  } catch (err) {
    await drop();
    throw err;
  }
}

async function local(dataDir: string | null): Promise<Database> {
  const database = pglite(dataDir);
  try {
    await migrate(database.runner, DDL);
  } catch (err) {
    await database.close();
    throw err;
  }
  return database;
}

/** Opens the database with its tables up to date. */
export function openDatabase(opts: DatabaseOptions): Promise<Database> {
  if (opts.databaseUrl) return postgres(opts.databaseUrl);
  const scratch = opts.dataDir === null ? process.env.OAK_TEST_DATABASE_URL : undefined;
  return scratch ? postgresScratch(scratch) : local(opts.dataDir);
}

export const DB = Symbol('DB');
