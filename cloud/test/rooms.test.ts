import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { DOC_ROOT, type JsonObject } from '../../src/sync/index.js';
import { DOC_RENAMES } from '../../src/sync/json-yjs.js';
import { resolveConfig, type CloudOptions } from '../src/config.js';
import { openDatabase, type Database } from '../src/db/client.js';
import { documents, users } from '../src/db/schema.js';
import { CLOSE } from '../../src/sync/protocol.js';
import type { PeerInfo, PeerSocket } from '../src/sync/room.js';
import { DocStore, type LoadedDoc } from '../src/sync/doc-store.js';
import { JoinRefused, ROOM_FULL, RoomsService } from '../src/sync/rooms.service.js';
import { newDocState, yjsSync } from '../src/sync/ydoc.js';
import { FLOW, until } from './helpers.js';

/** A store whose next `failures` loads fail, and whose loads wait for `gate` when one is set (a slow database). */
class FlakyStore extends DocStore {
  failures = 0;
  gate: Promise<void> | undefined;
  /** While true, no write is taken. */
  isAway = false;
  /** While set, the writes get no answer. */
  silence: Promise<void> | undefined;

  override async append(...args: Parameters<DocStore['append']>): Promise<number | undefined> {
    if (this.silence) await this.silence;
    if (this.isAway) throw new Error('la base no responde');
    return super.append(...args);
  }

  override async load(docId: string): Promise<LoadedDoc> {
    if (this.failures > 0) {
      this.failures -= 1;
      throw new Error('la base no responde');
    }
    if (this.gate) await this.gate;
    return super.load(docId);
  }
}

/** A gate for the store's loads; `open()` lets them through. */
function slowLoads(): () => void {
  let open = (): void => undefined;
  store.gate = new Promise<void>((ok) => (open = ok));
  return () => {
    store.gate = undefined;
    open();
  };
}

class FakeSocket implements PeerSocket {
  readonly buffered = 0;
  closed: number | undefined;
  send(): void {}
  close(code = 1000): void {
    this.closed = code;
  }
}

const info = (userId: string, sessionToken = `s-${userId}`): PeerInfo => ({ userId, userName: userId, sessionToken, access: 'edit', trusted: false });

let database: Database;
let store: FlakyStore;
const services: RoomsService[] = [];

beforeEach(async () => {
  database = await openDatabase({ dataDir: null });
  store = new FlakyStore(database.db);
  await database.db.insert(users).values({ id: 'u1', kind: 'local', name: 'Ana' });
  for (const id of ['d1', 'd2']) {
    await database.db.insert(documents).values({ id, ownerId: 'u1', title: id, format: 'json', kind: 'diagram' });
    await store.initial(id, newDocState(FLOW, 'json', id));
  }
});
afterEach(async () => {
  for (const s of services.splice(0)) await s.closeAll();
  await database.close();
});

function rooms(opts: Partial<CloudOptions> = {}): RoomsService {
  const service = new RoomsService(store, resolveConfig({ mode: 'local', flushMs: 5, ...opts }));
  services.push(service);
  return service;
}

const kindOf = async (id: string): Promise<string | undefined> => (await database.db.select({ kind: documents.kind }).from(documents).where(eq(documents.id, id)))[0]?.kind;

describe('RoomsService', () => {
  it('gives a document stored before shared containers its comment list and positions when it loads, and stores them', async () => {
    const old = new Y.Doc();
    yjsSync.setDoc(old, FLOW);
    await database.db.insert(documents).values({ id: 'd3', ownerId: 'u1', title: 'd3', format: 'json', kind: 'diagram' });
    await store.initial('d3', Y.encodeStateAsUpdate(old));
    const service = rooms();
    const room = await service.open('d3');
    expect(room.doc.getMap(DOC_ROOT).get('comments')).toBeInstanceOf(Y.Array);
    expect(room.content()).toEqual(FLOW);
    await room.flush();
    const { doc } = await store.load('d3');
    expect(doc.getMap(DOC_ROOT).get('positions')).toBeInstanceOf(Y.Map);
  });

  it('a page a server change adds gets its shared containers, stored with it', async () => {
    const service = rooms();
    const pages: JsonObject = { type: 'pages', pages: [{ id: 'p1', title: 'Uno', diagram: FLOW }] };
    await service.mutate('d1', 'u1', (doc) => yjsSync.setDoc(doc, pages));
    const { doc } = await store.load('d1');
    const page = (doc.getMap(DOC_ROOT).get('pages') as Y.Array<Y.Map<unknown>>).get(0).get('diagram') as Y.Map<unknown>;
    expect(page.get('positions')).toBeInstanceOf(Y.Map);
    expect(page.get('comments')).toBeInstanceOf(Y.Array);
    expect(yjsSync.readDoc(doc)).toEqual(pages);
  });

  it('forgets a load that failed, so the next open tries again', async () => {
    const service = rooms();
    store.failures = 1;
    await expect(service.open('d1')).rejects.toThrow('la base no responde');
    expect(service.openRooms).toBe(0);
    const room = await service.open('d1');
    expect(room.content()).toEqual(FLOW);
  });

  it('keeps an empty room for roomGraceMs, so a reconnect finds it loaded', async () => {
    const service = rooms({ roomGraceMs: 150 });
    const first = new FakeSocket();
    const a = await service.join('d1', first, info('ana'));
    const room = await service.open('d1');
    a.leave();
    await new Promise((ok) => setTimeout(ok, 50));
    expect(service.openRooms).toBe(1);
    const b = await service.join('d1', new FakeSocket(), info('ana'));
    expect(await service.open('d1')).toBe(room);
    await new Promise((ok) => setTimeout(ok, 200));
    expect(service.openRooms).toBe(1);

    yjsSync.setDoc(room.doc, { ...FLOW, type: 'sequence' });
    b.leave();
    await until(() => service.openRooms === 0);
    expect(await kindOf('d1')).toBe('sequence');
  });

  it('a change made by the server keeps the room loaded for the next one', async () => {
    const service = rooms({ roomGraceMs: 10_000 });
    await service.mutate('d1', 'u1', (doc) => yjsSync.setDoc(doc, { ...FLOW, title: 'Uno' }));
    const room = await service.open('d1');
    await service.mutate('d1', 'u1', (doc) => yjsSync.setDoc(doc, { ...FLOW, title: 'Dos' }));
    expect(await service.open('d1')).toBe(room);
    expect((await service.read('d1')).content).toMatchObject({ title: 'Dos' });
  });

  it('refuses one more person than a document takes, and lets them in once someone leaves', async () => {
    const service = rooms({ limits: { peersPerDoc: 2 } });
    const ana = await service.join('d1', new FakeSocket(), info('ana'));
    await service.join('d1', new FakeSocket(), info('beto'));
    await expect(service.join('d1', new FakeSocket(), info('cata'))).rejects.toMatchObject({ code: CLOSE.full, reason: ROOM_FULL });
    await service.join('d2', new FakeSocket(), info('cata'));
    ana.leave();
    await service.join('d1', new FakeSocket(), info('cata'));
    expect((await service.open('d1')).peers.size).toBe(2);
  });

  it('kick closes only the peers it picks, in every open room', async () => {
    const service = rooms();
    const ana1 = new FakeSocket();
    const ana2 = new FakeSocket();
    const beto = new FakeSocket();
    await service.join('d1', ana1, info('ana'));
    await service.join('d2', ana2, info('ana'));
    await service.join('d1', beto, info('beto'));
    expect(service.kick((peer, docId) => peer.sessionToken === 's-ana' && docId === 'd1')).toBe(1);
    expect([ana1.closed, ana2.closed, beto.closed]).toEqual([CLOSE.policy, undefined, undefined]);
    expect(service.kick((peer) => peer.userId === 'ana')).toBe(2);
    expect(ana2.closed).toBe(CLOSE.policy);
  });

  it('what somebody deleted goes from the document when it loads, and that is not an edit', async () => {
    const old = new Date(Date.now() - 48 * 60 * 60_000);
    const { doc } = await store.load('d1');
    const from = Y.encodeStateVector(doc);
    doc.getMap(DOC_RENAMES).set('["deleted","sales"]', '{"rows":["A-SECRET"]}');
    await store.append('d1', Y.encodeStateAsUpdate(doc, from), 'u1', true);
    await database.db.update(documents).set({ updatedAt: old }).where(eq(documents.id, 'd1'));
    const service = rooms({ roomGraceMs: 0 });
    const room = await service.open('d1');
    const sent = Buffer.from(Y.encodeStateAsUpdate(room.doc)).toString('latin1');
    expect(sent).not.toContain('A-SECRET');
    await service.closeAll();
    expect(Buffer.from(Y.encodeStateAsUpdate((await store.load('d1')).doc)).toString('latin1')).not.toContain('A-SECRET');
    const [row] = await database.db.select({ updatedAt: documents.updatedAt }).from(documents).where(eq(documents.id, 'd1'));
    expect(row?.updatedAt).toEqual(old);
  });

  it('what somebody deleted a moment ago stays for the others, and goes before the first link', async () => {
    const service = rooms();
    const sent = async (): Promise<string> => Buffer.from(Y.encodeStateAsUpdate((await service.open('d1')).doc)).toString('latin1');
    const before = yjsSync.readDoc((await service.open('d1')).doc);
    await service.mutate('d1', 'u1', (doc) => void doc.getMap(DOC_RENAMES).set('["deleted","sales"]', '{"rows":["A-SECRET"]}'));
    expect(await sent()).toContain('A-SECRET');
    await service.forgetDeleted('d1', 'u1');
    expect(await sent()).not.toContain('A-SECRET');
    expect(yjsSync.readDoc((await service.open('d1')).doc)).toEqual(before);
  });

  it('evict drops a room right away and closes its peers', async () => {
    const service = rooms({ roomGraceMs: 10_000 });
    const socket = new FakeSocket();
    await service.join('d1', socket, info('ana'));
    await service.evict('d1');
    expect(socket.closed).toBe(1000);
    expect(service.openRooms).toBe(0);
  });

  it('a join whose access was revoked while the room loaded is refused, and one with access left joins with it', async () => {
    const service = rooms();
    const release = slowLoads();
    const revoked = new FakeSocket();
    let rechecks = 0;
    const refused = service.join('d1', revoked, info('ana'), {
      since: service.epoch,
      recheck: async () => {
        rechecks += 1;
        return new JoinRefused(CLOSE.policy, 'Acceso revocado');
      },
    });
    const downgraded = new FakeSocket();
    const viewing = service.join('d1', downgraded, info('beto'), { since: service.epoch, recheck: async () => 'view' });
    expect(service.kick((peer) => peer.userId === 'ana')).toBe(0);
    release();
    await expect(refused).rejects.toMatchObject({ code: CLOSE.policy, reason: 'Acceso revocado' });
    await viewing;
    const room = await service.open('d1');
    expect([...room.peers.values()].map((p) => [p.userId, p.access])).toEqual([['beto', 'view']]);
    expect(rechecks).toBe(1);

    let untouched = 0;
    await service.join('d1', new FakeSocket(), info('cata'), {
      since: service.epoch,
      recheck: async () => {
        untouched += 1;
        return 'edit';
      },
    });
    expect(untouched).toBe(0);
  });

  it('a document deleted while a peer joins leaves no room behind, and a change to it is a 404', async () => {
    const service = rooms();
    const release = slowLoads();
    const joining = service.join('d1', new FakeSocket(), info('ana'), {
      since: service.epoch,
      recheck: async () => ((await store.exists('d1')) ? 'edit' : new JoinRefused(1000, 'Documento borrado')),
    });
    const refused = expect(joining).rejects.toMatchObject({ code: 1000, reason: 'Documento borrado' });
    const removed = service.evictAround(['d1'], async () => {
      await database.db.delete(documents).where(eq(documents.id, 'd1'));
    });
    release();
    await removed;
    await refused;
    await expect(service.mutate('d1', 'u1', (doc) => yjsSync.setDoc(doc, { ...FLOW, title: 'Tarde' }))).rejects.toThrow('El documento ya no existe.');
    await until(() => service.openRooms === 0);
  });

  it('a peer whose access check passed before the document was deleted does not reopen it', async () => {
    const service = rooms({ roomGraceMs: 10_000 });
    const since = service.epoch;
    await service.evictAround(['d1'], async () => {
      await database.db.delete(documents).where(eq(documents.id, 'd1'));
    });
    const joining = service.join('d1', new FakeSocket(), info('ana'), {
      since,
      recheck: async () => ((await store.exists('d1')) ? 'edit' : new JoinRefused(1000, 'Documento borrado')),
    });
    await expect(joining).rejects.toMatchObject({ code: 1000 });
    expect(service.openRooms).toBe(0);
  });

  it('a change that the database does not take is a 503, and the document does not leave memory until it is stored', async () => {
    const service = rooms({ roomGraceMs: 0 });
    store.isAway = true;
    await expect(service.mutate('d1', 'u1', (doc) => yjsSync.setDoc(doc, { ...FLOW, title: 'Waits' }))).rejects.toMatchObject({ status: 503 });
    await new Promise((ok) => setTimeout(ok, 100));
    expect(service.openRooms).toBe(1);
    store.isAway = false;
    await until(() => service.openRooms === 0, 10_000);
    expect(yjsSync.readDoc((await store.load('d1')).doc)).toMatchObject({ title: 'Waits' });
  });

  it('closes in time when the database does not answer', async () => {
    const service = rooms();
    let answer = (): void => undefined;
    store.silence = new Promise<void>((ok) => (answer = ok));
    const room = await service.open('d1');
    yjsSync.setDoc(room.doc, { ...FLOW, title: 'Waits' });
    const start = Date.now();
    await service.closeAll(300);
    expect(Date.now() - start).toBeLessThan(2000);
    store.silence = undefined;
    answer();
  });

  it('past the memory for what is not stored, all the editors are disconnected until the database is back', async () => {
    const service = rooms({ limits: { unstoredBytes: 1 } });
    const socket = new FakeSocket();
    await service.join('d1', socket, info('ana'));
    const room = await service.open('d1');
    store.isAway = true;
    yjsSync.setDoc(room.doc, { ...FLOW, title: 'Waits' });
    await until(() => !room.isStored);
    const update = Y.encodeStateAsUpdate(yjsSync.docFromJson({ ...FLOW, title: 'More' }) as Y.Doc);
    room.receive(socket, Uint8Array.from([0, 2, ...varUint(update.length), ...update]));
    expect(socket.closed).toBe(CLOSE.restart);
    store.isAway = false;
  });
});

it('the writes that wait leave connections of the pool for the rest', async () => {
  let [now, most, ended] = [0, 0, 0];
  const slow = new Proxy(database.db, {
    get: (db, key, self): unknown =>
      key !== 'transaction'
        ? Reflect.get(db, key, self)
        : async () => {
            most = Math.max(most, ++now);
            await new Promise((ok) => setTimeout(ok, 5));
            now -= 1;
            if (++ended % 7 === 0) throw new Error('one of them fails');
            return 1;
          },
  });
  const busy = new DocStore(slow);
  const results = await Promise.allSettled(Array.from({ length: 40 }, () => busy.append('d1', Uint8Array.of(0, 0), 'u1', false)));
  expect(results).toHaveLength(40);
  expect([most, now]).toEqual([6, 0]);
});

const varUint = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...varUint(n >> 7)]);

describe('two servers on one database', () => {
  const title = (label: string) => (doc: Y.Doc) => void doc.getMap('probe').set(label, true);
  const probes = async (): Promise<string[]> => [...(await store.load('d1')).doc.getMap('probe').keys()].sort();

  it('lose no change, whoever writes and whoever compacts, and each one reads what the other stored', async () => {
    const [a, b] = [rooms({ compactEvery: 3 }), rooms({ compactEvery: 4 })];
    await Promise.all([a.open('d1'), b.open('d1')]);
    const all: string[] = [];
    for (let i = 0; i < 12; i++) {
      all.push(`a${i}`, `b${i}`);
      await Promise.all([a.mutate('d1', 'u1', title(`a${i}`)), b.mutate('d1', 'u1', title(`b${i}`))]);
    }
    expect(await probes()).toEqual(all.sort());
    await a.mutate('d1', 'u1', title('last'));
    expect([...(await a.open('d1')).doc.getMap('probe').keys()].sort()).toEqual([...all, 'last'].sort());
  });

  it('a snapshot of one keeps what the other stored after it, and is not made over a newer one', async () => {
    const other = new Y.Doc();
    other.getMap('probe').set('other', true);
    const seq = await store.append('d1', Y.encodeStateAsUpdate(other), null, false);
    expect(seq).toBe(1);
    const { doc } = await store.load('d2');
    expect(await store.compact('d1', 0, Y.encodeStateAsUpdate(doc))).toBe(true);
    expect(await probes()).toEqual(['other']);
    const merged = (await store.load('d1')).doc;
    expect(await store.compact('d1', 1, Y.encodeStateAsUpdate(merged))).toBe(true);
    expect(await store.compact('d1', 0, Y.encodeStateAsUpdate(doc))).toBe(false);
    expect(await probes()).toEqual(['other']);
  });

  it('a document that the other server deleted leaves this one too', async () => {
    const service = rooms();
    const socket = new FakeSocket();
    await service.join('d1', socket, info('ana'));
    const room = await service.open('d1');
    await database.db.delete(documents).where(eq(documents.id, 'd1'));
    title('late')(room.doc);
    await until(() => socket.closed === CLOSE.gone);
    await until(() => service.openRooms === 0);
  });
});
