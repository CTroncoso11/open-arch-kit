import { PGlite } from '@electric-sql/pglite';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { scratchPool } from '../src/db/client.js';
import { DDL } from '../src/db/ddl.js';

/** The tables as the first release created them. */
const FIRST_RELEASE = [
  `CREATE TABLE users (id text PRIMARY KEY, kind text NOT NULL, name text NOT NULL, email text, avatar text, google_id text UNIQUE, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE sessions (token text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL)`,
  `CREATE TABLE documents (id text PRIMARY KEY, owner_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, title text NOT NULL, format text NOT NULL, kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz)`,
  `CREATE TABLE session_access (token text NOT NULL REFERENCES sessions(token) ON DELETE CASCADE, doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE, role text NOT NULL, PRIMARY KEY (token, doc_id))`,
  `CREATE TABLE versions (id text PRIMARY KEY, doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE, name text NOT NULL, auto boolean NOT NULL, state bytea NOT NULL, content jsonb NOT NULL, user_id text, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX versions_doc_idx ON versions(doc_id)`,
  `CREATE TABLE share_links (token text PRIMARY KEY, doc_id text NOT NULL REFERENCES documents(id) ON DELETE CASCADE, role text NOT NULL, created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz)`,
];

/** A raw connection to an empty database: PGlite in memory, or a fresh schema on OAK_TEST_DATABASE_URL. */
interface Raw {
  query<T>(statement: string): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

const ENGINES: [string, () => Promise<Raw>][] = [
  [
    'PGlite',
    async () => {
      const client = new PGlite();
      return { query: (statement) => client.query(statement), close: () => client.close() };
    },
  ],
];
const postgresUrl = process.env.OAK_TEST_DATABASE_URL;
if (postgresUrl) {
  ENGINES.push([
    'Postgres',
    async () => {
      const { pool, drop } = await scratchPool(postgresUrl);
      const client = await pool.connect();
      return {
        query: async (statement) => ({ rows: (await client.query(statement)).rows }),
        close: async () => {
          client.release();
          await drop();
        },
      };
    },
  ]);
}

let db: Raw | undefined;
afterEach(async () => {
  await db?.close();
  db = undefined;
});

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const migrate = async (pg: Raw): Promise<void> => {
  for (const statement of DDL) await pg.query(statement);
};
const keyColumns = async (pg: Raw, schema: string): Promise<string[]> =>
  (
    await pg.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.key_column_usage WHERE table_schema = '${schema}' AND table_name = 'session_access' AND constraint_name = 'session_access_pkey' ORDER BY column_name`,
    )
  ).rows.map((r) => r.column_name);

describe.each(ENGINES)('DDL on %s', (_engine, connect) => {
  it('brings a first-release database up to date, keeping sessions and link accesses', async () => {
    const pg = await connect();
    db = pg;
    for (const statement of FIRST_RELEASE) await pg.query(statement);
    const plain = 'a'.repeat(43);
    await pg.query(`INSERT INTO users (id, kind, name) VALUES ('u1', 'guest', 'Ana'), ('u2', 'guest', 'Beto')`);
    await pg.query(`INSERT INTO sessions (token, user_id, expires_at) VALUES ('${plain}', 'u2', now() + interval '1 day')`);
    await pg.query(`INSERT INTO documents (id, owner_id, title, format, kind) VALUES ('d1', 'u1', 'Pedido', 'json', 'flow'), ('d2', 'u1', 'Otro', 'json', 'flow')`);
    await pg.query(`INSERT INTO share_links (token, doc_id, role, created_by) VALUES ('l1', 'd1', 'view', 'u1')`);
    await pg.query(`INSERT INTO session_access (token, doc_id, role) VALUES ('${plain}', 'd1', 'view'), ('${plain}', 'd2', 'edit')`);
    await pg.query(`INSERT INTO versions (id, doc_id, name, auto, state, content) VALUES ('v1', 'd1', 'v1', false, '\\x0000', '{}')`);

    for (let round = 0; round < 2; round++) await migrate(pg);

    expect((await pg.query<{ token: string }>('SELECT token FROM sessions')).rows).toEqual([{ token: sha256(plain) }]);
    expect((await pg.query('SELECT token, doc_id, role, link_token FROM session_access')).rows).toEqual([{ token: sha256(plain), doc_id: 'd1', role: 'view', link_token: 'l1' }]);
    const columns = await pg.query<{ column_name: string }>(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'versions' ORDER BY column_name`);
    expect(columns.rows.map((c) => c.column_name)).not.toContain('content');
    const linkColumns = await pg.query<{ column_name: string; is_nullable: string; udt_name: string }>(
      `SELECT column_name, is_nullable, udt_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'share_links' ORDER BY column_name`,
    );
    expect(linkColumns.rows.find((c) => c.column_name === 'sites')).toMatchObject({ is_nullable: 'YES', udt_name: '_text' });
    await pg.query(`INSERT INTO share_links (token, doc_id, role, created_by, sites) VALUES ('c1', 'd2', 'view', 'u1', ARRAY['notion']::text[])`);
    await expect(
      pg.query(`INSERT INTO share_links (token, doc_id, role, created_by, sites) VALUES ('c2', 'd2', 'view', 'u1', ARRAY['slack']::text[])`),
    ).rejects.toThrow();
    await pg.query(`INSERT INTO share_links (token, doc_id, role, created_by) VALUES ('n1', 'd2', 'view', 'u1'), ('n2', 'd2', 'view', 'u1')`);
    await pg.query(`INSERT INTO share_links (token, doc_id, role, created_by) VALUES ('l2', 'd1', 'edit', 'u1')`);
    await pg.query(`INSERT INTO session_access (token, doc_id, role, link_token) VALUES ('${sha256(plain)}', 'd1', 'edit', 'l2')`);
    await pg.query(`DELETE FROM share_links WHERE token = 'l2'`);
    await pg.query(`DELETE FROM share_links WHERE token = 'l1'`);
    expect((await pg.query('SELECT * FROM session_access')).rows).toEqual([]);
  });

  it('creates the connections table with a cascade to users and keeps it on a second migrate', async () => {
    const pg = await connect();
    db = pg;
    for (let round = 0; round < 2; round++) await migrate(pg);
    const columns = await pg.query<{ column_name: string; is_nullable: string }>(
      `SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'connections' ORDER BY column_name`,
    );
    expect(columns.rows).toEqual([
      { column_name: 'created_at', is_nullable: 'NO' },
      { column_name: 'provider', is_nullable: 'NO' },
      { column_name: 'secret', is_nullable: 'NO' },
      { column_name: 'user_id', is_nullable: 'NO' },
      { column_name: 'workspace', is_nullable: 'YES' },
    ]);
    await pg.query(`INSERT INTO users (id, kind, name) VALUES ('u1', 'google', 'Ana')`);
    await pg.query(`INSERT INTO connections (user_id, provider, workspace, secret) VALUES ('u1', 'notion', 'Acme', 'v1.a.b.c')`);
    await pg.query(`DELETE FROM users WHERE id = 'u1'`);
    expect((await pg.query('SELECT * FROM connections')).rows).toEqual([]);
  });

  it('updates the session_access key of its own schema when another schema of the database is already up to date', async () => {
    const pg = await connect();
    db = pg;
    const own = (await pg.query<{ schema: string }>('SELECT current_schema() AS schema')).rows[0]?.schema ?? '';
    const other = `${own}_other`;
    await pg.query(`CREATE SCHEMA ${other}`);
    try {
      await pg.query(`SET search_path TO ${other}`);
      await migrate(pg);
      await pg.query(`SET search_path TO ${own}`);
      for (const statement of FIRST_RELEASE) await pg.query(statement);

      await migrate(pg);

      expect(await keyColumns(pg, own)).toEqual(['doc_id', 'link_token', 'token']);
    } finally {
      await pg.query(`DROP SCHEMA ${other} CASCADE`);
    }
  });

  it('gives the tokens of the apps a place for their seed, and keeps the ones there were', async () => {
    const pg = await connect();
    db = pg;
    await migrate(pg);
    await pg.query(`ALTER TABLE oauth_tokens DROP COLUMN IF EXISTS seed`);
    await pg.query(`INSERT INTO users (id, kind, name) VALUES ('u1', 'google', 'Ana')`);
    await pg.query(`INSERT INTO api_tokens (id, user_id, name, token_hash) VALUES ('t1', 'u1', 'Claude', 'h')`);
    await pg.query(`INSERT INTO oauth_grants (id, client_id, app, resource) VALUES ('t1', 'app_1', 'Claude', 'https://oak.example/mcp')`);
    await pg.query(`INSERT INTO oauth_tokens (hash, grant_id, kind, expires_at) VALUES ('r', 't1', 'refresh', now())`);
    for (let round = 0; round < 2; round++) await migrate(pg);
    expect((await pg.query(`SELECT hash, seed FROM oauth_tokens`)).rows).toEqual([{ hash: 'r', seed: null }]);
  });

  it('puts an app of the internet out with its row in the list, and a second start keeps the others', async () => {
    const pg = await connect();
    db = pg;
    await migrate(pg);
    await pg.query(`INSERT INTO users (id, kind, name) VALUES ('u1', 'google', 'Ana')`);
    for (const id of ['t1', 't2']) {
      await pg.query(`INSERT INTO api_tokens (id, user_id, name, token_hash) VALUES ('${id}', 'u1', 'Claude', 'h-${id}')`);
      await pg.query(`INSERT INTO oauth_grants (id, client_id, app, resource) VALUES ('${id}', 'app_1', 'Claude', 'https://oak.example/mcp')`);
      await pg.query(`INSERT INTO oauth_tokens (hash, grant_id, kind, expires_at) VALUES ('a-${id}', '${id}', 'access', now()), ('r-${id}', '${id}', 'refresh', now())`);
    }
    await migrate(pg);
    await pg.query(`DELETE FROM api_tokens WHERE id = 't1'`);
    expect((await pg.query(`SELECT hash FROM oauth_tokens ORDER BY hash`)).rows).toEqual([{ hash: 'a-t2' }, { hash: 'r-t2' }]);
    await pg.query(`DELETE FROM users WHERE id = 'u1'`);
    expect((await pg.query(`SELECT id FROM oauth_grants`)).rows).toEqual([]);
  });
});
