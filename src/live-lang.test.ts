import { request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startLive, type LiveServer } from './live.js';

let dir: string;
let live: LiveServer;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-lang-'));
  live = await startLive({ dir, port: 0, discovery: join(dir, 'live.discovery') });
});

afterAll(async () => {
  await live.close();
  await rm(dir, { recursive: true, force: true });
});

/** node:http, not fetch: the cookie and content type go as written. */
function call(path: string, method: string, headers: Record<string, string>, body?: string): Promise<{ status: number; body: string }> {
  return new Promise((ok, fail) => {
    const req = request(new URL(path, live.url), { method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', fail);
    req.end(body);
  });
}

const english = { cookie: 'oak-lang=en', 'content-type': 'application/json' };

describe('the panel answers in the language of the editor', () => {
  it('for an invalid JSON body', async () => {
    const res = await call('/api/presence', 'POST', english, '{nope');
    expect(res).toEqual({ status: 400, body: JSON.stringify({ error: 'Invalid JSON body.' }) });
  });

  it('for a body that is too big', async () => {
    const res = await call('/api/presence', 'POST', english, `"${'a'.repeat(5 * 1024 * 1024)}"`);
    expect(res).toEqual({ status: 413, body: JSON.stringify({ error: 'The body is too large.' }) });
  });

  it('outside a route: an unknown address and a refused request', async () => {
    expect((await call('/api/nothing', 'GET', english)).body).toBe('Not found');
    expect((await call('/api/presence', 'POST', { ...english, 'content-type': 'text/plain' }, '{}')).body).toContain('Send the body as application/json.');
  });

  it('in Spanish without the cookie', async () => {
    const res = await call('/api/presence', 'POST', { 'content-type': 'application/json' }, '{nope');
    expect(res.body).toBe(JSON.stringify({ error: 'Cuerpo JSON inválido.' }));
  });
});
