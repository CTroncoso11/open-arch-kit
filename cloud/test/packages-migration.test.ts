import { PGlite } from '@electric-sql/pglite';
import { afterEach, describe, expect, it } from 'vitest';
import { DDL } from '../src/db/ddl.js';
import { migrate as migrateTables } from '../src/db/migrate.js';

let db: PGlite | undefined;

afterEach(async () => {
  await db?.close();
  db = undefined;
});

const migrate = async (pg: PGlite): Promise<void> => {
  for (const statement of DDL) await pg.query(statement);
};

const TABLES = ['package_owners', 'packages', 'package_versions', 'package_likes', 'package_favourites', 'package_reports', 'package_blocks', 'package_uses'];

describe('DDL packages', () => {
  it('measures the versions of before, and leaves the ones that have a size', async () => {
    const pg = new PGlite();
    db = pg;
    await migrate(pg);
    await pg.query('ALTER TABLE package_versions DROP COLUMN bytes');
    await pg.query('ALTER TABLE packages DROP COLUMN link_key');
    await pg.query('ALTER TABLE package_favourites DROP COLUMN link_key');
    await pg.query(`INSERT INTO packages (owner, name, title, description, author, license, level, latest_version, search) VALUES ('acme', 'brand', '', '', '', 'MIT', 'link', 2, '')`);
    await pg.query(`INSERT INTO package_versions (owner, name, version, text, notes) VALUES ('acme', 'brand', 1, 'a\u00f1o', ''), ('acme', 'brand', 2, repeat('x', 200000), '')`);
    const runner = { query: async (statement: string) => (await pg.query<Record<string, unknown>>(statement)).rows };
    await migrateTables(runner, DDL);
    const sizes = async (): Promise<unknown[]> => (await pg.query('SELECT version, bytes FROM package_versions ORDER BY version')).rows;
    expect(await sizes()).toEqual([{ version: 1, bytes: 4 }, { version: 2, bytes: 200_000 }]);
    expect((await pg.query('SELECT link_key FROM packages')).rows).toEqual([{ link_key: null }]);
    await pg.query('UPDATE package_versions SET bytes = 7 WHERE version = 1');
    await migrateTables(runner, DDL);
    expect(await sizes()).toEqual([{ version: 1, bytes: 7 }, { version: 2, bytes: 200_000 }]);
  });

  it('creates the package tables with IF NOT EXISTS and keeps their rows when run twice', async () => {
    const pg = new PGlite();
    db = pg;
    await migrate(pg);

    const tables = await pg.query<{ table_name: string }>(`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name LIKE 'package%' ORDER BY table_name`);
    expect(tables.rows.map((r) => r.table_name)).toEqual([...TABLES].sort());

    await pg.query(`INSERT INTO users (id, kind, name) VALUES ('u1', 'google', 'Ana'), ('u2', 'google', 'Beto')`);
    await pg.query(`INSERT INTO teams (id, name, created_by) VALUES ('t1', 'Acme', 'u1')`);
    await pg.query(`INSERT INTO package_owners (user_id, owner) VALUES ('u1', 'acme')`);
    await pg.query(
      `INSERT INTO packages (owner, name, owner_user_id, title, description, author, license, level, team_id, kinds, latest_version, likes, uses, hidden, hidden_reason, answer, search)
       VALUES ('acme', 'brand', 'u1', 'Acme', 'Look', 'Ana', 'MIT', 'public', NULL, ARRAY['styles']::text[], 1, 1, 1, false, NULL, NULL, 'acme brand')`,
    );
    await pg.query(`INSERT INTO package_versions (owner, name, version, text, notes, based_on) VALUES ('acme', 'brand', 1, 'package acme/brand 1', 'first', NULL)`);
    await pg.query(`INSERT INTO package_likes (user_id, owner, name) VALUES ('u2', 'acme', 'brand')`);
    await pg.query(`INSERT INTO package_favourites (user_id, owner, name) VALUES ('u2', 'acme', 'brand')`);
    await pg.query(`INSERT INTO package_reports (user_id, owner, name, reason, text) VALUES ('u2', 'acme', 'brand', 'spam', '')`);
    await pg.query(`INSERT INTO package_blocks (owner, blocked_by, reason) VALUES ('other', 'u1', 'spam')`);
    await pg.query(`INSERT INTO package_uses (user_id, owner, name, day) VALUES ('u2', 'acme', 'brand', '2026-12-28')`);

    for (let round = 0; round < 2; round++) await migrate(pg);

    expect((await pg.query<{ owner: string; name: string; likes: number; uses: number }>('SELECT owner, name, likes, uses FROM packages')).rows).toEqual([{ owner: 'acme', name: 'brand', likes: 1, uses: 1 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_versions')).rows).toEqual([{ n: 1 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_likes')).rows).toEqual([{ n: 1 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_favourites')).rows).toEqual([{ n: 1 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_reports')).rows).toEqual([{ n: 1 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_blocks')).rows).toEqual([{ n: 1 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_uses')).rows).toEqual([{ n: 1 }]);

    await pg.query(`DELETE FROM packages WHERE owner = 'acme' AND name = 'brand'`);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_versions')).rows).toEqual([{ n: 0 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_likes')).rows).toEqual([{ n: 0 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_favourites')).rows).toEqual([{ n: 0 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_reports')).rows).toEqual([{ n: 0 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_uses')).rows).toEqual([{ n: 0 }]);
    expect((await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM package_blocks')).rows).toEqual([{ n: 1 }]);
  });
});
