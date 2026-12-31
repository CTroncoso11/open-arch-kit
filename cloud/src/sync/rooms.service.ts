import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as Y from 'yjs';
import type { JsonObject } from '../../../src/sync/index.js';
import { CONFIG, type CloudConfig } from '../config.js';
import type { LinkRole } from '../db/schema.js';
import { DocStore } from './doc-store.js';
import { CLOSE, Room, SHARED_ORIGIN, type PeerInfo, type PeerSocket } from './room.js';
import { yjsSync } from './ydoc.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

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
export const DOC_DELETED = 'Documento borrado';
export const ROOM_FULL = 'Diagrama lleno';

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
    const pending = store.load(docId).then(({ doc, seq, sinceSnapshot }) => {
      const room = new Room(docId, doc, seq, sinceSnapshot, {
        store,
        autoVersionMs: config.autoVersionMs,
        compactEvery: config.compactEvery,
        flushMs: config.flushMs,
        flushEvery: config.flushEvery,
        relayMs: config.relayMs,
        maxDocBytes: config.limits.maxDocBytes,
      });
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
      if (room.discarded) throw new JoinRefused(1000, DOC_DELETED);
      if (this.live.get(docId) !== room) continue;
      if (room.peers.size >= this.config.limits.peersPerDoc) throw new JoinRefused(CLOSE.full, ROOM_FULL);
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

  /** Changes the live document as `userId`; peers get the change and it is stored like any other update. 404 once the document is gone. */
  async mutate(docId: string, userId: string, change: (doc: Y.Doc) => void): Promise<void> {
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
        change(room.doc);
      } finally {
        room.actor = null;
      }
      await room.flush();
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
    room.closePeers(undefined, 1000, DOC_DELETED);
    room.destroy();
  }

  /** Runs `remove`, which deletes the documents, between two evictions: a room opened meanwhile goes as well. */
  async evictAround(docIds: readonly string[], remove: () => Promise<void>): Promise<void> {
    for (const id of docIds) await this.evict(id);
    await remove();
    for (const id of docIds) await this.evict(id);
  }

  async closeAll(): Promise<void> {
    this.closed = true;
    for (const timer of this.unloads.values()) clearTimeout(timer);
    this.unloads.clear();
    const rooms = await Promise.all(this.loading.values());
    this.loading.clear();
    this.live.clear();
    await Promise.all(
      rooms.map(async (room) => {
        room.closePeers();
        await room.finish();
        room.destroy();
      }),
    );
  }

  get openRooms(): number {
    return this.loading.size;
  }

  private release(room: Room): void {
    if (room.peers.size > 0 || room.discarded || this.closed) return;
    this.cancelUnload(room.id);
    const timer = setTimeout(() => {
      this.unloads.delete(room.id);
      this.unload(room).catch((err: unknown) => this.logger.error(`No se pudo cerrar el documento ${room.id}: ${String(err)}`));
    }, this.config.roomGraceMs);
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
