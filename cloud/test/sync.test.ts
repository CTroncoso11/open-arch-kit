import { mkdtemp, rm } from 'node:fs/promises';
import { connect as connectTcp } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { WebsocketProvider } from 'y-websocket';
import * as Y from 'yjs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../../src/sync/index.js';
import type { CloudApp } from '../src/app.js';
import { docSnapshots, docUpdates } from '../src/db/schema.js';
import { yjsSync } from '../src/sync/ydoc.js';
import type { Me } from '../src/auth/sessions.service.js';
import { MAX_BUFFERED_BYTES } from '../src/sync/relay.js';
import { Client, closeCode, createDoc, FLOW, guest, joinRoom, startApp, until } from './helpers.js';

let dir: string;
let app: CloudApp | undefined;
const providers: WebsocketProvider[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-cloud-sync-'));
});
afterEach(async () => {
  for (const p of providers.splice(0)) p.destroy();
  await app?.close();
  app = undefined;
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A 'ws' WebSocket that sends the session cookie, as a browser would. */
const withCookie = (cookie: string): typeof globalThis.WebSocket =>
  class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols, { headers: { cookie } });
    }
  } as unknown as typeof globalThis.WebSocket;

async function connect(base: string, docId: string, cookie: string): Promise<{ doc: Y.Doc; provider: WebsocketProvider }> {
  const doc = new Y.Doc();
  const provider = new WebsocketProvider(base.replace(/^http/, 'ws') + '/sync', docId, doc, { WebSocketPolyfill: withCookie(cookie), disableBc: true });
  providers.push(provider);
  await new Promise<void>((ok) => {
    if (provider.synced) return ok();
    provider.on('sync', (synced: boolean) => synced && ok());
  });
  return { doc, provider };
}

const relabel = (content: JsonObject, id: string, label: string): JsonObject => {
  const nodes = Array.isArray(content.nodes) ? content.nodes : [];
  return { ...content, nodes: nodes.map((n) => (typeof n === 'object' && n !== null && !Array.isArray(n) && n.id === id ? { ...n, label } : n)) };
};

const labels = (doc: Y.Doc): string[] => {
  const nodes = yjsSync.readDoc(doc).nodes;
  return Array.isArray(nodes) ? nodes.map((n) => (typeof n === 'object' && n !== null && !Array.isArray(n) ? String(n.label) : '')) : [];
};

const stored = (doc: Y.Doc): Promise<void> => until(() => doc.getMap('doc').size > 0);

describe('live sync', () => {
  it('two editors converge, read-only peers cannot change the doc, and the state survives a restart', async () => {
    const dataDir = join(dir, 'data');
    app = await startApp({ mode: 'cloud', dataDir, compactEvery: 3, flushEvery: 1 });
    const owner = new Client(app.url);
    await owner.json('POST', '/api/cloud/auth/guest', { name: 'Ana' });
    const { id } = await owner.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Pedido', format: 'json', content: FLOW }, 201);
    const edit = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'edit' }, 201);
    const view = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view' }, 201);
    const editor = new Client(app.url);
    await editor.json('POST', `/api/cloud/links/${edit.token}/open`);
    const viewer = new Client(app.url);
    await viewer.json('POST', `/api/cloud/links/${view.token}/open`);

    const a = await connect(app.url, id, owner.cookie);
    const b = await connect(app.url, id, editor.cookie);
    const v = await connect(app.url, id, viewer.cookie);
    await Promise.all([stored(a.doc), stored(b.doc), stored(v.doc)]);
    expect(yjsSync.readDoc(a.doc)).toEqual(FLOW);
    expect(a.doc.getMap('meta').get('title')).toBe('Pedido');

    yjsSync.setDoc(a.doc, relabel(yjsSync.readDoc(a.doc), 'a', 'Recibir (Ana)'));
    yjsSync.setDoc(b.doc, relabel(yjsSync.readDoc(b.doc), 'c', 'Entregar (Beto)'));
    const want = ['Recibir (Ana)', 'Procesar', 'Entregar (Beto)'];
    await until(() => [a, b, v].every((p) => labels(p.doc).join() === want.join()));

    yjsSync.setDoc(v.doc, relabel(yjsSync.readDoc(v.doc), 'b', 'Hackeado'));
    await new Promise((ok) => setTimeout(ok, 300));
    yjsSync.setDoc(a.doc, relabel(yjsSync.readDoc(a.doc), 'a', 'Recibir (Ana 2)'));
    const after = ['Recibir (Ana 2)', 'Procesar', 'Entregar (Beto)'];
    await until(() => labels(b.doc).join() === after.join());
    const exported = await owner.json<JsonObject>('GET', `/api/cloud/docs/${id}/export?format=json`);
    expect(labels(yjsSync.docFromJson(exported) as Y.Doc)).toEqual(after);

    const viewerMe = await viewer.json<Me>('GET', '/api/cloud/me');
    let awareness = false;
    b.provider.awareness.on('change', () => {
      const states = [...b.provider.awareness.getStates().values()];
      awareness ||= states.some((s) => s.user?.id === viewerMe.id && s.user?.name === viewerMe.name && s.user?.color === '#f00');
    });
    v.provider.awareness.setLocalStateField('user', { id: 'agent', name: 'Claude', color: '#f00' });
    await until(() => awareness);

    for (const p of providers.splice(0)) p.destroy();
    await until(() => app?.rooms.openRooms === 0);
    const updates = await app.db.select({ seq: docUpdates.seq }).from(docUpdates).where(eq(docUpdates.docId, id));
    const snapshots = await app.db.select({ upto: docSnapshots.uptoSeq }).from(docSnapshots).where(eq(docSnapshots.docId, id));
    expect(snapshots.length).toBe(1);
    expect(snapshots[0]?.upto).toBeGreaterThan(0);
    expect(updates.every((u) => u.seq > (snapshots[0]?.upto ?? 0))).toBe(true);
    await app.close();

    app = await startApp({ mode: 'cloud', dataDir });
    const again = await connect(app.url, id, owner.cookie);
    await stored(again.doc);
    expect(labels(again.doc)).toEqual(after);
  });

  it('a connection that stops reading holds back a bounded amount, and gets everything once it reads again', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const fast = await connect(app.url, id, owner.cookie);
    const slow = await connect(app.url, id, owner.cookie);
    const socket = slow.provider.ws as unknown as WebSocket;
    socket.pause();
    const room = await app.rooms.open(id);
    const held = (): number => Math.max(...[...room.peers.keys()].map((p) => p.buffered));
    const chunk = 'x'.repeat(200_000);
    let most = 0;
    for (let i = 0; i < 150; i++) {
      fast.doc.getMap('meta').set('big', `${i}${chunk}`);
      await new Promise((ok) => setTimeout(ok, 15));
      most = Math.max(most, held());
    }
    expect(most).toBeGreaterThan(MAX_BUFFERED_BYTES);
    expect(most).toBeLessThan(4 * MAX_BUFFERED_BYTES);
    socket.resume();
    await until(() => String(slow.doc.getMap('meta').get('big')).startsWith('149x'));
  }, 20_000);

  it('closes with 1013 the person a full document has no place for', async () => {
    app = await startApp({ mode: 'cloud', limits: { peersPerDoc: 1 } });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const first = await joinRoom(app.url, id, { cookie: owner.cookie });
    const second = await joinRoom(app.url, id, { cookie: owner.cookie });
    if (typeof first === 'string' || typeof second === 'string') throw new Error('refused');
    expect(await closeCode(second)).toBe(1013);
    expect(first.readyState).toBe(first.OPEN);
    first.close();
  });

  it('refuses connections without session or access', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = new Client(app.url);
    await owner.json('POST', '/api/cloud/auth/guest', {});
    const { id } = await owner.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'x', format: 'json', content: FLOW }, 201);
    const stranger = new Client(app.url);
    await stranger.json('POST', '/api/cloud/auth/guest', {});
    const statusOf = (cookie: string, path: string): Promise<string> =>
      new Promise((ok) => {
        const ws = new WebSocket(app?.url.replace(/^http/, 'ws') + path, { headers: { cookie } });
        ws.on('unexpected-response', (_req, res) => ok(`${res.statusCode} ${res.statusMessage}`));
        ws.on('open', () => {
          ws.close();
          ok('101');
        });
      });
    expect(await statusOf('', `/sync/${id}`)).toBe('401 No autorizado');
    expect(await statusOf(stranger.cookie, `/sync/${id}`)).toBe('403 Sin permiso');
    expect(await statusOf(owner.cookie, '/otra/cosa')).toBe('404 No encontrado');
    expect(await statusOf(owner.cookie, `/sync/${id}`)).toBe('101');
    const { port } = new URL(app.url);
    const answer = await new Promise<string>((ok) => {
      const socket = connectTcp(Number(port), '127.0.0.1', () => socket.write('GET //[ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'));
      socket.once('data', (chunk: Buffer) => ok(chunk.toString('latin1')));
      socket.once('close', () => ok('closed'));
    });
    expect(answer).toContain('404');
    expect(await statusOf(owner.cookie, `/sync/${id}`)).toBe('101');
  });
});
