import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import type { Me } from '../src/auth/sessions.service.js';
import { hashToken, type CreatedToken, type TokenSummary } from '../src/auth/tokens.service.js';
import { apiTokens } from '../src/db/schema.js';
import type { DocSummary } from '../src/docs/docs.service.js';
import { yjsSync } from '../src/sync/ydoc.js';
import { connectApp } from './app-client.js';
import { Client, FLOW, guest, startApp } from './helpers.js';

let app: CloudApp | undefined;
const providers: WebsocketProvider[] = [];
afterEach(async () => {
  for (const p of providers.splice(0)) p.destroy();
  await app?.close();
  app = undefined;
});

const bearer = async (base: string, path: string, token: string, method = 'GET', body?: unknown): Promise<Response> =>
  fetch(base + path, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });

const wsStatus = (url: string, headers: Record<string, string> = {}): Promise<number> =>
  new Promise((ok) => {
    const ws = new WebSocket(url, { headers });
    ws.on('unexpected-response', (_req, res) => ok(res.statusCode ?? 0));
    ws.on('open', () => {
      ws.close();
      ok(101);
    });
  });

async function owner(base: string): Promise<{ c: Client; docId: string; created: CreatedToken }> {
  const c = new Client(base);
  await c.json('POST', '/api/cloud/auth/guest', { name: 'Ana' });
  const { id } = await c.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Pedido', format: 'json', content: FLOW }, 201);
  const created = await c.json<CreatedToken>('POST', '/api/cloud/tokens', { name: 'Conector' }, 201);
  return { c, docId: id, created };
}

describe('personal tokens', () => {
  it('are shown once, stored as a hash, and act as the owner in REST', async () => {
    app = await startApp({ mode: 'cloud' });
    const { c, docId, created } = await owner(app.url);
    expect(created.token).toMatch(/^oak_/);

    const rows = await app.db.select().from(apiTokens).where(eq(apiTokens.id, created.id));
    expect(rows[0]?.tokenHash).toBe(hashToken(created.token));
    expect(JSON.stringify(rows)).not.toContain(created.token);

    const [listed] = await c.json<TokenSummary[]>('GET', '/api/cloud/tokens');
    expect(listed).toEqual({ id: created.id, name: 'Conector', createdAt: expect.any(String), lastUsedAt: null });
    expect(JSON.stringify(listed)).not.toContain(created.token);

    const docs = await bearer(app.url, '/api/cloud/docs', created.token);
    expect(docs.status).toBe(200);
    expect(((await docs.json()) as DocSummary[]).map((d) => [d.id, d.role])).toEqual([[docId, 'owner']]);
    expect(((await (await bearer(app.url, '/api/cloud/me', created.token)).json()) as Me).name).toBe('Ana');
    const [used] = await c.json<TokenSummary[]>('GET', '/api/cloud/tokens');
    expect(used?.lastUsedAt).not.toBeNull();

    expect((await bearer(app.url, '/api/cloud/docs', 'oak_falso')).status).toBe(401);
    expect((await bearer(app.url, '/api/cloud/tokens', created.token, 'POST', { name: 'otro' })).status).toBe(403);
    expect((await bearer(app.url, `/api/cloud/tokens/${created.id}`, created.token, 'DELETE')).status).toBe(403);
  });

  it('open the document room with the Bearer header, never in the address, and stop working once revoked', async () => {
    app = await startApp({ mode: 'cloud' });
    const { c, docId, created } = await owner(app.url);
    const wsBase = app.url.replace(/^http/, 'ws');

    const withToken = { authorization: `Bearer ${created.token}` };
    expect(await wsStatus(`${wsBase}/sync/${docId}`, withToken)).toBe(101);
    expect(await wsStatus(`${wsBase}/sync/${docId}`, { authorization: 'Bearer oak_falso' })).toBe(401);
    expect(await wsStatus(`${wsBase}/sync/${docId}?token=${created.token}`)).toBe(401);
    expect(await wsStatus(`${wsBase}/sync/${docId}?token=oak_falso`, withToken)).toBe(101);

    const doc = new Y.Doc();
    class TokenSocket extends WebSocket {
      constructor(url: string) {
        super(url, { headers: withToken });
      }
    }
    const provider = new WebsocketProvider(`${wsBase}/sync`, docId, doc, { WebSocketPolyfill: TokenSocket as unknown as typeof globalThis.WebSocket, disableBc: true });
    providers.push(provider);
    await new Promise<void>((ok) => provider.on('sync', (synced: boolean) => synced && ok()));
    expect(yjsSync.readDoc(doc)).toEqual(FLOW);

    const stranger = new Client(app.url);
    await stranger.json('POST', '/api/cloud/auth/guest', {});
    expect(await stranger.status('DELETE', `/api/cloud/tokens/${created.id}`)).toBe(404);
    expect(await c.status('DELETE', `/api/cloud/tokens/${created.id}`)).toBe(204);
    expect(await c.json<TokenSummary[]>('GET', '/api/cloud/tokens')).toEqual([]);
    expect((await bearer(app.url, '/api/cloud/docs', created.token)).status).toBe(401);
    expect(await wsStatus(`${wsBase}/sync/${docId}`, withToken)).toBe(401);
  });

  it('are so many in one account, also at once, and the apps that came in do not count', async () => {
    app = await startApp({ mode: 'cloud', limits: { tokensPerAccount: 3 } });
    const ana = await guest(app.url, 'Ana');
    await connectApp(ana);
    const make = (c: Client): Promise<number> => c.status('POST', '/api/cloud/tokens', { name: 'x' });
    expect((await Promise.all(Array.from({ length: 6 }, () => make(ana)))).sort()).toEqual([201, 201, 201, 403, 403, 403]);
    expect(await make(await guest(app.url, 'Beto'))).toBe(201);
    const listed = await ana.json<TokenSummary[]>('GET', '/api/cloud/tokens');
    expect(listed).toHaveLength(4);
    expect(await ana.status('DELETE', `/api/cloud/tokens/${listed.find(({ name }) => name === 'x')?.id}`)).toBe(204);
    expect(await make(ana)).toBe(201);
  });

  it('are not made without an end in one minute', async () => {
    app = await startApp({ mode: 'cloud', limits: { tokensPerMinute: 2 } });
    const ana = await guest(app.url, 'Ana');
    const made: number[] = [];
    for (let i = 0; i < 3; i++) made.push(await ana.status('POST', '/api/cloud/tokens', { name: 'x' }));
    expect(made).toEqual([201, 201, 429]);
  });

  it('cannot open share links, which belong to a browser session', async () => {
    app = await startApp({ mode: 'cloud' });
    const { c, docId, created } = await owner(app.url);
    const link = await c.json<{ token: string }>('POST', `/api/cloud/docs/${docId}/links`, { role: 'view' }, 201);
    expect((await bearer(app.url, `/api/cloud/links/${link.token}/open`, created.token, 'POST')).status).toBe(403);
    expect(await c.status('POST', '/api/cloud/tokens', { name: ' ' })).toBe(400);
  });
});
