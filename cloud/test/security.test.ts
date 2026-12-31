import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { request } from 'node:http';
import { connect, type Socket } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import WebSocket from 'ws';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { sessions, shareLinks } from '../src/db/schema.js';
import type { DocSummary } from '../src/docs/docs.service.js';
import { Client, FLOW, closeCode, createDoc, fakeGoogle, guest, signInWithGoogle, startApp, until } from './helpers.js';

let app: CloudApp | undefined;
let dir: string;
const sockets: WebSocket[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-cloud-security-'));
});
afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await app?.close();
  app = undefined;
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const wsUrl = (base: string, docId: string): string => `${base.replace(/^http/, 'ws')}/sync/${docId}`;

/** Opens the room; resolves with the socket, or with "<status> <reason>" when the upgrade is refused. */
function openRoom(base: string, docId: string, headers: Record<string, string>): Promise<WebSocket | string> {
  return new Promise((ok) => {
    const ws = new WebSocket(wsUrl(base, docId), { headers });
    sockets.push(ws);
    ws.on('unexpected-response', (_req, res) => ok(`${res.statusCode} ${res.statusMessage}`));
    ws.on('error', () => undefined);
    ws.on('open', () => ok(ws));
  });
}

async function joined(base: string, docId: string, headers: Record<string, string>): Promise<WebSocket> {
  const ws = await openRoom(base, docId, headers);
  if (typeof ws === 'string') throw new Error(`No se pudo entrar a la sala: ${ws}`);
  return ws;
}

/** A TCP socket past a successful WebSocket upgrade, to write frames no WebSocket client would send. */
function rawRoom(port: number, docId: string, cookie: string): Promise<Socket> {
  return new Promise((ok, fail) => {
    const socket = connect(port, '127.0.0.1', () => {
      socket.write(
        `GET /sync/${docId} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nCookie: ${cookie}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    socket.on('error', () => undefined);
    socket.once('data', (chunk: Buffer) => (chunk.toString('latin1').startsWith('HTTP/1.1 101') ? ok(socket) : fail(new Error(chunk.toString('latin1')))));
  });
}

/** A plain HTTP request with any Host header (fetch does not let tests set it). */
function raw(base: string, path: string, opts: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<{ status: number; body: string; cookies: string[] }> {
  const url = new URL(path, base);
  return new Promise((ok, fail) => {
    const req = request({ host: url.hostname, port: url.port, path: url.pathname, method: opts.method ?? 'GET', headers: opts.headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => ok({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), cookies: res.headers['set-cookie'] ?? [] }));
    });
    req.on('error', fail);
    req.end(opts.body);
  });
}

const linkOf = (c: Client, id: string, role: string): Promise<{ token: string }> => c.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role }, 201);

const alive = async (base: string): Promise<number> => (await fetch(`${base}/api/cloud/config`)).status;

describe('the server stays up', () => {
  it('when a client resets its upgrade socket at any moment', async () => {
    app = await startApp({ mode: 'cloud' });
    const { port } = app;
    for (const wait of [0, 1, 5, 20]) {
      await new Promise<void>((ok) => {
        const socket = connect(port, '127.0.0.1', () => {
          socket.write(`GET /sync/nada HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
          setTimeout(() => {
            socket.resetAndDestroy();
            ok();
          }, wait);
        });
        socket.on('error', () => undefined);
      });
    }
    await new Promise((ok) => setTimeout(ok, 100));
    expect(await alive(app.url)).toBe(200);
  });

  it('when a peer sends a message that does not decode: only that socket closes', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const viewer = new Client(app.url);
    await viewer.json('POST', `/api/cloud/links/${(await linkOf(owner, id, 'view')).token}/open`);
    const bad = await joined(app.url, id, { cookie: viewer.cookie });
    const good = await joined(app.url, id, { cookie: owner.cookie });
    const closed = closeCode(bad);
    bad.send(new Uint8Array([]));
    expect(await closed).toBe(1007);
    expect(good.readyState).toBe(good.OPEN);
    expect(await alive(app.url)).toBe(200);
  });

  it('when a view-only peer sends a broken frame or a message past maxPayload', async () => {
    app = await startApp({ mode: 'cloud', limits: { maxMessageBytes: 64 * 1024 } });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const viewer = new Client(app.url);
    await viewer.json('POST', `/api/cloud/links/${(await linkOf(owner, id, 'view')).token}/open`);
    const good = await joined(app.url, id, { cookie: owner.cookie });

    const invalidOpcode = Buffer.from([0x83, 0x80, 1, 2, 3, 4]);
    const oversized = Buffer.from([0x82, 0xff, 0, 0, 0, 0, 0, 0x10, 0, 0, 1, 2, 3, 4]);
    for (const frame of [invalidOpcode, oversized]) {
      const socket = await rawRoom(app.port, id, viewer.cookie);
      const closed = new Promise((ok) => socket.on('close', ok));
      socket.write(frame);
      await closed;
      expect(await alive(app.url)).toBe(200);
    }
    expect(good.readyState).toBe(good.OPEN);
  });
});

describe('claiming documents', () => {
  it('only the guest who made a document can claim it after signing in with Google', async () => {
    app = await startApp({ mode: 'cloud', google: { clientId: 'id', clientSecret: 's' }, fetch: fakeGoogle });
    const victim = await guest(app.url, 'Víctima');
    const { id } = await createDoc(victim);
    const edit = await linkOf(victim, id, 'edit');

    const mallory = new Client(app.url);
    expect((await signInWithGoogle(mallory, 'mallory')).status).toBe(302);
    expect(await mallory.json('POST', `/api/cloud/links/${edit.token}/open`)).toEqual({ docId: id, role: 'edit' });
    const refused = await mallory.send('POST', `/api/cloud/docs/${id}/claim`);
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'Solo puedes quedarte con documentos que creaste como invitado.' });

    const sneaky = await guest(app.url, 'Otra');
    await sneaky.json('POST', `/api/cloud/links/${edit.token}/open`);
    await signInWithGoogle(sneaky, 'sneaky');
    expect(await sneaky.status('POST', `/api/cloud/docs/${id}/claim`)).toBe(403);
    expect(await victim.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'owner' });

    await signInWithGoogle(victim, 'victima');
    expect(await victim.json<DocSummary>('POST', `/api/cloud/docs/${id}/claim`)).toMatchObject({ role: 'owner', expiresAt: null });
  });

});

describe('losing access', () => {
  it('deleting or expiring a link takes the access away and closes live connections', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const view = await linkOf(owner, id, 'view');
    const edit = await linkOf(owner, id, 'edit');
    const viewer = new Client(app.url);
    await viewer.json('POST', `/api/cloud/links/${view.token}/open`);
    const editor = new Client(app.url);
    await editor.json('POST', `/api/cloud/links/${edit.token}/open`);
    const live = await joined(app.url, id, { cookie: viewer.cookie });
    const editing = await joined(app.url, id, { cookie: editor.cookie });
    const closed = closeCode(live);

    expect(await owner.status('DELETE', `/api/cloud/docs/${id}/links/${view.token}`)).toBe(204);
    expect(await closed).toBe(1008);
    expect(editing.readyState).toBe(editing.OPEN);
    expect(await viewer.status('GET', `/api/cloud/docs/${id}`)).toBe(404);
    expect(await viewer.json<DocSummary[]>('GET', '/api/cloud/docs')).toEqual([]);
    expect(await openRoom(app.url, id, { cookie: viewer.cookie })).toBe('403 Sin permiso');

    await app.db.update(shareLinks).set({ expiresAt: new Date(Date.now() + 100) }).where(eq(shareLinks.token, edit.token));
    await new Promise((ok) => setTimeout(ok, 150));
    expect(await editor.status('PATCH', `/api/cloud/docs/${id}`, { title: 'Mío' })).toBe(404);
    expect(await editor.json<DocSummary[]>('GET', '/api/cloud/docs')).toEqual([]);
    const kicked = closeCode(editing);
    expect(await app.cleanup.enforce()).toBe(1);
    expect(await kicked).toBe(1008);
  });

  it('a session keeps the best of the links it opened: revoking or expiring one leaves the others', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const view = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view', expiresInDays: 7 }, 201);
    const edit = await linkOf(owner, id, 'edit');
    const beto = new Client(app.url);
    expect(await beto.json('POST', `/api/cloud/links/${view.token}/open`)).toEqual({ docId: id, role: 'view' });
    expect(await beto.json('POST', `/api/cloud/links/${edit.token}/open`)).toEqual({ docId: id, role: 'edit' });
    expect(await beto.json('POST', `/api/cloud/links/${view.token}/open`)).toEqual({ docId: id, role: 'edit' });
    expect(await beto.json<DocSummary[]>('GET', '/api/cloud/docs')).toEqual([expect.objectContaining({ id, role: 'edit' })]);
    const editing = await joined(app.url, id, { cookie: beto.cookie });
    const closed = closeCode(editing);
    expect(await owner.status('DELETE', `/api/cloud/docs/${id}/links/${edit.token}`)).toBe(204);
    expect(await closed).toBe(1008);
    expect(await beto.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'view' });
    expect(await openRoom(app.url, id, { cookie: beto.cookie })).toBeInstanceOf(WebSocket);

    const soon = await linkOf(owner, id, 'edit');
    const lasting = await linkOf(owner, id, 'view');
    const cata = new Client(app.url);
    await cata.json('POST', `/api/cloud/links/${soon.token}/open`);
    expect(await cata.json('POST', `/api/cloud/links/${lasting.token}/open`)).toEqual({ docId: id, role: 'edit' });
    await app.db.update(shareLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(shareLinks.token, soon.token));
    expect(await cata.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'view' });
  });

  it('in local mode opening a link answers the role the session really has', async () => {
    app = await startApp({ mode: 'local' });
    const owner = new Client(app.url);
    await owner.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
    const { id } = await createDoc(owner);
    const { token } = await linkOf(owner, id, 'view');
    const visitor = new Client(app.url);
    expect(await visitor.json('POST', `/api/cloud/links/${token}/open`)).toEqual({ docId: id, role: 'edit' });
    expect(await visitor.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'edit' });
  });

  it('logging out and revoking a token close their live connections', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const { id: tokenId, token } = await owner.json<{ id: string; token: string }>('POST', '/api/cloud/tokens', { name: 'CI' }, 201);
    const viaToken = await joined(app.url, id, { authorization: `Bearer ${token}` });
    const viaCookie = await joined(app.url, id, { cookie: owner.cookie });
    const tokenClosed = closeCode(viaToken);
    expect(await owner.status('DELETE', `/api/cloud/tokens/${tokenId}`)).toBe(204);
    expect(await tokenClosed).toBe(1008);
    expect(viaCookie.readyState).toBe(viaCookie.OPEN);
    const cookieClosed = closeCode(viaCookie);
    expect(await owner.status('POST', '/api/cloud/auth/logout')).toBe(204);
    expect(await cookieClosed).toBe(1008);
  });
});

describe('limits', () => {
  it('closes sockets that send too much, too fast, or grow the document past its cap', async () => {
    app = await startApp({ mode: 'cloud', limits: { maxMessageBytes: 64 * 1024, messagesPerSecond: 5 } });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const big = await joined(app.url, id, { cookie: owner.cookie });
    const bigClosed = closeCode(big);
    big.send(new Uint8Array(100 * 1024));
    expect(await bigClosed).toBe(1009);

    const chatty = await joined(app.url, id, { cookie: owner.cookie });
    const chattyClosed = closeCode(chatty);
    const stateRequest = new Uint8Array([0, 0, 1, 0]);
    for (let i = 0; i < 30; i++) chatty.send(stateRequest);
    expect(await chattyClosed).toBe(1008);
    expect(await alive(app.url)).toBe(200);
  });

  it('guests made by opening links count against the guest login limit', async () => {
    app = await startApp({ mode: 'cloud', limits: { guestLoginsPerMinute: 2 } });
    const owner = new Client(app.url);
    const create = await owner.send('POST', '/api/cloud/auth/guest', { name: 'Ana' });
    expect(create.status).toBe(200);
    const { id } = await createDoc(owner);
    const { token } = await linkOf(owner, id, 'view');
    expect(await new Client(app.url).status('POST', `/api/cloud/links/${token}/open`)).toBe(200);
    expect(await new Client(app.url).status('POST', `/api/cloud/links/${token}/open`)).toBe(429);
  });

  it('limits guest logins per IP and documents per guest; old guests are purged', async () => {
    app = await startApp({ mode: 'cloud', limits: { guestLoginsPerMinute: 2, guestDocs: 2 } });
    const ana = await guest(app.url, 'Ana');
    await guest(app.url, 'Beto');
    const third = await new Client(app.url).send('POST', '/api/cloud/auth/guest', {});
    expect(third.status).toBe(429);
    expect(await third.json()).toEqual({ error: 'Demasiadas solicitudes seguidas; espera un minuto y vuelve a intentarlo.' });
    await createDoc(ana);
    await createDoc(ana);
    const res = await ana.send('POST', '/api/cloud/docs', { title: 'x', format: 'json', content: FLOW });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'Un invitado puede tener hasta 2 documentos: borra alguno o entra con Google.' });
  });

  it('an oversized or broken body is a 4xx in Spanish', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = await guest(app.url, 'Ana');
    const big = await c.send('POST', '/api/cloud/docs', { title: 'x', format: 'json', content: { blob: 'x'.repeat(6 * 1024 * 1024) } });
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({ error: 'El cuerpo supera 5 MB.' });
    const broken = await raw(app.url, '/api/cloud/docs', { method: 'POST', headers: { cookie: c.cookie, 'content-type': 'application/json' }, body: '{"title":' });
    expect(broken.status).toBe(400);
    expect(JSON.parse(broken.body)).toEqual({ error: 'El cuerpo no es JSON válido.' });
  });
});

describe('Spanish errors', () => {
  it('validation, non-JSON bodies, unknown routes and broken cookies answer in Spanish without a 500', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = await guest(app.url, 'Ana');
    const { id } = await createDoc(c);
    const bad = await c.send('POST', `/api/cloud/docs/${id}/links`, { role: 'view', expiresInDays: '3' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'expiresInDays: Entrada inválida: se esperaba número, recibido texto' });
    const text = await raw(app.url, '/api/cloud/tokens', { method: 'POST', headers: { cookie: c.cookie, 'content-type': 'text/plain' }, body: 'CI' });
    expect([text.status, JSON.parse(text.body)]).toEqual([415, { error: 'El cuerpo debe ser JSON.' }]);
    const none = await raw(app.url, '/api/files');
    expect([none.status, JSON.parse(none.body)]).toEqual([404, { error: 'Ruta no encontrada.' }]);
    const broken = await raw(app.url, '/api/cloud/me', { headers: { cookie: 'oak_session=%E0%A4%A' } });
    expect(broken.status).toBe(401);
    expect(await openRoom(app.url, id, { cookie: 'oak_session=%E0%A4%A' })).toBe('401 No autorizado');
  });
});

describe('documents and exports', () => {
  it('a new document must be a diagram or pages, in any format', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = await guest(app.url, 'Ana');
    const paged = { type: 'pages', pages: [{ id: 'one', name: 'One', diagram: { type: 'flow', nodes: [{ id: 'a' }], edges: [] } }] };
    const pagesAsOak = await c.send('POST', '/api/cloud/docs', { title: 'x', format: 'oak', content: paged });
    expect(pagesAsOak.status).toBe(201);
    expect(await c.status('POST', '/api/cloud/docs', { title: 'x', format: 'json', content: {} })).toBe(400);
    expect(await c.status('POST', '/api/cloud/docs', { title: 'x', format: 'json', content: { slides: [] } })).toBe(400);
    const sneaky = await c.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'x', format: 'json', content: JSON.parse('{"type":"flow","nodes":[],"__proto__":{"slides":[]}}') }, 201);
    expect(await c.json(`GET`, `/api/cloud/docs/${sneaky.id}/export?format=json`)).toEqual({ type: 'flow', nodes: [] });
    const { id } = await c.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Charla', format: 'json', content: { type: 'pages', pages: [] } }, 201);
    expect(await c.status('GET', `/api/cloud/docs/${id}/export?format=json`)).toBe(200);
  });
});

describe('Host and Origin', () => {
  it('a local server answers only under local names and IP addresses', async () => {
    app = await startApp({ mode: 'local' });
    const { port } = app;
    expect((await raw(app.url, '/api/cloud/config', { headers: { host: `attacker.example:${port}` } })).status).toBe(421);
    const login = await raw(app.url, '/api/cloud/auth/local', { method: 'POST', headers: { host: `attacker.example:${port}`, 'content-type': 'application/json' }, body: '{"name":"Ana"}' });
    expect(login.status).toBe(421);
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, `192.168.1.20:${port}`, 'panel.localhost']) {
      expect((await raw(app.url, '/api/cloud/config', { headers: { host } })).status).toBe(200);
    }
    const c = new Client(app.url);
    await c.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
    const { id } = await createDoc(c);
    expect(await openRoom(app.url, id, { cookie: c.cookie, host: `attacker.example:${port}` })).toBe('421 Host no permitido');
  });

  it('cookie requests that change things must come from the server origin', async () => {
    app = await startApp({ mode: 'cloud', publicUrl: 'https://diagramas.example.com' });
    const c = await guest(app.url, 'Ana');
    const post = (origin: string, extra: Record<string, string> = {}) =>
      raw(app?.url ?? '', '/api/cloud/docs', { method: 'POST', headers: { cookie: c.cookie, origin, 'content-type': 'application/json', ...extra }, body: JSON.stringify({ title: 'x', format: 'json', content: FLOW }) });
    const evil = await post('https://evil.example');
    expect(evil.status).toBe(403);
    expect(JSON.parse(evil.body)).toEqual({ error: 'Origen no permitido.' });
    expect((await post(app.url)).status).toBe(201);
    expect((await post('https://diagramas.example.com')).status).toBe(201);
    const { token } = await c.json<{ token: string }>('POST', '/api/cloud/tokens', { name: 'CI' }, 201);
    expect((await raw(app.url, '/api/cloud/docs', { method: 'POST', headers: { authorization: `Bearer ${token}`, origin: 'https://evil.example', 'content-type': 'application/json' }, body: JSON.stringify({ title: 'x', format: 'json', content: FLOW }) })).status).toBe(201);

    const { id } = await createDoc(c);
    expect(await openRoom(app.url, id, { cookie: c.cookie, origin: 'https://evil.example' })).toBe('403 Sin permiso');
    expect(await openRoom(app.url, id, { cookie: c.cookie, origin: app.url })).toBeInstanceOf(WebSocket);
    for (const query of ['?token=', '?token', '?token=&token=x', `?token=${token}`]) {
      expect(await openRoom(app.url, `${id}${query}`, { cookie: c.cookie, origin: 'https://evil.example' })).toBe('403 Sin permiso');
      expect(await openRoom(app.url, `${id}${query}`, { cookie: c.cookie, origin: app.url })).toBeInstanceOf(WebSocket);
      expect(await openRoom(app.url, `${id}${query}`, { origin: app.url })).toBe('401 No autorizado');
    }
  });

  it('a local login from another machine cannot take a name already in use', async () => {
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((a) => a?.family === 'IPv4' && !a.internal)?.address;
    if (!lan) return;
    app = await startApp({ mode: 'local', host: '0.0.0.0' });
    const local = new Client(app.url);
    await local.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
    const remote = new Client(`http://${lan}:${app.port}`);
    const taken = await remote.send('POST', '/api/cloud/auth/local', { name: 'Ana' });
    expect([taken.status, await taken.json()]).toEqual([409, { error: 'Ese nombre ya está en uso en este servidor; elige otro.' }]);
    expect(await remote.status('POST', '/api/cloud/auth/local', { name: 'Beto' })).toBe(200);
    expect(await new Client(app.url).status('POST', '/api/cloud/auth/local', { name: 'Ana' })).toBe(200);
  });
});

describe('the web framework', () => {
  const json = { 'content-type': 'application/json' };

  it('checks the origin of a change also when its path is percent-encoded', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const body = JSON.stringify({ title: 'X', format: 'json', content: FLOW });
    for (const path of ['/api/cloud/docs', '/api/clou%64/docs', '/%61pi/cloud/docs', '/api/cloud/docs/']) {
      const res = await raw(app.url, path, { method: 'POST', headers: { ...json, cookie: owner.cookie, origin: 'https://evil.example' }, body });
      expect([path, res.status]).toEqual([path, 403]);
    }
    expect((await raw(app.url, '/api/cloud/event%73', { headers: { cookie: owner.cookie, origin: 'https://evil.example' } })).status).toBe(403);
    expect(await owner.json<DocSummary[]>('GET', '/api/cloud/docs')).toEqual([]);
  });

  it('reads JSON bodies over 1 MB and refuses the ones over 5 MB, broken or of another type', async () => {
    app = await startApp({ mode: 'cloud' });
    const enter = (body: string, headers: Record<string, string> = json): Promise<number> =>
      raw(app?.url ?? '', '/api/cloud/auth/guest', { method: 'POST', headers: { ...headers, 'content-length': String(Buffer.byteLength(body)) }, body }).then((r) => r.status);
    expect(await enter(JSON.stringify({ name: 'Ana', extra: 'x'.repeat(2 * 1024 * 1024) }))).toBe(200);
    expect(await enter(JSON.stringify({ name: 'x'.repeat(6 * 1024 * 1024) }))).toBe(413);
    expect(await enter('{')).toBe(400);
    expect(await enter('name=Ana', { 'content-type': 'application/x-www-form-urlencoded' })).toBe(415);
    expect(await enter('', { 'content-type': 'text/plain' })).toBe(200);
  });

  it('counts proxy hops: an address that the visitor adds in front of the proxy does not count', async () => {
    app = await startApp({ mode: 'cloud', trustProxy: 1, limits: { guestLoginsPerMinute: 1 } });
    const enter = (forwarded: string): Promise<number> =>
      raw(app?.url ?? '', '/api/cloud/auth/guest', { method: 'POST', headers: { ...json, 'x-forwarded-for': forwarded }, body: '{}' }).then((r) => r.status);
    expect([await enter('198.51.100.1, 203.0.113.9'), await enter('198.51.100.2, 203.0.113.9'), await enter('203.0.113.10')]).toEqual([200, 429, 200]);
  });

  it('keeps the sign-in cookies for ten minutes', async () => {
    app = await startApp({ mode: 'cloud', google: { clientId: 'id', clientSecret: 'secret' } });
    const { status, cookies } = await raw(app.url, '/api/cloud/auth/google');
    expect(status).toBe(302);
    expect(cookies).toHaveLength(2);
    for (const cookie of cookies) expect(cookie).toMatch(/Max-Age=600;.*HttpOnly/);
  });
});

describe('sessions', () => {
  it('stores only the hash of the cookie token and ignores X-Forwarded-* unless trustProxy is set', async () => {
    app = await startApp({ mode: 'cloud' });
    const login = await raw(app.url, '/api/cloud/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' }, body: '{}' });
    const cookie = login.cookies[0] ?? '';
    expect(cookie).not.toMatch(/Secure/i);
    const token = /^oak_session=([^;]+)/.exec(cookie)?.[1] ?? '';
    const stored = await app.db.select({ token: sessions.token }).from(sessions);
    expect(stored.map((s) => s.token)).toEqual([createHash('sha256').update(token).digest('hex')]);
    await app.close();

    app = await startApp({ mode: 'cloud', trustProxy: true });
    const proxied = await raw(app.url, '/api/cloud/auth/guest', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https' }, body: '{}' });
    expect(proxied.cookies[0]).toMatch(/Secure/i);
  });

  it('counts the limits by the IP the CDN sends, and only with trustProxy', async () => {
    const enter = (ip: string): Promise<number> =>
      fetch(`${app?.url ?? ''}/api/cloud/auth/guest`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip }, body: '{}' }).then((r) => r.status);
    const cdn = { mode: 'cloud', clientIpHeader: 'CF-Connecting-IP', limits: { guestLoginsPerMinute: 1 } } as const;
    app = await startApp({ ...cdn, trustProxy: 1 });
    expect([await enter('203.0.113.1'), await enter('203.0.113.2'), await enter('203.0.113.1')]).toEqual([200, 200, 429]);
    await app.close();

    app = await startApp(cdn);
    expect([await enter('203.0.113.1'), await enter('203.0.113.2')]).toEqual([200, 429]);
  });

  it('counts an IPv6 home as one, whatever address of it comes, and an IPv4 address in either form', async () => {
    app = await startApp({ mode: 'cloud', trustProxy: 1, limits: { guestLoginsPerMinute: 1 } });
    const enter = (ip: string): Promise<number> =>
      fetch(`${app?.url ?? ''}/api/cloud/auth/guest`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': ip }, body: '{}' }).then((r) => r.status);
    expect([await enter('2001:db8:1:2::1'), await enter('2001:db8:1:2:ffff::9'), await enter('2001:db8:1:3::1')]).toEqual([200, 429, 200]);
    expect([await enter('203.0.113.1'), await enter('::ffff:203.0.113.1'), await enter('::ffff:203.0.113.2')]).toEqual([200, 429, 200]);
  });

  it('sessions saved with plain tokens by an older version keep working after the upgrade', async () => {
    const dataDir = join(dir, 'migrate');
    app = await startApp({ mode: 'cloud', dataDir });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const visitor = new Client(app.url);
    await visitor.json('POST', `/api/cloud/links/${(await linkOf(owner, id, 'view')).token}/open`);
    for (const c of [owner, visitor]) {
      const plain = /oak_session=([^;]+)/.exec(c.cookie)?.[1] ?? '';
      const hashed = createHash('sha256').update(plain).digest('hex');
      await app.db.execute(sql`insert into sessions (token, user_id, created_at, expires_at) select ${plain}, user_id, created_at, expires_at from sessions where token = ${hashed}`);
      await app.db.execute(sql`update session_access set token = ${plain} where token = ${hashed}`);
      await app.db.execute(sql`delete from sessions where token = ${hashed}`);
    }
    await app.close();

    app = await startApp({ mode: 'cloud', dataDir });
    const rows = await app.db.select({ token: sessions.token }).from(sessions);
    expect(rows.every((r) => r.token.length === 64)).toBe(true);
    expect(await owner.at(app.url).json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'owner' });
    expect(await visitor.at(app.url).json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'view' });
  });
});

describe('guards wait for the room before joining', () => {
  it('a live socket of a deleted document closes', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const ws = await joined(app.url, id, { cookie: owner.cookie });
    const closed = closeCode(ws);
    expect(await owner.status('DELETE', `/api/cloud/docs/${id}`)).toBe(204);
    expect(await closed).toBe(1000);
    await until(() => app?.rooms.openRooms === 0);
  });
});
