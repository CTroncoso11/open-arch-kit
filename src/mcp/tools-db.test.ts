import { join } from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadDoc } from '../doc-text.js';
import * as introspect from '../db-introspect.js';
import { registerDbTools } from './tools-db.js';
import { speakUsually } from '../i18n/request-lang.js';

speakUsually('en');

let dir = '';
let dbPath = '';
const client = new Client({ name: 'tools-db-tests', version: '0.0.0' });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-tools-db-'));
  dbPath = join(dir, 'shop.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY);
      CREATE TABLE clients (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT 'a "b"', email VARCHAR(80) UNIQUE);
      CREATE TABLE orders (id INTEGER PRIMARY KEY, client_id INTEGER NOT NULL REFERENCES clients (id), total DECIMAL(10, 2) CHECK (total >= 0));
      CREATE INDEX orders_by_client ON orders (client_id, total);
      CREATE VIEW big_orders AS SELECT * FROM orders WHERE total > 100;
      CREATE TRIGGER no_empty BEFORE INSERT ON orders BEGIN SELECT 1; END;
    `);
  } finally {
    db.close();
  }
  const server = new McpServer({ name: 'db', version: '0.0.0' });
  registerDbTools(server);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
});

afterAll(async () => {
  await client.close();
  await rm(dir, { recursive: true, force: true });
});

async function textOf(args: Record<string, unknown>): Promise<string> {
  const result = CallToolResultSchema.parse(await client.callTool({ name: 'discover_database', arguments: args }));
  return result.content.flatMap((content) => (content.type === 'text' ? [content.text] : [])).join('\n');
}

describe('discover_database', () => {
  it('gives the time limit to the reader, in milliseconds, only when it is asked for', async () => {
    const read = vi.spyOn(introspect, 'introspectDatabase');
    await textOf({ sqlitePath: dbPath, timeoutSeconds: 90 });
    await textOf({ sqlitePath: dbPath });
    expect(read.mock.calls.map(([, options]) => options?.timeoutMs)).toEqual([90_000, undefined]);
    expect(await textOf({ sqlitePath: dbPath, timeoutSeconds: 0 })).toContain('timeoutSeconds');
    expect(read).toHaveBeenCalledTimes(2);
    read.mockRestore();
  });

  it('describes itself in English and takes full', async () => {
    const [tool] = (await client.listTools()).tools;
    expect(tool?.title).toBe('Database to ER diagram');
    expect(tool?.description).toContain('environment variable');
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toContain('full');
    expect(Object.keys(tool?.inputSchema.properties ?? {})).not.toContain('url');
  });

  it('returns the report only with full', async () => {
    const plain = JSON.parse(await textOf({ sqlitePath: dbPath }));
    expect(plain).toMatchObject({ dialect: 'sqlite', tables: 3, relations: 1 });
    expect(plain).not.toHaveProperty('details');
    const full = JSON.parse(await textOf({ sqlitePath: dbPath, full: true }));
    expect(full.details).toContain('Details of the SQLite database.');
    expect(full.views).toBe(1);
    expect(full.text).toContain('entity users');
  });

  it.each([false, true])('saves by the name of the file, and both say the same (full: %s)', async (full) => {
    const [oakPath, jsonPath] = [join(dir, `shop-${full}.oak`), join(dir, `shop-${full}.JSON`)];
    await textOf({ sqlitePath: dbPath, full, outPath: oakPath });
    await textOf({ sqlitePath: dbPath, full, outPath: jsonPath });
    const oak = loadDoc(await readFile(oakPath, 'utf8'), oakPath, 'oak').data;
    expect(oak).toMatchObject({ type: 'er', entities: expect.arrayContaining([expect.objectContaining({ id: 'clients' }), expect.objectContaining({ id: 'orders' })]) });
    expect(oak).toEqual(JSON.parse(await readFile(jsonPath, 'utf8')));
  });
});
