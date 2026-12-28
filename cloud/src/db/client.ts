import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { DDL } from './ddl.js';
import { schema } from './schema.js';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface Database {
  db: Db;
  close(): Promise<void>;
}

export interface DatabaseOptions {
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
export const PGLITE_CONF = 'shared_buffers = 16MB';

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
export function lockDataDir(dataDir: string): () => void {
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

function pglite(dataDir: string | null): Database {
  if (dataDir === null) {
    const client = pgliteClient();
    return { db: drizzlePglite(client, { schema }), close: () => client.close() };
  }
  mkdirSync(dataDir, { recursive: true });
  const unlock = lockDataDir(dataDir);
  try {
    const client = pgliteClient(join(dataDir, 'db'));
    return {
      db: drizzlePglite(client, { schema }),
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

function postgres(url: string): Database {
  const pool = new pg.Pool({ connectionString: url });
  return { db: drizzlePg(pool, { schema }), close: () => pool.end() };
}

export interface ScratchPool {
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
  const pool = new pg.Pool({ connectionString: scoped.href, max: 4 });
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
  const { pool, drop } = await scratchPool(url);
  return { db: drizzlePg(pool, { schema }), close: drop };
}

function connect(opts: DatabaseOptions): Database | Promise<Database> {
  if (opts.databaseUrl) return postgres(opts.databaseUrl);
  const scratch = opts.dataDir === null ? process.env.OAK_TEST_DATABASE_URL : undefined;
  return scratch ? postgresScratch(scratch) : pglite(opts.dataDir);
}

export async function openDatabase(opts: DatabaseOptions): Promise<Database> {
  const database = await connect(opts);
  try {
    for (const statement of DDL) await database.db.execute(sql.raw(statement));
  } catch (err) {
    await database.close();
    throw err;
  }
  return database;
}

export const DB = Symbol('DB');
