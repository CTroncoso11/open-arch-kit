import { isLockTimeout } from './failure.js';

/** One connection to the database, for the changes of its tables. */
export interface Runner {
  query(statement: string): Promise<Record<string, unknown>[]>;
}

/** What the database has now, read from its catalog: reading it stops nobody. */
interface Catalog {
  tables: Set<string>;
  /** `table.column` → whether it takes nulls. */
  columns: Map<string, boolean>;
  /** Indexes that are complete. One that stopped halfway is there and does not work. */
  indexes: Set<string>;
  halfMade: Set<string>;
}

const CATALOG = `
  SELECT 'table' AS kind, c.relname AS name, '' AS part, false AS flag FROM pg_class c WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p')
  UNION ALL
  SELECT 'column', c.relname, a.attname, NOT a.attnotnull FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
    WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
  UNION ALL
  SELECT 'index', c.relname, '', i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relnamespace = current_schema()::regnamespace`;

async function readCatalog(db: Runner): Promise<Catalog> {
  const catalog: Catalog = { tables: new Set(), columns: new Map(), indexes: new Set(), halfMade: new Set() };
  for (const { kind, name, part, flag } of await db.query(CATALOG)) {
    if (kind === 'table') catalog.tables.add(String(name));
    else if (kind === 'column') catalog.columns.set(`${String(name)}.${String(part)}`, flag === true);
    else (flag === true ? catalog.indexes : catalog.halfMade).add(String(name));
  }
  return catalog;
}

const CREATE_INDEX = /^CREATE (UNIQUE )?INDEX IF NOT EXISTS (\w+) ON (\w+)/;

/** For each form of statement, whether the database already is as it leaves it. */
const DONE: [RegExp, (catalog: Catalog, a: string, b: string) => boolean][] = [
  [/^CREATE TABLE IF NOT EXISTS (\w+)/, ({ tables }, table) => tables.has(table)],
  [/^CREATE (?:UNIQUE )?INDEX IF NOT EXISTS (\w+)/, ({ indexes }, index) => indexes.has(index)],
  [/^DROP INDEX IF EXISTS (\w+)/, ({ indexes, halfMade }, index) => !indexes.has(index) && !halfMade.has(index)],
  [/^ALTER TABLE (\w+) ADD COLUMN IF NOT EXISTS (\w+)/, ({ columns }, table, column) => columns.has(`${table}.${column}`)],
  [/^ALTER TABLE (\w+) DROP COLUMN IF EXISTS (\w+)/, ({ columns }, table, column) => !columns.has(`${table}.${column}`)],
  [/^ALTER TABLE (\w+) ALTER COLUMN (\w+) SET NOT NULL/, ({ columns }, table, column) => columns.get(`${table}.${column}`) === false],
];

/**
 * Whether the statement still has something to do. `ALTER TABLE` and `CREATE INDEX` ask for their lock before they
 * look, even with IF NOT EXISTS, and everybody who comes after waits behind them. The ones of another form (they only
 * touch the rows that need it, or look first) always run.
 */
function isNeeded(statement: string, catalog: Catalog): boolean {
  for (const [form, isDone] of DONE) {
    const [found, a = '', b = ''] = form.exec(statement) ?? [];
    if (found !== undefined) return !isDone(catalog, a, b);
  }
  return true;
}

/** Whoever waits for a lock makes all the others wait behind: it lets go after this, and they pass before it asks again. */
const LOCK_MS = 2000;
const BETWEEN_TRIES_MS = 3000;
/** A backup of a large database holds its tables this long at most, by far. */
const TRIES = 120;
/** One server at a time changes the tables of a database. */
const MIGRATION_LOCK = `hashtext('oak-migration ' || current_schema())`;

const pause = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

async function withoutBlocking(db: Runner, statement: string): Promise<void> {
  for (let left = TRIES; ; left--) {
    try {
      await db.query(statement);
      return;
    } catch (err) {
      if (left <= 1 || !isLockTimeout(err)) throw err;
      await pause(BETWEEN_TRIES_MS);
    }
  }
}

/** Brings the tables up to date with `statements`. Needs a database of one connection, such as PGlite. */
export async function migrate(db: Runner, statements: readonly string[]): Promise<void> {
  const catalog = await readCatalog(db);
  for (const statement of statements) if (isNeeded(statement, catalog)) await db.query(statement);
}

/**
 * The same on a Postgres that other servers may be using. Returns the indexes to make on tables that already had rows:
 * nothing depends on them, so the server starts without waiting for them (see `makeIndexes`).
 */
export async function migrateLive(db: Runner, statements: readonly string[]): Promise<string[]> {
  const pendingNow = async (): Promise<{ now: string[]; later: string[] }> => {
    const catalog = await readCatalog(db);
    const later = (statement: string): boolean => {
      const [found, unique, , table = ''] = CREATE_INDEX.exec(statement) ?? [];
      // A unique index is a rule the code counts on: it is never left for later.
      return found !== undefined && unique === undefined && catalog.tables.has(table);
    };
    const needed = statements.filter((statement) => isNeeded(statement, catalog));
    return { now: needed.filter((s) => !later(s)), later: needed.filter(later) };
  };
  const changesTables = ({ now }: { now: string[] }): boolean => now.some((s) => DONE.some(([form]) => form.test(s)));

  await db.query(`SET lock_timeout = ${LOCK_MS}`);
  let pending = await pendingNow();
  if (!changesTables(pending)) {
    for (const statement of pending.now) await withoutBlocking(db, statement);
    return pending.later;
  }
  await withoutBlocking(db, `SELECT pg_advisory_lock(${MIGRATION_LOCK})`);
  try {
    // Another server may have done it while this one waited.
    pending = await pendingNow();
    for (const statement of pending.now) await withoutBlocking(db, statement);
    return pending.later;
  } finally {
    await db.query(`SELECT pg_advisory_unlock(${MIGRATION_LOCK})`);
  }
}

/**
 * Makes `indexes` while people read and write: CONCURRENTLY takes no lock that stops them. It takes longer, and one
 * that stops halfway (the server closed) stays without use, so that one is dropped and made again at the next start.
 */
export async function makeIndexes(db: Runner, indexes: readonly string[]): Promise<void> {
  const [lock] = await db.query(`SELECT pg_try_advisory_lock(${MIGRATION_LOCK}) AS mine`);
  // Another server is at it.
  if (lock?.mine !== true) return;
  await db.query('SET lock_timeout = 0');
  await db.query('SET statement_timeout = 0');
  const { halfMade } = await readCatalog(db);
  for (const statement of indexes) {
    const name = CREATE_INDEX.exec(statement)?.[2] ?? '';
    if (halfMade.has(name)) await db.query(`DROP INDEX CONCURRENTLY IF EXISTS ${name}`);
    await db.query(statement.replace('INDEX IF NOT EXISTS', 'INDEX CONCURRENTLY IF NOT EXISTS'));
  }
}
