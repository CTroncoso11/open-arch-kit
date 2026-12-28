import fastify, { type FastifyInstance } from 'fastify';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { panelStatic } from '../src/panel-static.js';

const IMMUTABLE = 'public, max-age=31536000, immutable';
const INDEX = '<!doctype html><title>Panel</title>';

let dir = '';
let server: FastifyInstance | undefined;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-panel-static-'));
  await mkdir(join(dir, 'assets'), { recursive: true });
  await mkdir(join(dir, 'data', 'abc', 'icons'), { recursive: true });
  await writeFile(join(dir, 'index.html'), INDEX);
  await writeFile(join(dir, 'assets', 'app.js'), 'console.log(1);');
  await writeFile(join(dir, 'data', 'abc', 'icons', '1.json'), '{}');
  server = fastify();
  await panelStatic(server, dir);
  await server.listen({ port: 0, host: '127.0.0.1' });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(dir, { recursive: true, force: true });
});

const base = (): string => `http://127.0.0.1:${(server?.server.address() as AddressInfo).port}`;

describe('panelStatic', () => {
  it('keeps files under /assets/ and /data/ for a year in the browser cache', async () => {
    const asset = await fetch(`${base()}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toBe(IMMUTABLE);
    expect(await asset.text()).toBe('console.log(1);');
    const data = await fetch(`${base()}/data/abc/icons/1.json`);
    expect(data.status).toBe(200);
    expect(data.headers.get('cache-control')).toBe(IMMUTABLE);
    expect(await data.text()).toBe('{}');
  });

  it('asks the browser not to store index.html or other files', async () => {
    for (const path of ['/', '/index.html', '/some/panel/route']) {
      const res = await fetch(`${base()}${path}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).toBe(INDEX);
    }
  });

  it('answers 404 for a missing file under /assets/, /data/ or /fonts/ instead of index.html', async () => {
    for (const path of ['/assets/missing-worker.js', '/data/missing.json', '/fonts/missing.woff2']) {
      const res = await fetch(`${base()}${path}`);
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).not.toContain('Panel');
    }
  });

  it('serves no file outside the panel or whose name starts with a dot', async () => {
    await writeFile(join(dir, '.env'), 'SECRET');
    for (const path of ['/.env', '/%2eenv', '/..%2f..%2fpackage.json', '/assets/..%5c..%5cpackage.json', '/%00']) {
      expect([path, await (await fetch(`${base()}${path}`)).text()]).not.toEqual([path, expect.stringMatching(/SECRET|dependencies/)]);
    }
  });

  it('gives the panel its types and answers HEAD', async () => {
    expect((await fetch(`${base()}/assets/app.js`)).headers.get('content-type')).toMatch(/javascript/);
    expect((await fetch(`${base()}/`)).headers.get('content-type')).toMatch(/^text\/html/);
    expect((await fetch(`${base()}/`, { method: 'HEAD' })).status).toBe(200);
  });

  it.each([
    ['gzip, deflate, br', 'br'],
    ['gzip, deflate', 'gzip'],
    ['identity', null],
  ])('gives WebAssembly with its exact type and the same cache to a browser that takes %s', async (accepts, encoding) => {
    const wasm = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
    await writeFile(join(dir, 'assets', 'elk.wasm'), wasm);
    await writeFile(join(dir, 'assets', 'elk.wasm.br'), brotliCompressSync(wasm));
    const res = await fetch(`${base()}/assets/elk.wasm`, { headers: { 'accept-encoding': accepts } });
    expect(res.headers.get('content-encoding')).toBe(encoding);
    expect(res.headers.get('content-type')).toBe('application/wasm');
    expect(res.headers.get('cache-control')).toBe(IMMUTABLE);
    expect(res.headers.get('vary')).toBe('accept-encoding');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(wasm);
  });

  it('leaves unknown API paths to the API', async () => {
    const res = await fetch(`${base()}/api/nothing`);
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('Panel');
  });
});
