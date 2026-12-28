import { eq, sql, type SQL } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../../src/sync/index.js';
import type { Me } from '../src/auth/sessions.service.js';
import { openDatabase, scratchPool, type Db } from '../src/db/client.js';
import { docUpdates, documents, users } from '../src/db/schema.js';
import { yjsSync } from '../src/sync/ydoc.js';
import { Client, FLOW, startApp } from './helpers.js';

const url = process.env.OAK_TEST_DATABASE_URL;

async function rowsOf<T>(db: Db, query: SQL): Promise<T[]> {
  const res: unknown = await db.execute(query);
  if (typeof res !== 'object' || res === null || !('rows' in res) || !Array.isArray(res.rows)) throw new Error('La consulta no devolvió filas.');
  return res.rows as T[];
}

const schemaOf = async (db: Db): Promise<string> => (await rowsOf<{ schema: string }>(db, sql`SELECT current_schema() AS schema`))[0]?.schema ?? '';

describe.skipIf(!url)('Postgres (OAK_TEST_DATABASE_URL)', () => {
  let admin: pg.Pool;
  beforeAll(() => {
    admin = new pg.Pool({ connectionString: url });
  });
  afterAll(() => admin.end());

  const schemaExists = async (name: string): Promise<boolean> => (await admin.query('SELECT 1 FROM pg_namespace WHERE nspname = $1', [name])).rowCount === 1;

  it('gives each throwaway database a schema of its own and drops it on close', async () => {
    const a = await openDatabase({ dataDir: null });
    const b = await openDatabase({ dataDir: null });
    const [schemaA, schemaB] = [await schemaOf(a.db), await schemaOf(b.db)];
    expect(schemaA).toMatch(/^oak_test_[0-9a-f]{16}$/);
    expect(schemaB).not.toBe(schemaA);
    await a.db.insert(users).values({ id: 'u1', kind: 'local', name: 'Ana' });
    expect(await a.db.$count(users)).toBe(1);
    expect(await b.db.$count(users)).toBe(0);
    await a.close();
    await b.close();
    expect(await schemaExists(schemaA)).toBe(false);
    expect(await schemaExists(schemaB)).toBe(false);
  });

  it('hands back bytes, timestamps and counts as PGlite does', async () => {
    const database = await openDatabase({ dataDir: null });
    try {
      const update = Uint8Array.from({ length: 256 }, (_, i) => i);
      await database.db.insert(users).values({ id: 'u1', kind: 'local', name: 'Ana' });
      await database.db.insert(documents).values({ id: 'd1', ownerId: 'u1', title: 'Pedido', format: 'json', kind: 'flow' });
      await database.db.insert(docUpdates).values({ docId: 'd1', seq: 1, update: update.subarray(1, 255) });
      const [row] = await database.db.select().from(docUpdates).where(eq(docUpdates.docId, 'd1'));
      expect(row?.update).toBeInstanceOf(Uint8Array);
      expect(Buffer.isBuffer(row?.update)).toBe(false);
      expect([...(row?.update ?? [])]).toEqual([...update.subarray(1, 255)]);
      expect(row?.createdAt).toBeInstanceOf(Date);
      expect(await database.db.$count(docUpdates)).toBe(1);
    } finally {
      await database.close();
    }
  });

  it('keeps documents and their live changes across a restart of the server', async () => {
    const scratch = await scratchPool(url ?? '');
    try {
      let app = await startApp({ mode: 'cloud', databaseUrl: scratch.url });
      const ana = new Client(app.url);
      const me = await ana.json<Me>('POST', '/api/cloud/auth/guest', { name: 'Ana' });
      const { id } = await ana.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Pedido', format: 'json', content: FLOW }, 201);
      const changed: JsonObject = { ...FLOW, title: 'Pedido nuevo' };
      await app.rooms.mutate(id, me.id, (doc) => yjsSync.setDoc(doc, changed));
      await ana.json('POST', `/api/cloud/docs/${id}/versions`, { name: 'Antes de reiniciar' }, 201);
      await app.close();

      app = await startApp({ mode: 'cloud', databaseUrl: scratch.url });
      try {
        const again = ana.at(app.url);
        expect(await again.json<JsonObject>('GET', `/api/cloud/docs/${id}/export?format=json`)).toEqual(changed);
        const list = await again.json<{ name: string }[]>('GET', `/api/cloud/docs/${id}/versions`);
        expect(list.map((v) => v.name)).toContain('Antes de reiniciar');
      } finally {
        await app.close();
      }
    } finally {
      await scratch.drop();
    }
  });
});
