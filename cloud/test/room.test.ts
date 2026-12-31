import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import { DOC_ROOT, type JsonObject } from '../../src/sync/index.js';
import { pointMessage, readSamples } from '../../src/cursors.js';
import type { LinkRole } from '../src/db/schema.js';
import { CLOSE, MESSAGE_AUTH, MESSAGE_AWARENESS, MESSAGE_STORED, MESSAGE_SYNC } from '../../src/sync/protocol.js';
import type { NewVersion, StoredSince } from '../src/sync/doc-store.js';
import { MAX_BUFFERED_BYTES } from '../src/sync/relay.js';
import { Room, type PeerInfo, type PeerSocket, type RoomOptions, type RoomStore } from '../src/sync/room.js';
import { yjsSync } from '../src/sync/ydoc.js';
import { FLOW } from './helpers.js';

interface Appended {
  seq: number;
  update: Uint8Array;
  userId: string | null;
  touch: boolean;
}

class FakeStore implements RoomStore {
  readonly appended: Appended[] = [];
  readonly compacted: number[] = [];
  readonly versions: NewVersion[] = [];
  readonly kinds: string[] = [];
  touched = 0;
  failures = 0;

  async append(_docId: string, update: Uint8Array, userId: string | null, touch: boolean): Promise<number> {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error('la base no responde');
    }
    const seq = (this.appended.at(-1)?.seq ?? 0) + 1;
    this.appended.push({ seq, update, userId, touch });
    return seq;
  }

  async compact(_docId: string, uptoSeq: number): Promise<boolean> {
    this.compacted.push(uptoSeq);
    return true;
  }

  async since(_docId: string, seq: number): Promise<StoredSince> {
    const after = this.appended.filter((a) => a.seq > seq);
    return { updates: after.map((a) => a.update), seq: after.at(-1)?.seq ?? seq };
  }

  async saveVersion(v: NewVersion): Promise<string> {
    this.versions.push(v);
    return `v${this.versions.length}`;
  }

  async setKind(_docId: string, kind: string): Promise<void> {
    this.kinds.push(kind);
  }

  async touch(): Promise<void> {
    this.touched += 1;
  }
}

class FakeSocket implements PeerSocket {
  readonly buffered = 0;
  readonly sent: Uint8Array[] = [];
  closed: number | undefined;

  send(message: Uint8Array): void {
    this.sent.push(message);
  }

  close(code = 1000): void {
    this.closed = code;
  }
}

function makeRoom(opts: Partial<RoomOptions> = {}, content: JsonObject = FLOW): { room: Room; store: FakeStore } {
  const store = new FakeStore();
  const doc = new Y.Doc();
  yjsSync.setDoc(doc, content);
  const room = new Room('d1', doc, 0, 0, { store, autoVersionMs: 60_000, compactEvery: 1000, flushMs: 60_000, flushEvery: 1000, relayMs: 50, maxDocBytes: 1024 * 1024, ...opts });
  return { room, store };
}

const peer = (userId: string, access: LinkRole = 'edit', trusted = false): PeerInfo => ({ userId, userName: `Nombre de ${userId}`, sessionToken: `s-${userId}`, access, trusted });

/** A client copy of the room's document; `edit` returns the update its change produced. */
function clientOf(room: Room): { doc: Y.Doc; edit: (next: JsonObject) => Uint8Array } {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, room.state());
  return {
    doc,
    edit: (next) => {
      const updates: Uint8Array[] = [];
      const take = (u: Uint8Array): number => updates.push(u);
      doc.on('update', take);
      yjsSync.setDoc(doc, next);
      doc.off('update', take);
      return Y.mergeUpdates(updates);
    },
  };
}

function syncUpdate(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

function awarenessUpdate(entries: [clientId: number, clock: number, state: unknown][]): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, entries.length);
  for (const [clientId, clock, state] of entries) {
    encoding.writeVarUint(inner, clientId);
    encoding.writeVarUint(inner, clock);
    encoding.writeVarString(inner, JSON.stringify(state));
  }
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner));
  return encoding.toUint8Array(encoder);
}

const withComment = (content: JsonObject, text: string, by = 'Nombre de c'): JsonObject => ({ ...content, comments: [{ id: 'c1', x: 10, y: 20, by, at: '2026-12-17T10:00:00Z', text }] });
const relabelled = (content: JsonObject): JsonObject => ({ ...content, title: 'Cambiado' });

/** The first byte of each message: the y-websocket message type. */
const types = (socket: FakeSocket): number[] => socket.sent.map((m) => m[0] ?? -1);

/** An update made with raw Yjs calls on a client copy of the room. */
function rawEdit(room: Room, change: (doc: Y.Doc) => void): Uint8Array {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, room.state());
  const before = Y.encodeStateVector(doc);
  change(doc);
  return Y.encodeStateAsUpdate(doc, before);
}

describe('Room', () => {
  it('comment peers may change only the comments; view peers change nothing; a refused update closes its socket', () => {
    const { room } = makeRoom();
    const editor = new FakeSocket();
    const commenter = new FakeSocket();
    const viewer = new FakeSocket();
    room.add(editor, peer('e'));
    room.add(commenter, peer('c', 'comment'));
    room.add(viewer, peer('v', 'view'));

    room.receive(commenter, syncUpdate(clientOf(room).edit(withComment(FLOW, 'Revisar el paso b'))));
    expect(room.content()).toEqual(withComment(FLOW, 'Revisar el paso b'));
    expect(commenter.closed).toBeUndefined();

    const commented = room.content();
    room.receive(commenter, syncUpdate(clientOf(room).edit(relabelled(commented))));
    expect(commenter.closed).toBe(CLOSE.policy);
    expect(types(commenter).at(-1)).toBe(MESSAGE_AUTH);
    room.receive(viewer, syncUpdate(clientOf(room).edit(withComment(FLOW, 'desde la vista'))));
    expect(viewer.closed).toBe(CLOSE.policy);
    expect(room.content()).toEqual(commented);

    room.receive(editor, syncUpdate(clientOf(room).edit(relabelled(commented))));
    expect(room.content()).toEqual(relabelled(commented));
  });

  it('a view or comment peer that sends back what the room already has stays connected', () => {
    const { room } = makeRoom();
    room.receive(new FakeSocket(), syncUpdate(new Uint8Array()));
    const editor = new FakeSocket();
    room.add(editor, peer('e'));
    room.receive(editor, syncUpdate(clientOf(room).edit({ type: 'flow', nodes: [{ id: 'a', label: 'Solo' }] })));
    for (const access of ['view', 'comment'] as const) {
      const socket = new FakeSocket();
      room.add(socket, peer(access, access));
      room.receive(socket, syncUpdate(room.state()));
      expect(socket.closed).toBeUndefined();
    }
  });

  it('after a refused update the same comment peer can still comment once it reconnects', () => {
    const { room } = makeRoom();
    const first = new FakeSocket();
    room.add(first, peer('c', 'comment'));
    room.receive(first, syncUpdate(clientOf(room).edit(relabelled(FLOW))));
    expect(first.closed).toBe(CLOSE.policy);
    room.remove(first);
    const again = new FakeSocket();
    room.add(again, peer('c', 'comment'));
    room.receive(again, syncUpdate(clientOf(room).edit(withComment(FLOW, 'Ahora sí'))));
    expect(again.closed).toBeUndefined();
    expect(room.content()).toEqual(withComment(FLOW, 'Ahora sí'));
  });

  it('comment peers cannot add root keys, break the comment list or sign as someone else', () => {
    const { room } = makeRoom({}, withComment(FLOW, 'Del dueño', 'Ana'));
    const start = room.content();
    const attempts: Uint8Array[] = [
      rawEdit(room, (doc) => doc.getMap('doc').set('__proto__', new Y.Map())),
      rawEdit(room, (doc) => doc.getMap('meta').set('title', 'Otro')),
      rawEdit(room, (doc) => doc.getMap('otro').set('x', 1)),
      clientOf(room).edit({ ...FLOW, comments: 'roto' }),
      clientOf(room).edit({ ...FLOW, comments: [{ id: 'c1', x: 0, y: 0, by: 'Nombre de c', text: 'a' }, { id: 'c1', x: 0, y: 0, by: 'Nombre de c', text: 'b' }] }),
      clientOf(room).edit({ ...start, comments: [...((start.comments as JsonObject[]) ?? []), { id: 'c2', x: 0, y: 0, by: 'Dueño', text: 'Aprobado por el dueño' }] }),
      clientOf(room).edit(withComment(FLOW, 'Texto cambiado', 'Ana')),
      clientOf(room).edit(FLOW),
    ];
    for (const update of attempts) {
      const socket = new FakeSocket();
      room.add(socket, peer('c', 'comment'));
      room.receive(socket, syncUpdate(update));
      expect(socket.closed).toBe(CLOSE.policy);
      room.remove(socket);
    }
    expect(room.content()).toEqual(start);
    expect(Object.getPrototypeOf(room.doc.getMap('doc').toJSON())).toBe(Object.prototype);
  });

  it('comment peers may resolve and answer others\' comments, and edit or delete their own', () => {
    const { room } = makeRoom({}, withComment(FLOW, 'Del dueño', 'Ana'));
    const socket = new FakeSocket();
    room.add(socket, peer('c', 'comment'));
    const send = (next: JsonObject): void => room.receive(socket, syncUpdate(clientOf(room).edit(next)));
    const ana = { id: 'c1', x: 10, y: 20, by: 'Ana', at: '2026-12-17T10:00:00Z', text: 'Del dueño' };
    send({ ...FLOW, comments: [{ ...ana, resolved: true, replies: [{ by: 'Nombre de c', text: 'Listo' }] }] });
    const mine = { id: 'c2', x: 1, y: 2, by: 'Nombre de c', text: 'Mío' };
    send({ ...FLOW, comments: [{ ...ana, resolved: true, replies: [{ by: 'Nombre de c', text: 'Listo' }] }, mine] });
    send({ ...FLOW, comments: [{ ...ana, resolved: true, replies: [{ by: 'Nombre de c', text: 'Listo' }] }, { ...mine, text: 'Editado', x: 50 }] });
    send({ ...FLOW, comments: [{ ...ana, resolved: true, replies: [{ by: 'Nombre de c', text: 'Listo' }] }] });
    expect(socket.closed).toBeUndefined();
    expect(room.content().comments).toEqual([{ ...ana, resolved: true, replies: [{ by: 'Nombre de c', text: 'Listo' }] }]);
  });

  it('comment peers may comment on the pages of a pages document', () => {
    const pages: JsonObject = { type: 'pages', pages: [{ id: 'p1', title: 'Uno', diagram: FLOW }] };
    const { room } = makeRoom({}, pages);
    const socket = new FakeSocket();
    room.add(socket, peer('c', 'comment'));
    const next: JsonObject = { type: 'pages', pages: [{ id: 'p1', title: 'Uno', diagram: withComment(FLOW, 'En la página') }] };
    room.receive(socket, syncUpdate(clientOf(room).edit(next)));
    expect(socket.closed).toBeUndefined();
    expect(room.content()).toEqual(next);
    room.receive(socket, syncUpdate(clientOf(room).edit({ type: 'pages', pages: [{ id: 'p1', title: 'Otro', diagram: withComment(FLOW, 'En la página') }] })));
    expect(socket.closed).toBe(CLOSE.policy);
  });

  describe('a page added mid-session', () => {
    const ONE_PAGE: JsonObject = { type: 'pages', pages: [{ id: 'p1', title: 'Uno', diagram: FLOW }] };
    const page2 = (diagram: JsonObject = FLOW): JsonObject => ({ id: 'p2', title: 'Dos', diagram });
    const withPage2 = (diagram?: JsonObject): JsonObject => ({ ...ONE_PAGE, pages: [...(ONE_PAGE.pages as JsonObject[]), page2(diagram)] });
    const page2Map = (doc: Y.Doc): Y.Map<unknown> => ((doc.getMap(DOC_ROOT).get('pages') as Y.Array<Y.Map<unknown>>).get(1).get('diagram') as Y.Map<unknown>);

    it('gets its shared containers from the room at once, broadcast to every peer and stored', async () => {
      const { room, store } = makeRoom({}, ONE_PAGE);
      const initial = room.state();
      const ana = new FakeSocket();
      const beto = new FakeSocket();
      room.add(ana, peer('ana'));
      room.add(beto, peer('beto'));
      const sentBefore = ana.sent.length;
      room.receive(ana, syncUpdate(clientOf(room).edit(withPage2())));

      expect(page2Map(room.doc).get('positions')).toBeInstanceOf(Y.Map);
      expect(page2Map(room.doc).get('comments')).toBeInstanceOf(Y.Array);
      expect(room.content()).toEqual(withPage2());
      expect(types(ana).slice(sentBefore)).toEqual([MESSAGE_SYNC]);

      const echo = new Y.Doc();
      Y.applyUpdate(echo, room.state());
      for (const message of beto.sent.slice(-2)) {
        const decoder = decoding.createDecoder(message);
        expect(decoding.readVarUint(decoder)).toBe(MESSAGE_SYNC);
        syncProtocol.readSyncMessage(decoder, encoding.createEncoder(), echo, null);
      }
      expect(page2Map(echo).get('positions')).toBeInstanceOf(Y.Map);

      await room.flush();
      const replay = new Y.Doc();
      Y.applyUpdate(replay, initial);
      for (const a of store.appended) Y.applyUpdate(replay, a.update);
      expect(page2Map(replay).get('positions')).toBeInstanceOf(Y.Map);
      expect(store.appended.map((a) => a.userId)).toEqual([null]);
    });

    it('two peers adding its first position offline both keep theirs', () => {
      const { room } = makeRoom({}, ONE_PAGE);
      const ana = new FakeSocket();
      const beto = new FakeSocket();
      room.add(ana, peer('ana'));
      room.add(beto, peer('beto'));
      room.receive(ana, syncUpdate(clientOf(room).edit(withPage2())));
      const fromAna = clientOf(room).edit(withPage2({ ...FLOW, positions: { a: { x: 10, y: 0 } } }));
      const fromBeto = clientOf(room).edit(withPage2({ ...FLOW, positions: { b: { x: 20, y: 0 } } }));
      room.receive(ana, syncUpdate(fromAna));
      room.receive(beto, syncUpdate(fromBeto));
      expect(room.content()).toEqual(withPage2({ ...FLOW, positions: { a: { x: 10, y: 0 }, b: { x: 20, y: 0 } } }));
    });

    it('looks only at what an update changed: edits that add no diagram cost no server change', () => {
      const { room } = makeRoom({}, ONE_PAGE);
      const socket = new FakeSocket();
      room.add(socket, peer('e'));
      room.receive(socket, syncUpdate(clientOf(room).edit(withPage2())));
      const ensure = vi.spyOn(yjsSync, 'ensureContainersIn');
      const full = vi.spyOn(yjsSync, 'ensureContainers');
      const relabel = (label: string): JsonObject => withPage2({ ...FLOW, nodes: [{ id: 'a', label }, ...(FLOW.nodes as JsonObject[]).slice(1)] });
      for (const label of ['R', 'Re', 'Rec']) room.receive(socket, syncUpdate(clientOf(room).edit(relabel(label))));
      expect(ensure).not.toHaveBeenCalled();
      room.receive(socket, syncUpdate(clientOf(room).edit({ ...withPage2(), pages: [...(withPage2().pages as JsonObject[]), { id: 'p3', title: 'Tres', diagram: FLOW }] })));
      expect(ensure).toHaveBeenCalledTimes(1);
      expect([...(ensure.mock.calls[0]?.[1] ?? [])]).toHaveLength(1);
      expect(full).not.toHaveBeenCalled();
      ensure.mockRestore();
      full.mockRestore();
    });
  });

  it('checks comment updates without copying the whole document each time', () => {
    const nodes = Array.from({ length: 2000 }, (_, i) => ({ id: `n${i}`, label: `Nodo ${i}` }));
    const { room } = makeRoom({ maxDocBytes: 10 * 1024 * 1024 }, { type: 'flow', nodes });
    const socket = new FakeSocket();
    room.add(socket, peer('c', 'comment'));
    const client = clientOf(room);
    const copies = vi.spyOn(room, 'state');
    for (let i = 0; i < 30; i++) {
      const comments = Array.from({ length: i + 1 }, (_, k) => ({ id: `c${k}`, x: k, y: k, by: 'Nombre de c', text: `Comentario ${k}` }));
      room.receive(socket, syncUpdate(client.edit({ type: 'flow', nodes, comments })));
    }
    expect(socket.closed).toBeUndefined();
    expect((room.content().comments as JsonObject[]).length).toBe(30);
    expect(copies.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it('closes only the socket whose message does not decode', () => {
    const { room } = makeRoom();
    const bad = new FakeSocket();
    const good = new FakeSocket();
    room.add(bad, peer('b', 'view'));
    room.add(good, peer('g'));
    room.receive(bad, new Uint8Array([]));
    expect(bad.closed).toBe(CLOSE.invalid);
    const broken = new FakeSocket();
    room.add(broken, peer('x'));
    room.receive(broken, syncUpdate(new Uint8Array([1, 2, 3, 200, 255])).slice(0, 5));
    expect(broken.closed).toBe(CLOSE.invalid);

    room.receive(good, syncUpdate(clientOf(room).edit(relabelled(FLOW))));
    expect(room.content()).toEqual(relabelled(FLOW));
    expect(good.closed).toBeUndefined();
  });

  it('relays an update to the other peers but not back to its sender', () => {
    const { room } = makeRoom();
    const sender = new FakeSocket();
    const other = new FakeSocket();
    room.add(sender, peer('s'));
    room.add(other, peer('o'));
    const before = [sender.sent.length, other.sent.length];
    room.receive(sender, syncUpdate(clientOf(room).edit(relabelled(FLOW))));
    expect(sender.sent.length).toBe(before[0]);
    expect(other.sent.length).toBe((before[1] ?? 0) + 1);
  });

  it('refuses an update that would make the document too big', () => {
    const { room } = makeRoom();
    const { room: small } = makeRoom({ maxDocBytes: room.state().length + 64 });
    const socket = new FakeSocket();
    small.add(socket, peer('e'));
    small.receive(socket, syncUpdate(clientOf(small).edit({ ...FLOW, notes: 'x'.repeat(2000) })));
    expect(socket.closed).toBe(CLOSE.tooBig);
    expect(small.content()).toEqual(FLOW);
  });

  it('awareness: a live gesture is relayed for editors only, within its own budget, and an invalid one is dropped alone', () => {
    const { room } = makeRoom();
    const ana = new FakeSocket();
    const vera = new FakeSocket();
    room.add(ana, peer('ana'));
    room.add(vera, peer('vera', 'view'));
    const state = (id: number): unknown => room.awareness.getStates().get(id);
    const gesture = { seq: 1, page: null, kind: 'drag', sets: [{ attr: 'transform', value: 'translate(4 5)', add: false, at: [['id', 'oak-node', 'recv']] }], shapes: [] };
    const big = { ...gesture, sets: [{ ...gesture.sets[0], at: Array.from({ length: 150 }, (_, i) => ['id', 'oak-node', `nodo-${i}`]) }] };

    room.receive(ana, awarenessUpdate([[21, 1, { user: { color: '#123456' }, cursor: { x: 1, y: 2 }, gesture: big }]]));
    expect(JSON.stringify(big).length).toBeGreaterThan(4096);
    expect(state(21)).toMatchObject({ user: { id: 'ana' }, gesture: big });

    room.receive(vera, awarenessUpdate([[22, 1, { user: { color: '#123456' }, gesture }]]));
    expect(state(22)).toEqual({ user: { id: 'vera', name: 'Nombre de vera', color: '#123456' } });

    room.receive(ana, awarenessUpdate([[21, 2, { user: {}, cursor: { x: 3, y: 4 }, gesture: { ...gesture, sets: [{ attr: 'onload', value: 'x', add: false, at: [] }] } }]]));
    expect(state(21)).toEqual({ user: { id: 'ana', name: 'Nombre de ana' }, cursor: { x: 3, y: 4 } });
  });

  it('awareness: the agent gesture comes only from a trusted peer; a tab that claims to be the agent keeps its own user', () => {
    const { room } = makeRoom();
    const agent = new FakeSocket();
    const mallory = new FakeSocket();
    room.add(agent, peer('tok', 'edit', true));
    room.add(mallory, peer('mallory'));
    const state = (id: number): unknown => room.awareness.getStates().get(id);
    const gesture = { seq: 1, page: null, kind: 'drag', sets: [{ attr: 'transform', value: 'translate(4 5)', add: false, at: [['id', 'oak-node', 'recv']] }], shapes: [], end: 'commit' };

    room.receive(agent, awarenessUpdate([[31, 1, { user: { id: 'agent', name: 'Agente', color: '#ae4f2c' }, gesture }]]));
    expect(state(31)).toEqual({ user: { id: 'agent', name: 'Agente', color: '#ae4f2c' }, gesture });

    room.receive(mallory, awarenessUpdate([[32, 1, { user: { id: 'agent', name: 'Agente', color: '#ae4f2c' }, gesture }]]));
    expect(state(32)).toMatchObject({ user: { id: 'mallory', name: 'Nombre de mallory' } });
  });

  it('awareness: a client id belongs to the socket that claimed it, and the user comes from the session', () => {
    const { room } = makeRoom();
    const ana = new FakeSocket();
    const mallory = new FakeSocket();
    const agent = new FakeSocket();
    room.add(ana, peer('ana'));
    room.add(mallory, peer('mallory', 'view'));
    room.add(agent, peer('tok', 'edit', true));
    const state = (id: number): unknown => room.awareness.getStates().get(id);

    room.receive(ana, awarenessUpdate([[7, 1, { user: { id: 'x', name: 'Otro', color: '#123' }, cursor: { x: 1, y: 2 } }]]));
    expect(state(7)).toEqual({ user: { id: 'ana', name: 'Nombre de ana', color: '#123' }, cursor: { x: 1, y: 2 } });

    room.receive(mallory, awarenessUpdate([[7, 5, { user: { id: 'agent', name: 'Claude', color: '#f00' } }]]));
    expect(state(7)).toMatchObject({ user: { id: 'ana' } });

    room.receive(mallory, awarenessUpdate([[8, 1, { user: { id: 'agent', name: 'Claude', color: '#f00' } }]]));
    expect(state(8)).toEqual({ user: { id: 'mallory', name: 'Nombre de mallory', color: '#f00' } });
    room.receive(agent, awarenessUpdate([[9, 1, { user: { id: 'agent', name: 'Claude', color: '#ae4f2c' } }]]));
    expect(state(9)).toEqual({ user: { id: 'agent', name: 'Claude', color: '#ae4f2c' } });

    room.receive(mallory, awarenessUpdate([10, 11, 12, 13, 14].map((id): [number, number, unknown] => [id, 1, { user: {} }])));
    expect([10, 11, 12, 13, 14].filter((id) => state(id) !== undefined)).toHaveLength(3);
    room.receive(ana, awarenessUpdate([[15, 1, { user: {}, blob: 'x'.repeat(5000) }]]));
    expect(state(15)).toBeUndefined();

    room.remove(mallory);
    expect(state(7)).toBeDefined();
    expect(state(8)).toBeUndefined();
    room.remove(ana);
    expect(state(7)).toBeUndefined();
  });

  it('stores the updates of several people in one row, and notes the edit time at most every 30 s', async () => {
    const { room, store } = makeRoom();
    const initial = room.state();
    const ana = new FakeSocket();
    const beto = new FakeSocket();
    room.add(ana, peer('ana'));
    room.add(beto, peer('beto'));
    for (let i = 0; i < 10; i++) room.receive(ana, syncUpdate(clientOf(room).edit({ ...FLOW, title: `T${i}` })));
    await Promise.resolve();
    expect(store.appended).toHaveLength(0);
    room.receive(beto, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'De Beto' })));
    await room.flush();
    room.receive(beto, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'De Beto otra vez' })));
    await room.flush();
    expect(store.appended.map((a) => [a.seq, a.userId, a.touch])).toEqual([
      [1, null, true],
      [2, 'beto', false],
    ]);

    const replay = new Y.Doc();
    Y.applyUpdate(replay, initial);
    for (const a of store.appended) Y.applyUpdate(replay, a.update);
    expect(yjsSync.readDoc(replay)).toEqual(room.content());

    await room.finish();
    expect(store.touched).toBe(1);
    expect(store.kinds).toEqual(['flow']);
  });

  it('writes a full batch at once and after flushMs otherwise', async () => {
    const { room, store } = makeRoom({ flushEvery: 3, flushMs: 20 });
    const socket = new FakeSocket();
    room.add(socket, peer('e'));
    for (let i = 0; i < 4; i++) room.receive(socket, syncUpdate(clientOf(room).edit({ ...FLOW, title: `T${i}` })));
    await new Promise((ok) => setTimeout(ok, 0));
    expect(store.appended).toHaveLength(1);
    await new Promise((ok) => setTimeout(ok, 60));
    expect(store.appended).toHaveLength(2);
  });

  it('compacts every compactEvery rows and takes automatic versions when due', async () => {
    const { room, store } = makeRoom({ flushEvery: 1, compactEvery: 2, autoVersionMs: 0 });
    const socket = new FakeSocket();
    room.add(socket, peer('e'));
    for (let i = 0; i < 4; i++) {
      room.receive(socket, syncUpdate(clientOf(room).edit({ ...FLOW, title: `T${i}` })));
      await room.flush();
    }
    expect(store.compacted).toEqual([2, 4]);
    expect(store.versions.length).toBeGreaterThan(0);
    expect(store.versions.every((v) => v.auto && v.userId === null)).toBe(true);
  });

  it('a discarded room stores nothing', async () => {
    const { room, store } = makeRoom({ flushEvery: 1 });
    const socket = new FakeSocket();
    room.add(socket, peer('e'));
    room.discarded = true;
    room.receive(socket, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'Tarde' })));
    await room.finish();
    expect(store.appended).toHaveLength(0);
    expect(store.kinds).toEqual([]);
    room.destroy();
  });
});

describe('a database that does not take a write', () => {
  /** What a server that starts now would load. */
  function reloaded(initial: Uint8Array, store: FakeStore): JsonObject {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, initial);
    for (const a of store.appended) Y.applyUpdate(doc, a.update);
    expect(doc.store.pendingStructs).toBeNull();
    return yjsSync.readDoc(doc);
  }
  const storedNotices = (socket: FakeSocket): number[] => socket.sent.filter((m) => m[0] === MESSAGE_STORED).map((m) => m[1] ?? -1);

  it('loses nothing: the change waits, `flush` says it is not stored, and the next try stores it before what came after', async () => {
    const { room, store } = makeRoom({ flushEvery: 1 });
    const initial = room.state();
    const socket = new FakeSocket();
    room.add(socket, peer('e'));
    const client = clientOf(room);
    store.failures = 1;
    room.receive(socket, syncUpdate(client.edit({ ...FLOW, title: 'First' })));
    await expect(room.flush()).rejects.toThrow('La base no guardó los últimos cambios.');
    expect(room.unstoredBytes).toBeGreaterThan(0);
    const next = { ...FLOW, title: 'First', nodes: [...(FLOW.nodes as JsonObject[]), { id: 'z', label: 'Later' }] };
    room.receive(socket, syncUpdate(client.edit(next)));
    await room.flush();
    expect(room.unstoredBytes).toBe(0);
    expect(reloaded(initial, store)).toEqual(next);
  });

  it('tries again by itself, and tells the people while it is not stored, also to who comes meanwhile', async () => {
    const { room, store } = makeRoom({ flushEvery: 1 });
    const initial = room.state();
    const [ana, beto] = [new FakeSocket(), new FakeSocket()];
    room.add(ana, peer('ana'));
    store.failures = 2;
    room.receive(ana, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'First' })));
    await vi.waitFor(() => expect(storedNotices(ana)).toEqual([0]));
    room.add(beto, peer('beto'));
    expect(storedNotices(beto)).toEqual([0]);
    await vi.waitFor(() => expect(storedNotices(ana)).toEqual([0, 1]), 3000);
    expect(storedNotices(beto)).toEqual([0, 1]);
    expect(reloaded(initial, store)).toEqual({ ...FLOW, title: 'First' });
  });

  it('what waits never takes more memory than the document', async () => {
    const { room, store } = makeRoom({ flushEvery: 1 });
    const initial = room.state();
    const socket = new FakeSocket();
    room.add(socket, peer('e'));
    const client = clientOf(room);
    store.failures = Infinity;
    for (let i = 0; i < 40; i++) {
      room.receive(socket, syncUpdate(client.edit({ ...FLOW, title: `${i}${'x'.repeat(2000)}` })));
      await room.flush().catch(() => undefined);
    }
    expect(room.unstoredBytes).toBeLessThanOrEqual(room.state().length);
    store.failures = 0;
    await room.flush();
    expect(reloaded(initial, store)).toEqual(room.content());
  });

  it('without memory for more, disconnects the editor before it takes the change, so the browser keeps it', async () => {
    let hasPlace = true;
    const { room, store } = makeRoom({ flushEvery: 1, mayKeepMore: () => hasPlace });
    const socket = new FakeSocket();
    room.add(socket, peer('e'));
    hasPlace = false;
    room.receive(socket, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'Stored' })));
    await room.flush();
    expect(socket.closed).toBeUndefined();
    store.failures = 1;
    room.receive(socket, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'Waits' })));
    await room.flush().catch(() => undefined);
    room.receive(socket, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'No place' })));
    expect(socket.closed).toBe(CLOSE.restart);
    expect(room.content().title).toBe('Waits');
    room.destroy();
  });

  it('a version that could not be saved is saved the next time', async () => {
    const { room, store } = makeRoom({ flushEvery: 1, autoVersionMs: 0 });
    const socket = new FakeSocket();
    room.add(socket, peer('e'));
    vi.spyOn(store, 'saveVersion').mockRejectedValueOnce(new Error('la base no responde'));
    room.receive(socket, syncUpdate(clientOf(room).edit({ ...FLOW, title: 'First' })));
    await room.flush();
    expect(store.versions).toHaveLength(0);
    await room.finish();
    expect(store.versions).toHaveLength(1);
  });
});

describe('pointers', () => {
  const point = (client: number, x: number): Uint8Array => pointMessage({ client, state: 'move', t: 1, x, y: 0 });
  const pointers = (socket: FakeSocket): unknown[] => socket.sent.filter((m) => m[0] === 4).flatMap((m) => readSamples(m.subarray(1)).map((s) => [s.client, s.x]));

  it('go to the others on the same page and only for the client ids of their sender', () => {
    const { room } = makeRoom();
    const [ana, beto, carla] = [new FakeSocket(), new FakeSocket(), new FakeSocket()];
    room.add(ana, peer('ana'));
    room.add(beto, peer('beto'));
    room.add(carla, peer('carla', 'view'));
    room.receive(ana, awarenessUpdate([[21, 1, { user: {}, page: 'p1' }]]));
    room.receive(beto, awarenessUpdate([[22, 1, { user: {}, page: 'p1' }]]));
    room.receive(carla, awarenessUpdate([[23, 1, { user: {}, page: 'p2' }]]));
    room.receive(ana, point(21, 5));
    room.receive(ana, point(22, 9));
    expect(pointers(beto)).toEqual([[21, 5]]);
    expect(pointers(ana)).toEqual([]);
    expect(pointers(carla)).toEqual([]);
    room.receive(carla, awarenessUpdate([[23, 2, { user: {}, page: 'p1' }]]));
    expect(pointers(carla)).toEqual([[21, 5]]);
  });

  it('a tab that reconnects with its client id owns it again', () => {
    const { room } = makeRoom();
    const [ana, again, beto] = [new FakeSocket(), new FakeSocket(), new FakeSocket()];
    room.add(ana, peer('ana'));
    room.add(beto, peer('beto'));
    room.receive(ana, awarenessUpdate([[21, 1, { user: {} }]]));
    room.receive(beto, awarenessUpdate([[22, 1, { user: {} }]]));
    room.remove(ana);
    room.add(again, peer('ana'));
    room.receive(again, awarenessUpdate([[21, 2, { user: {} }]]));
    room.receive(again, point(21, 8));
    expect(pointers(beto)).toEqual([[21, 8]]);
  });

  it('a tab that reconnects takes its client id from its dead socket, which cannot take the state away later', () => {
    const { room } = makeRoom();
    const [ana, again, beto, eva] = [new FakeSocket(), new FakeSocket(), new FakeSocket(), new FakeSocket()];
    room.add(ana, peer('ana'));
    room.add(beto, peer('beto'));
    room.add(eva, peer('eva'));
    room.receive(beto, awarenessUpdate([[22, 1, { user: {} }]]));
    room.receive(ana, awarenessUpdate([[21, 1, { user: {} }]]));
    room.receive(eva, awarenessUpdate([[21, 5, { user: {} }]]));
    room.receive(eva, point(21, 1));
    room.add(again, peer('ana'));
    room.receive(again, awarenessUpdate([[21, 1, { user: {} }]]));
    room.receive(again, awarenessUpdate([[21, 2, { user: {} }]]));
    room.remove(ana);
    room.receive(again, point(21, 8));
    expect(pointers(beto)).toEqual([[21, 8]]);
  });

  it('a number padded until it overflows closes only its sender', () => {
    const { room } = makeRoom();
    const [ana, beto] = [new FakeSocket(), new FakeSocket()];
    room.add(ana, peer('ana'));
    room.add(beto, peer('beto'));
    room.receive(ana, awarenessUpdate([[21, 1, { user: {} }]]));
    const padded = [...Array.from({ length: 160 }, () => 0x80), 1];
    const id = [...pointMessage({ client: 21, state: 'move', t: 1, x: 0, y: 0 }).subarray(0, 4)];
    room.receive(ana, Uint8Array.from([...id, ...padded, 0, 0]));
    room.receive(beto, Uint8Array.from([1, ((padded.length + 4) & 127) | 128, (padded.length + 4) >> 7, 1, ...padded, 1, 1, 0x30]));
    expect(ana.closed).toBeDefined();
    expect(beto.closed).toBeDefined();
  });
});

describe('a client that asks for the whole document again and again', () => {
  const ask = Uint8Array.from([0, 0, 1, 0]);

  it('gets it a few times and is then closed', () => {
    const { room } = makeRoom();
    const ana = new FakeSocket();
    room.add(ana, peer('ana'));
    const before = ana.sent.length;
    for (let i = 0; i < 100 && ana.closed === undefined; i++) room.receive(ana, ask);
    expect(ana.closed).toBe(CLOSE.policy);
    expect(ana.sent.length - before).toBe(5);
  });

  it('is closed at once when it does not read what it already got', () => {
    const { room } = makeRoom();
    const slow = Object.assign(new FakeSocket(), { buffered: MAX_BUFFERED_BYTES + 1 });
    room.add(slow, peer('ana'));
    room.receive(slow, ask);
    expect(slow.closed).toBe(CLOSE.policy);
  });
});
