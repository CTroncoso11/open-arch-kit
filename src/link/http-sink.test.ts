import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { DOC_META, jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { HttpSink } from './http-sink.js';
import { runLink } from './run.js';

const sync = jsonSync(Y);
const SESSION = 'sess-1';
const TOKEN = 'tok-1';
const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const USER = { id: 'link', name: 'Conector · demo', color: '#2f6db5' };

interface Room {
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Set<WebSocket>;
  title: string;
}

/** A tiny stand-in for the cloud server: the REST routes the connector uses and y-websocket rooms. */
class FakeServer {
  readonly rooms = new Map<string, Room>();
  readonly logins: string[] = [];
  readonly authSeen: string[] = [];
  readonly peers: JsonObject[] = [];
  private server: Server | undefined;
  private readonly wss = new WebSocketServer({ noServer: true });
  url = '';

  async start(): Promise<void> {
    const server = createServer((req, res) => void this.handle(req, res));
    server.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://x');
      const id = decodeURIComponent(url.pathname.replace(/^\/sync\//, ''));
      const room = this.rooms.get(id);
      if (!room || !this.authorized(req, url.searchParams.get('token'))) {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.join(room, ws));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    this.server = server;
    this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    for (const room of this.rooms.values()) for (const ws of room.conns) ws.terminate();
    await new Promise<void>((done) => this.server?.close(() => done()));
  }

  private authorized(req: IncomingMessage, queryToken: string | null): boolean {
    const auth = req.headers.authorization ?? '';
    this.authSeen.push(auth || (req.headers.cookie ?? ''));
    return auth === `Bearer ${TOKEN}` || queryToken === TOKEN || (req.headers.cookie ?? '').includes(`oak_session=${SESSION}`);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body: unknown = chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined;
    const send = (status: number, data: unknown, headers: Record<string, string> = {}): void => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(data));
    };
    const isObj = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
    if (req.method === 'POST' && req.url === '/api/cloud/auth/local') {
      this.logins.push(isObj(body) && typeof body.name === 'string' ? body.name : '');
      return send(200, { id: 'u1' }, { 'set-cookie': `oak_session=${SESSION}; HttpOnly; Path=/` });
    }
    if (!this.authorized(req, null)) return send(401, { error: 'no' });
    if (req.method === 'GET' && req.url === '/api/cloud/docs') {
      return send(
        200,
        [...this.rooms].map(([id, r]) => ({ id, title: r.title, format: 'json', kind: null, updatedAt: '2026-12-17T00:00:00Z', expiresAt: null, role: 'owner' })),
      );
    }
    if (req.method === 'POST' && req.url === '/api/cloud/docs' && isObj(body) && isObj(body.content) && typeof body.title === 'string') {
      const id = `d${this.rooms.size + 1}`;
      const doc = new Y.Doc();
      sync.setDoc(doc, body.content);
      doc.getMap(DOC_META).set('title', body.title);
      this.rooms.set(id, { doc, awareness: new awarenessProtocol.Awareness(doc), conns: new Set(), title: body.title });
      return send(201, { id });
    }
    const patched = /^\/api\/cloud\/docs\/([^/]+)$/.exec(req.url ?? '')?.[1];
    if (req.method === 'PATCH' && patched && isObj(body) && typeof body.title === 'string') {
      const room = this.room(decodeURIComponent(patched));
      room.title = body.title;
      room.doc.getMap(DOC_META).set('title', body.title);
      return send(200, { id: patched, title: body.title });
    }
    send(404, { error: 'ruta' });
  }

  private join(room: Room, ws: WebSocket): void {
    room.conns.add(ws);
    const clients = new Set<number>();
    const broadcast = (data: Uint8Array): void => room.conns.forEach((c) => c.send(data));
    const onUpdate = (update: Uint8Array): void => {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MESSAGE_SYNC);
      syncProtocol.writeUpdate(enc, update);
      broadcast(encoding.toUint8Array(enc));
    };
    room.doc.on('update', onUpdate);
    ws.on('message', (raw: Buffer) => {
      const dec = decoding.createDecoder(new Uint8Array(raw));
      const type = decoding.readVarUint(dec);
      if (type === MESSAGE_SYNC) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MESSAGE_SYNC);
        syncProtocol.readSyncMessage(dec, enc, room.doc, ws);
        if (encoding.length(enc) > 1) ws.send(encoding.toUint8Array(enc));
      } else if (type === MESSAGE_AWARENESS) {
        const update = decoding.readVarUint8Array(dec);
        const read = decoding.createDecoder(update);
        for (let i = decoding.readVarUint(read); i > 0; i--) {
          clients.add(decoding.readVarUint(read));
          decoding.readVarUint(read);
          const state: unknown = JSON.parse(decoding.readVarString(read));
          if (state !== null && typeof state === 'object' && !Array.isArray(state)) this.peers.push(state as JsonObject);
        }
        awarenessProtocol.applyAwarenessUpdate(room.awareness, update, ws);
      }
    });
    ws.on('close', () => {
      room.conns.delete(ws);
      room.doc.off('update', onUpdate);
      awarenessProtocol.removeAwarenessStates(room.awareness, [...clients], null);
    });
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(enc, room.doc);
    ws.send(encoding.toUint8Array(enc));
  }

  room(id: string): Room {
    const room = this.rooms.get(id);
    if (!room) throw new Error(`sin sala ${id}`);
    return room;
  }
}

const SPEC: JsonObject = { type: 'class', title: 'demo', classes: [{ id: 'A', attributes: [], methods: [] }], relations: [] };

let server: FakeServer;
beforeEach(async () => {
  server = new FakeServer();
  await server.start();
});
afterEach(async () => {
  await server.stop();
});

describe('HttpSink', () => {
  it('logs in by name in local mode, creates, lists, applies over the room and reads back', async () => {
    const sink = new HttpSink({ url: server.url, user: USER, timeoutMs: 5000 });
    const id = await sink.create('demo · Clases', 'json', SPEC);
    expect(await sink.list()).toEqual([{ id, title: 'demo · Clases', format: 'json', kind: null, updatedAt: '2026-12-17T00:00:00Z' }]);
    expect(server.logins).toEqual(['Conector · demo']);

    const room = server.room(id);
    room.doc.transact(() => room.doc.getMap('doc').set('positions', { A: { x: 1, y: 2 } }), 'browser');
    await sink.apply(id, (current) => ({ ...current, title: 'nuevo' }), { source: { repo: 'demo', commit: 'abc', at: '2026-12-17T00:00:00Z' } });

    expect(sync.readDoc(room.doc)).toMatchObject({ title: 'nuevo', positions: { A: { x: 1, y: 2 } }, classes: [{ id: 'A' }] });
    expect(room.doc.getMap(DOC_META).toJSON()).toMatchObject({ title: 'demo · Clases', source: { repo: 'demo', commit: 'abc' } });
    expect(server.peers).toContainEqual({ user: USER });
    expect(await sink.read(id)).toMatchObject({ title: 'nuevo' });
    await expect.poll(() => room.conns.size).toBe(0);
    await sink.close();
  });

  it('uses the Bearer token for REST and the room, without logging in', async () => {
    const sink = new HttpSink({ url: server.url, token: TOKEN, user: USER, timeoutMs: 5000 });
    const id = await sink.create('t', 'json', SPEC);
    await sink.apply(id, SPEC);
    await sink.rename(id, 't · obsoleto');
    expect(server.room(id).title).toBe('t · obsoleto');
    expect(server.logins).toEqual([]);
    expect(server.authSeen.every((a) => a === `Bearer ${TOKEN}`)).toBe(true);
  });

  it('fails with a clear message when the room refuses the connection', async () => {
    const sink = new HttpSink({ url: server.url, user: USER, timeoutMs: 2000 });
    await expect(sink.read('nope')).rejects.toThrow(/documento nope|No se pudo conectar/);
  });
});

describe('runLink against the server', () => {
  let repo: string;
  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'oak-link-http-'));
    await mkdir(join(repo, 'src'), { recursive: true });
    await writeFile(join(repo, 'package.json'), JSON.stringify({ name: 'demo' }));
    await writeFile(join(repo, 'src', 'a.ts'), 'export class A { b?: B; }\nexport class B {}\n');
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it('creates both documents, then updates them in place', async () => {
    const first = await runLink({ repo, to: server.url, log: () => undefined });
    expect(first.docs.map((d) => d.created)).toEqual([true, true]);
    const second = await runLink({ repo, to: server.url, log: () => undefined });
    expect(second.docs.map((d) => [d.id, d.created])).toEqual(first.docs.map((d) => [d.id, false]));
    expect(server.rooms.size).toBe(2);
    const classes = sync.readDoc(server.room(first.docs[1]?.id ?? '').doc);
    expect(classes).toMatchObject({ type: 'class', relations: [{ from: 'A', to: 'B', kind: 'association' }] });
  });

  it('with propose, writes the proposal into the room settings as the connector and leaves the diagram alone', async () => {
    const first = await runLink({ repo, to: server.url, log: () => undefined, only: 'classes' });
    const room = server.room(first.docs[0]?.id ?? '');
    const before = sync.readDoc(room.doc);
    await writeFile(join(repo, 'src', 'c.ts'), 'export class C {}\n');
    const second = await runLink({ repo, to: server.url, log: () => undefined, only: 'classes', propose: true });
    expect(second.docs[0]?.proposed).toBeGreaterThan(0);
    expect(sync.readDoc(room.doc)).toEqual(before);
    const proposal: unknown = room.doc.getMap(DOC_META).get('proposal');
    expect(proposal).toMatchObject({ source: { repo: basename(repo) }, content: { type: 'class' } });
    expect(JSON.stringify(proposal)).toContain('"C"');
    expect(server.peers).toContainEqual({ user: expect.objectContaining({ id: 'link' }) });
  });
});
