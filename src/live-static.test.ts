import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { failureOf } from 'oak-format/engine/failure.js';
import { panelBuild, serveStatic } from './live-static.js';

/** The shortest valid module: its header. */
const WASM = Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);

let dir = '';
let server: Server;
let base = '';

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-live-static-'));
  await mkdir(join(dir, 'assets'));
  await writeFile(join(dir, 'assets', 'elk-a1b2.wasm'), WASM);
  await writeFile(join(dir, 'assets', 'elk-a1b2.wasm.br'), brotliCompressSync(WASM));
  await writeFile(join(dir, 'assets', 'plain-a1b2.wasm'), WASM);
  await writeFile(join(dir, 'assets', 'app-a1b2.js'), 'console.log(1);');
  await writeFile(join(dir, 'THIRD_PARTY.txt'), 'notices');
  server = createServer((req, res) => {
    serveStatic(req, res, req.url ?? '/', dir).catch((err: unknown) => res.writeHead(failureOf(err).status).end());
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise((closed) => server.close(closed));
  await rm(dir, { recursive: true, force: true });
});

describe('the built panel', () => {
  it.each([
    ['elk', 'gzip, deflate, br', 'br'],
    ['elk', 'gzip, deflate', 'gzip'],
    ['elk', 'gzip, br;q=0', 'gzip'],
    ['elk', 'identity', null],
    ['elk', 'gzip;q=0', null],
    ['plain', 'gzip, deflate, br', 'gzip'],
  ])('gives %s WebAssembly with its exact type and a long cache to a browser that takes %s', async (name, accepts, encoding) => {
    const res = await fetch(`${base}/assets/${name}-a1b2.wasm`, { headers: { 'accept-encoding': accepts } });
    expect(res.headers.get('content-encoding')).toBe(encoding);
    expect(res.headers.get('content-type')).toBe('application/wasm');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('vary')).toBe('accept-encoding');
    expect(Buffer.from(await res.arrayBuffer())).toEqual(WASM);
  });

  it('answers 404 to a WebAssembly file that does not exist, and leaves the other files plain', async () => {
    expect((await fetch(`${base}/assets/none.wasm`)).status).toBe(404);
    const js = await fetch(`${base}/assets/app-a1b2.js`);
    expect(js.headers.get('content-encoding')).toBeNull();
    expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
  });

  it('shows the notices as text instead of saving them as a file', async () => {
    expect((await fetch(`${base}/THIRD_PARTY.txt`)).headers.get('content-type')).toBe('text/plain; charset=utf-8');
  });
});

describe('the build of the panel', () => {
  it('changes with its page, and there is none without it', async () => {
    const web = await mkdtemp(join(tmpdir(), 'oak-live-build-'));
    try {
      expect(await panelBuild(web)).toBeNull();
      await writeFile(join(web, 'index.html'), '<script src="/assets/a1.js">');
      const first = await panelBuild(web);
      expect(await panelBuild(web)).toBe(first);
      await writeFile(join(web, 'index.html'), '<script src="/assets/b2.js">');
      expect(await panelBuild(web)).not.toBe(first);
    } finally {
      await rm(web, { recursive: true, force: true });
    }
  });
});
