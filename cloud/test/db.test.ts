import { PGlite } from '@electric-sql/pglite';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type Database } from '../src/db/client.js';

const open: Database[] = [];
const dirs: string[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) await db.close();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

async function dataDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'oak-cloud-db-'));
  dirs.push(dir);
  return dir;
}

describe('openDatabase with PGlite', () => {
  it('refuses a data folder another server is using, and takes it once that one closes', async () => {
    const dir = await dataDir();
    const first = await openDatabase({ dataDir: dir });
    await expect(openDatabase({ dataDir: dir })).rejects.toThrow(`Ya hay un servidor usando la carpeta de datos ${dir} (PID ${process.pid}). Ciérralo o usa otra carpeta.`);
    await first.close();
    open.push(await openDatabase({ dataDir: dir }));
  }, 90_000);

  it('takes over the lock of a server that is gone', async () => {
    const dir = await dataDir();
    await writeFile(join(dir, 'db.lock'), '999999999');
    open.push(await openDatabase({ dataDir: dir }));
  });

  it('keeps shared_buffers small, so an idle local server does not hold 128 MB of cache', async () => {
    const dir = await dataDir();
    await (await openDatabase({ dataDir: dir })).close();
    const raw = new PGlite(join(dir, 'db'));
    try {
      expect((await raw.query<{ shared_buffers: string }>('SHOW shared_buffers')).rows).toEqual([{ shared_buffers: '16MB' }]);
    } finally {
      await raw.close();
    }
  });
});
