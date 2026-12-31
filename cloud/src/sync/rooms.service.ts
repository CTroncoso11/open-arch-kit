import { Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import * as Y from 'yjs';
import type { JsonObject } from '../../../src/sync/index.js';
import { CONFIG, type CloudConfig } from '../config.js';
import type { LinkRole } from '../db/schema.js';
import { DocStore } from './doc-store.js';
import { DOC_DELETED, NotStored, Room, SHARED_ORIGIN, type PeerInfo, type PeerSocket } from './room.js';
import { yjsSync } from './ydoc.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';
import { CLOSE } from '../../../src/sync/protocol.js';
import { errorMessage } from '../http.js';

export interface DocState {
  content: JsonObject;
  state: Uint8Array;
}

interface RoomLink {
  receive: (message: Uint8Array) => void;
  leave: () => void;
}

/** Why a peer may not join after all: the close code and reason its socket gets. */
export class JoinRefused extends Error {
  constructor(
    readonly code: number,
    readonly reason: string,
  ) {
    super(reason);
  }
}

export const ACCESS_REVOKED = 'Acceso revocado';
export { DOC_DELETED };
export const ROOM_FULL = 'Diagrama lleno';

/** A room that could not be stored waits at least this long before it tries to leave again. */
const UNLOAD_RETRY_MS = 1000;
/** Longest wait for the database when the server closes: Docker ends it after 10 s. */
const CLOSE_MS = 7000;

/** Longest wait of a change made by the server for the database: whoever asked for it gets an answer. */
const STORE_MS = 10_000;

class TookTooLong extends Error {}

const pause = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

/** `work`, or a failure once `ms` went by. */
async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_ok, reject) => {
    timer = setTimeout(() => reject(new TookTooLong('Se agotó el tiempo')), Math.max(ms, 0));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Checks a peer's access again when access changed somewhere while it was joining. */
interface JoinGuard {
  /** `epoch` when the caller checked the peer's access. */
  since: number;
  /** The peer's access now, or why it is refused. */
  recheck(): Promise<LinkRole | JoinRefused>;
}

/**
 * The documents open in memory. A room loads on first use and leaves roomGraceMs after its last peer is gone (once
 * stored), so reconnects and back-to-back connector passes find it loaded.
 */
@Injectable()
export class RoomsService {
  private readonly loading = new Map<string, Promise<Room>>();
  private readonly live = new Map<string, Room>();
  private readonly unloads = new Map<string, NodeJS.Timeout>();
  /** Changes under way in each document: its room stays in memory until they are stored. */
  private readonly changing = new Map<string, number>();
  private readonly logger = new Logger('sync');
  private closed = false;
  private changes = 0;

  constructor(
    @Inject(DocStore) private readonly store: DocStore,
    @Inject(CONFIG) private readonly config: CloudConfig,
  ) {}

  open(docId: string): Promise<Room> {
    this.cancelUnload(docId);
    const existing = this.loading.get(docId);
    if (existing) return existing;
    const { config, store } = this;
    const pending = store.load(docId).then(({ doc, seq, sinceSnapshot, updatedAt }) => {
      const room = new Room(docId, doc, seq, sinceSnapshot, {
        store,
        autoVersionMs: config.autoVersionMs,
        compactEvery: config.compactEvery,
        flushMs: config.flushMs,
        flushEvery: config.flushEvery,
        relayMs: config.relayMs,
        maxDocBytes: config.limits.maxDocBytes,
        mayKeepMore: () => this.unstoredBytes < config.limits.unstoredBytes,
        onGone: () => void this.evict(docId),
      });
      if (this.closed) {
        room.discarded = true;
        room.destroy();
        return room;
      }
      room.pruneNotes({ unknownAt: updatedAt?.getTime() });
      yjsSync.ensureContainers(doc, SHARED_ORIGIN);
      if (this.loading.get(docId) === pending) this.live.set(docId, room);
      return room;
    });
    this.loading.set(docId, pending);
    pending.catch(() => {
      if (this.loading.get(docId) === pending) this.loading.delete(docId);
    });
    return pending;
  }

  /**
   * Bumped by every kick and eviction. A join compares it with the value from before its access check: when access
   * changed meanwhile it checks again, so a peer the kick could not see yet never slips in.
   */
  get epoch(): number {
    return this.changes;
  }

  /** Adds a peer; returns the callbacks its transport calls on each message and on close. */
  async join(docId: string, socket: PeerSocket, info: PeerInfo, guard?: JoinGuard): Promise<RoomLink> {
    for (;;) {
      const room = await this.open(docId);
      let access = info.access;
      for (let since = guard?.since ?? this.changes; guard && since !== this.changes; ) {
        since = this.changes;
        const now = await guard.recheck();
        if (now instanceof JoinRefused) {
          if (now.reason === DOC_DELETED) await this.evict(docId);
          else this.release(room);
          throw now;
        }
        access = now;
      }
      if (room.discarded) throw new JoinRefused(CLOSE.gone, DOC_DELETED);
      if (this.live.get(docId) !== room) continue;
      let own = 0;
      for (const peer of room.peers.values()) if (peer.userId === info.userId) own += 1;
      if (room.peers.size >= this.config.limits.peersPerDoc || own >= this.config.limits.peersPerPerson) throw new JoinRefused(CLOSE.full, ROOM_FULL);
      this.cancelUnload(docId);
      room.add(socket, { ...info, access });
      return {
        receive: (message) => room.receive(socket, message),
        leave: () => {
          room.remove(socket);
          this.release(room);
        },
      };
    }
  }

  /** Closes the live peers that `match` picks (a session that lost access); returns how many. */
  kick(match: (peer: PeerInfo, docId: string) => boolean): number {
    this.changes += 1;
    let closed = 0;
    for (const room of this.live.values()) closed += room.closePeers((peer) => match(peer, room.id), CLOSE.policy, ACCESS_REVOKED);
    return closed;
  }

  /**
   * Changes the live document as `userId`; peers get the change and it is stored like any other update. 404 once the
   * document is gone; 503 when the database does not take the change: it stays in the room, which keeps trying.
   */
  mutate(docId: string, userId: string, change: (doc: Y.Doc) => void): Promise<void> {
    return this.inRoom(docId, userId, (room) => change(room.doc));
  }

  /** Takes what people deleted out of the document for good, before somebody else can read it. */
  forgetDeleted(docId: string, userId: string): Promise<void> {
    return this.inRoom(docId, userId, (room) => room.pruneNotes({ all: true }));
  }

  private async inRoom(docId: string, userId: string, change: (room: Room) => void): Promise<void> {
    this.changing.set(docId, (this.changing.get(docId) ?? 0) + 1);
    let room: Room | undefined;
    try {
      room = await this.open(docId);
      if (room.discarded || !(await this.store.exists(docId))) {
        await this.evict(docId);
        throw new NotFoundException(cloudTexts().docs.gone);
      }
      room.actor = userId;
      try {
        change(room);
      } finally {
        room.actor = null;
      }
      await within(STORE_MS, room.flush());
      if (room.discarded) throw new NotFoundException(cloudTexts().docs.gone);
    } catch (err) {
      if (err instanceof NotStored || err instanceof TookTooLong) throw new ServiceUnavailableException(cloudTexts().docs.notStored);
      throw err;
    } finally {
      const left = (this.changing.get(docId) ?? 1) - 1;
      if (left > 0) this.changing.set(docId, left);
      else this.changing.delete(docId);
      if (room) this.release(room);
    }
  }

  async read(docId: string): Promise<DocState> {
    const live = this.loading.get(docId);
    if (live) {
      const room = await live;
      return { content: room.content(), state: room.state() };
    }
    const { doc } = await this.store.load(docId);
    const out = { content: yjsSync.readDoc(doc), state: Y.encodeStateAsUpdate(doc) };
    doc.destroy();
    return out;
  }

  /** Drops a document that no longer exists: peers are disconnected and nothing more is stored. */
  async evict(docId: string): Promise<void> {
    this.changes += 1;
    this.cancelUnload(docId);
    const pending = this.loading.get(docId);
    if (!pending) return;
    this.loading.delete(docId);
    this.live.delete(docId);
    const room = await pending;
    room.discarded = true;
    room.closePeers(undefined, CLOSE.gone, DOC_DELETED);
    room.destroy();
  }

  /** Runs `remove`, which deletes the documents, between two evictions: a room opened meanwhile goes as well. */
  async evictAround(docIds: readonly string[], remove: () => Promise<void>): Promise<void> {
    for (const id of docIds) await this.evict(id);
    await remove();
    for (const id of docIds) await this.evict(id);
  }

  /** Stores what is left and closes every room; what the database does not take in `ms` is said in the log. */
  async closeAll(ms = CLOSE_MS): Promise<void> {
    this.closed = true;
    for (const timer of this.unloads.values()) clearTimeout(timer);
    this.unloads.clear();
    const end = Date.now() + ms;
    // One that is still loading has nothing to store.
    await within(ms, Promise.allSettled(this.loading.values())).catch(() => undefined);
    const rooms = [...this.live.values()];
    this.loading.clear();
    this.live.clear();
    await Promise.all(rooms.map((room) => this.close(room, end)));
  }

  private async close(room: Room, end: number): Promise<void> {
    room.closePeers();
    for (let wait = 100; ; wait *= 2) {
      try {
        await within(end - Date.now(), room.finish());
        break;
      } catch (err) {
        if (Date.now() + wait < end) {
          await pause(wait);
          continue;
        }
        const { unstoredBytes } = room;
        if (unstoredBytes > 0) this.logger.error(`El documento ${room.id} se cerró con ${unstoredBytes} bytes de cambios sin guardar: ${errorMessage(err)}. Los navegadores que los hicieron los tienen y los envían al volver.`);
        else this.logger.warn(`El documento ${room.id} se cerró sin su última versión automática: ${errorMessage(err)}`);
        break;
      }
    }
    room.discarded = true;
    room.destroy();
  }

  private get unstoredBytes(): number {
    let bytes = 0;
    for (const room of this.live.values()) bytes += room.unstoredBytes;
    return bytes;
  }

  get openRooms(): number {
    return this.loading.size;
  }

  private release(room: Room, graceMs = this.config.roomGraceMs): void {
    if (room.peers.size > 0 || room.discarded || this.closed) return;
    this.cancelUnload(room.id);
    const timer = setTimeout(() => {
      this.unloads.delete(room.id);
      this.unload(room).catch((err: unknown) => {
        // The room said it already when the database did not take its changes.
        if (!(err instanceof NotStored)) this.logger.error(`No se pudo cerrar el documento ${room.id}: ${errorMessage(err)}`);
        if (this.live.get(room.id) === room) this.release(room, Math.max(this.config.roomGraceMs, UNLOAD_RETRY_MS));
      });
    }, graceMs);
    timer.unref();
    this.unloads.set(room.id, timer);
  }

  private cancelUnload(docId: string): void {
    clearTimeout(this.unloads.get(docId));
    this.unloads.delete(docId);
  }

  private async unload(room: Room): Promise<void> {
    const isUsed = (): boolean => room.peers.size > 0 || this.changing.has(room.id);
    if (isUsed()) return;
    await room.finish();
    if (isUsed() || room.discarded || this.unloads.has(room.id)) return;
    if (this.live.get(room.id) !== room) return;
    this.loading.delete(room.id);
    this.live.delete(room.id);
    room.destroy();
  }
}
