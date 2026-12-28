import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { DOC_ROOT, type JsonObject } from '../../src/sync/index.js';
import { resolveConfig, type CloudOptions } from '../src/config.js';
import { openDatabase, type Database } from '../src/db/client.js';
import { documents, users } from '../src/db/schema.js';
import { CLOSE, type PeerInfo, type PeerSocket } from '../src/sync/room.js';
import { DocStore, type LoadedDoc } from '../src/sync/doc-store.js';
import { JoinRefused, ROOM_FULL, RoomsService } from '../src/sync/rooms.service.js';
import { newDocState, yjsSync } from '../src/sync/ydoc.js';
import { FLOW, until } from './helpers.js';

/** A store whose next `failures` loads fail, and whose loads wait for `gate` when one is set (a slow database). */
class FlakyStore extends DocStore {
  failures = 0;
  gate: Promise<void> | undefined;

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
});
