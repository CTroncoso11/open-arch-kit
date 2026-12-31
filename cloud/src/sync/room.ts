import { Logger } from '@nestjs/common';
import * as decoding from 'lib0/decoding';
import * as encoding from 'lib0/encoding';
import * as authProtocol from 'y-protocols/auth';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { uiLang, type Lang } from 'oak-format/engine/i18n/lang.js';
import { speakIn } from '../../../src/i18n/request-lang.js';
import { MESSAGE_CURSOR, readCursorMessage, readUint } from '../../../src/cursors.js';
import { boundGesture, MAX_GESTURE_CHARS } from '../../../src/gesture.js';
import { DOC_RENAMES, DOC_ROOT, DOC_SOURCE, SHARED_CONTAINERS, type JsonObject } from '../../../src/sync/index.js';
import { CLOSE, MESSAGE_AUTH, MESSAGE_AWARENESS, MESSAGE_SYNC, storedMessage } from '../../../src/sync/protocol.js';
import type { LinkRole } from '../db/schema.js';
import { errorMessage } from '../http.js';
import { TokenBucket } from '../rate-limit.js';
import { changesNothing, commentEditAllowed, commentLists, onlyCommentPaths } from './comment-guard.js';
import { CursorRelay } from './cursor-relay.js';
import type { DocStore } from './doc-store.js';
import { awarenessMessage, MAX_BUFFERED_BYTES, Relay, relayWindow, type RelaySocket } from './relay.js';
import { followDiagramInTexts, reachesTexts } from './shared-text.js';
import { kindOf, yjsSync } from './ydoc.js';
import { cloudTexts } from '../../../src/i18n/cloud.js';

/** Origin of the shared containers the server adds itself (no peer made them). */
export const SHARED_ORIGIN = Symbol('oak-shared-containers');

/** Origin of what the server does to the notes beside the diagram (`pruneNotes`): nobody edited the document. */
export const NOTES_ORIGIN = Symbol('oak-notes');

/** Origin of the shared texts the room writes again after a change of the diagram alone; `author` made that change. */
class TextOrigin {
  constructor(readonly author: string | null) {}
}

/** Origin of the changes that another server stored: they are not stored again, and what follows from them is that server's work. */
const STORED_ORIGIN = Symbol('oak-stored-elsewhere');

export const DOC_DELETED = 'Documento borrado';
export const NO_ROOM_TO_KEEP = 'La base no responde';

/** One connected client: `send` delivers a binary message, `close` hangs up. */
export interface PeerSocket extends RelaySocket {
  close(code?: number, reason?: string): void;
}

export interface PeerInfo {
  userId: string;
  userName: string;
  /** Key of the caller's session, so the peer can be closed when that session loses access. */
  sessionToken: string;
  /** view: reads; comment: may change only the comments; edit: may change anything. */
  access: LinkRole;
  /** May present itself as the agent or the connector (personal tokens, and anyone in local mode). */
  trusted: boolean;
  /** Language of the peer's editor: the auto version is named in the one of who last changed the document. */
  lang?: Lang;
}

interface Peer extends PeerInfo {
  awarenessIds: Set<number>;
  /** How often it may ask for the whole document. A client does it once, when it connects. */
  asks: TokenBucket;
}

/** The writes a room makes. */
export type RoomStore = Pick<DocStore, 'append' | 'compact' | 'saveVersion' | 'setKind' | 'since' | 'touch'>;

/** Some changes of a document are not in the database yet. The room keeps them and tries again. */
export class NotStored extends Error {
  constructor(cause: unknown) {
    super('La base no guardó los últimos cambios.', { cause });
  }
}

export interface RoomOptions {
  store: RoomStore;
  autoVersionMs: number;
  compactEvery: number;
  flushMs: number;
  flushEvery: number;
  relayMs: number;
  maxDocBytes: number;
  /** While the database is away: whether the server still has memory for changes that it cannot store. Default: always. */
  mayKeepMore?: () => boolean;
  /** Another server deleted the document: the room stores nothing more. */
  onGone?: () => void;
}

interface AwarenessChange {
  added: number[];
  updated: number[];
  removed: number[];
}

/** Changes that wait to be stored together. */
interface Batch {
  updates: Uint8Array[];
  bytes: number;
  /** Who made them; null when they are of several people, or of the server. */
  userId: string | null;
  /** False when it only has what the server does to the notes: then the document keeps its last edit time. */
  isEdit: boolean;
}

interface AwarenessEntry {
  clientId: number;
  clock: number;
  state: string;
}

/** documents.updated_at is written at most this often while a room is busy. */
const TOUCH_MS = 30_000;
/** Waits between the tries to store what the database did not take: each one is the double of the one before. */
const FIRST_RETRY_MS = 250;
const MAX_RETRY_MS = 10_000;
/** A write that takes longer than this is told to the people as one that failed. */
const SLOW_MS = 3000;
const MAX_AWARENESS_STATE = 4096;
const ASKS_PER_SECOND = 1;
const ASKS_AT_ONCE = 5;
const MAX_AWARENESS_IDS = 4;
const RESERVED_USERS = new Set(['agent', 'link']);

/** What happens to an update of a view or comment peer: applied, ignored (it changes nothing), or refused. */
type Verdict = 'apply' | 'noop' | 'denied';

const autoVersionName = (at: Date): string => cloudTexts().names.autoVersion(at.toISOString().slice(0, 16).replace('T', ' '));
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A document open in memory: relays the y-websocket protocol between its peers and persists the updates in batches. */
export class Room {
  readonly awareness: awarenessProtocol.Awareness;
  readonly peers = new Map<PeerSocket, Peer>();
  /** Author of updates made by the server itself (restore, rename). */
  actor: string | null = null;
  discarded = false;
  /** Changes since the room opened, and how many of them the last automatic version has. */
  private edits = 0;
  private versionedEdits = 0;
  /** The write under way: one at a time, so the numbers of the history go up in order. */
  private writing: Promise<void> | undefined;
  private writingBytes = 0;
  /** Somebody waits for all that came, so the write does not leave the last changes for the next batch. */
  private isAwaited = false;
  /** Writes that failed in a row. */
  private failures = 0;
  /** False while the people know that the database did not take, or did not answer about, a change. */
  private hasToldStored = true;
  /** Another server stored changes that this one could not read yet. */
  private isBehind = false;
  /** A write failed without an answer: the database may have it after all, with a number this room did not see. */
  private isUnsure = false;
  private hasWarnedOfOther = false;
  private lang: Lang = 'es';
  private lastVersionAt = Date.now();
  private batch: Batch | undefined;
  /** Waits to write the batch, or to try again after a failure. */
  private flushTimer: NodeJS.Timeout | undefined;
  private touchedAt = 0;
  private untouched = false;
  /** Upper bound of the encoded state; recomputed when it nears the limit and at each compaction. */
  private size: number;
  private readonly relay: Relay;
  private readonly cursors: CursorRelay;
  /** The page each client is on, to notice when it goes to another one. */
  private readonly pages = new Map<number, string | null>();
  private readonly awarenessOwners = new Map<number, PeerSocket>();
  private readonly logger = new Logger('sync');
  /** The notes written since the last `pruneNotes`. */
  private readonly newNotes = new Set<string>();
  /**
   * Copy of the document that updates of view and comment peers are tried on before they reach it. Made on first use
   * and kept in step with every applied update; a refused update spoils it, so it is dropped and made again.
   */
  private probe: Y.Doc | undefined;
  /** The diagram after the last transaction, kept while the document has a shared text: the base the texts follow from. */
  private model: JsonObject | undefined;
  /** The diagram changed since `model` and the texts do not have it yet: they get it once per relay window. `author` is null when several people made it. */
  private toFollow: { author: string | null } | undefined;

  constructor(
    readonly id: string,
    readonly doc: Y.Doc,
    private seq: number,
    private sinceSnapshot: number,
    private readonly opts: RoomOptions,
  ) {
    this.size = this.state().length;
    this.awareness = new awarenessProtocol.Awareness(doc);
    this.awareness.setLocalState(null);
    this.relay = new Relay(this.peers, doc, this.awareness, () => relayWindow(this.peers.size, opts.relayMs), () => this.followNow());
    this.cursors = new CursorRelay({
      peers: this.peers,
      ownerOf: (client) => this.awarenessOwners.get(client),
      pageOf: (client) => this.pages.get(client) ?? null,
      pageSeenBy: (socket) => this.pageSeenBy(socket),
    });
    doc.on('update', (update: Uint8Array, origin: unknown) => this.onUpdate(update, origin));
    doc.getMap(DOC_ROOT).observeDeep((events, tr) => this.addSharedContainers(events, tr));
    doc.getMap(DOC_RENAMES).observe((event) => {
      if (event.transaction.origin !== NOTES_ORIGIN) for (const key of event.keysChanged) this.newNotes.add(key);
    });
    doc.on('afterTransaction', (tr: Y.Transaction) => this.followDiagram(tr));
    this.awareness.on('update', (change: AwarenessChange, origin: unknown) => this.onAwareness(change, origin));
  }

  content(): JsonObject {
    return yjsSync.readDoc(this.doc);
  }

  /** The whole document, with its texts up to date. */
  state(): Uint8Array {
    this.followNow();
    return Y.encodeStateAsUpdate(this.doc);
  }

  add(socket: PeerSocket, info: PeerInfo): void {
    this.peers.set(socket, { ...info, awarenessIds: new Set(), asks: new TokenBucket(ASKS_PER_SECOND, ASKS_AT_ONCE) });
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(encoder, this.doc);
    socket.send(encoding.toUint8Array(encoder));
    const clients = [...this.awareness.getStates().keys()];
    if (clients.length > 0) socket.send(awarenessMessage(this.awareness, clients));
    if (!this.isStored) socket.send(storedMessage(false));
    this.cursors.join(socket);
  }

  remove(socket: PeerSocket): void {
    const peer = this.peers.get(socket);
    if (!peer) return;
    this.peers.delete(socket);
    this.relay.forget(socket);
    this.cursors.leave(socket);
    awarenessProtocol.removeAwarenessStates(this.awareness, [...peer.awarenessIds], null);
  }

  /** Handles one message of `socket`. A message that does not decode closes that socket and nothing else. */
  receive(socket: PeerSocket, message: Uint8Array): void {
    const peer = this.peers.get(socket);
    if (!peer) return;
    try {
      this.handle(socket, peer, message);
    } catch (err) {
      this.logger.warn(`Mensaje inválido de ${peer.userId} en ${this.id}: ${errorMessage(err)}`);
      socket.close(CLOSE.invalid, 'Mensaje invalido');
    }
  }

  /** False while the database did not take a change that it was asked to store. */
  get isStored(): boolean {
    return this.hasToldStored;
  }

  /** Memory of the changes that wait for the database. */
  get unstoredBytes(): number {
    return this.writingBytes + (this.batch?.bytes ?? 0);
  }

  /** Resolves once every update received so far is stored; rejects with NotStored when the database does not take them now. */
  flush(): Promise<void> {
    if (!this.discarded) this.followNow();
    if (this.discarded || (!this.batch && !this.writing && !this.isBehind)) return Promise.resolve();
    this.isAwaited = true;
    return (this.writing ??= this.write());
  }

  /** Last writes before the room leaves memory: the auto version if due, the last edit time and the document kind. */
  async finish(): Promise<void> {
    if (!this.discarded) this.pruneNotes();
    await this.flush();
    if (this.discarded) return;
    await this.autoVersion();
    if (this.untouched) {
      this.untouched = false;
      await this.opts.store.touch(this.id);
    }
    await this.opts.store.setKind(this.id, kindOf(this.content()));
  }

  /** Old notes hold what people deleted. `unknownAt`: when the ones that have no time were written, at the latest; `all`: also the new ones. */
  pruneNotes(options: { unknownAt?: number; all?: boolean } = {}): void {
    yjsSync.pruneNotes(this.doc, { ...options, rewritten: this.newNotes }, NOTES_ORIGIN);
    this.newNotes.clear();
  }

  /** Closes the peers that `match` picks; returns how many. */
  closePeers(match: (peer: PeerInfo) => boolean = () => true, code?: number, reason?: string): number {
    this.relay.flush();
    const picked = [...this.peers].filter(([, peer]) => match(peer));
    for (const [socket] of picked) socket.close(code, reason);
    return picked.length;
  }

  destroy(): void {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.relay.stop();
    this.cursors.stop();
    this.dropProbe();
    this.awareness.destroy();
    this.doc.destroy();
  }

  private handle(socket: PeerSocket, peer: Peer, message: Uint8Array): void {
    const decoder = decoding.createDecoder(message);
    const type = decoding.readVarUint(decoder);
    if (type === MESSAGE_AWARENESS) return this.receiveAwareness(socket, peer, decoding.readVarUint8Array(decoder));
    if (type === MESSAGE_CURSOR) return this.receiveCursor(socket, message.subarray(decoder.pos));
    if (type !== MESSAGE_SYNC) return;
    const step = decoding.readVarUint(decoder);
    if (step === syncProtocol.messageYjsSyncStep1) {
      if (socket.buffered > MAX_BUFFERED_BYTES || !peer.asks.take()) return socket.close(CLOSE.policy, 'Demasiados mensajes');
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.readSyncStep1(decoder, encoder, this.doc);
      socket.send(encoding.toUint8Array(encoder));
      return;
    }
    if (step !== syncProtocol.messageYjsSyncStep2 && step !== syncProtocol.messageYjsUpdate) return;
    const update = decoding.readVarUint8Array(decoder);
    if (!this.isStored && this.opts.mayKeepMore?.() === false) {
      // The browser keeps the change and sends it again when it comes back.
      socket.close(CLOSE.restart, NO_ROOM_TO_KEEP);
      return;
    }
    if (!this.fits(update)) {
      socket.close(CLOSE.tooBig, 'Documento demasiado grande');
      return;
    }
    const verdict = peer.access === 'edit' ? 'apply' : this.vet(peer, update);
    if (verdict === 'denied') return this.deny(socket);
    if (verdict !== 'apply') return;
    // Who types must find in the text what the diagram already said.
    if (this.toFollow && reachesTexts(this.doc, update)) this.followNow();
    Y.applyUpdate(this.doc, update, socket);
  }

  /**
   * What to do with the update of a view or comment peer. One that changes nothing is ignored (the state a client sends
   * back on connect); a comment peer's other updates are tried on the probe and may change only comment lists, as
   * commentEditAllowed says; anything else is refused.
   */
  private vet(peer: Peer, update: Uint8Array): Verdict {
    if (changesNothing(this.doc, update)) return 'noop';
    if (peer.access !== 'comment') return 'denied';
    const probe = (this.probe ??= this.copy());
    const before = commentLists(probe);
    const roots = probe.share.size;
    const seen: { tr?: Y.Transaction } = {};
    probe.transact((tr) => {
      seen.tr = tr;
      Y.applyUpdate(probe, update);
    });
    const { tr } = seen;
    const complete = tr !== undefined && probe.store.pendingStructs === null && probe.store.pendingDs === null && probe.share.size === roots;
    if (complete && onlyCommentPaths(probe, tr.changed) && commentEditAllowed(peer.userName, before, commentLists(probe))) return 'apply';
    this.dropProbe();
    return 'denied';
  }

  /** Tells the client its change was refused (y-protocols auth) and hangs up, so it reconnects from the stored state. */
  private deny(socket: PeerSocket): void {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_AUTH);
    authProtocol.writePermissionDenied(encoder, 'No tienes permiso para hacer este cambio.');
    socket.send(encoding.toUint8Array(encoder));
    socket.close(CLOSE.policy, 'Sin permiso para editar');
  }

  private copy(): Y.Doc {
    const probe = new Y.Doc();
    Y.applyUpdate(probe, this.state());
    return probe;
  }

  private dropProbe(): void {
    this.probe?.destroy();
    this.probe = undefined;
  }

  private fits(update: Uint8Array): boolean {
    const max = this.opts.maxDocBytes;
    if (this.size + update.length <= max) return true;
    this.size = this.state().length;
    return this.size + update.length <= max;
  }

  private receiveCursor(socket: PeerSocket, body: Uint8Array): void {
    const message = readCursorMessage(body);
    if (message.kind === 'view') this.cursors.look(socket, message.view);
    else this.cursors.point(socket, message.sample);
  }

  /** The page of the socket's tab; undefined while its awareness has not come. */
  private pageSeenBy(socket: RelaySocket): string | null | undefined {
    const [client] = this.peers.get(socket as PeerSocket)?.awarenessIds ?? [];
    return client === undefined ? undefined : (this.pages.get(client) ?? null);
  }

  /** Keeps only the entries of client ids this socket owns (or new ones, up to a few), with the user of its session. */
  private receiveAwareness(socket: PeerSocket, peer: Peer, update: Uint8Array): void {
    const decoder = decoding.createDecoder(update);
    const count = decoding.readVarUint(decoder);
    const kept: AwarenessEntry[] = [];
    let claimed = peer.awarenessIds.size;
    for (let i = 0; i < count; i++) {
      const entry: AwarenessEntry = { clientId: readUint(decoder), clock: readUint(decoder), state: decoding.readVarString(decoder) };
      const owner = this.ownerFor(entry.clientId, socket, peer);
      if (owner !== undefined && owner !== socket) continue;
      if (owner === undefined && claimed >= MAX_AWARENESS_IDS) continue;
      const state = this.presenceOf(peer, entry.state);
      if (state === undefined) continue;
      if (owner === undefined) claimed += 1;
      kept.push({ ...entry, state });
    }
    if (kept.length === 0) return;
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, kept.length);
    for (const e of kept) {
      encoding.writeVarUint(encoder, e.clientId);
      encoding.writeVarUint(encoder, e.clock);
      encoding.writeVarString(encoder, e.state);
    }
    awarenessProtocol.applyAwarenessUpdate(this.awareness, encoding.toUint8Array(encoder), socket);
  }

  /**
   * The socket a client id belongs to. A tab whose network dropped comes back on a new socket before the server notices
   * that the old one is dead: the same session takes its id along.
   */
  private ownerFor(client: number, socket: PeerSocket, peer: Peer): PeerSocket | undefined {
    const owner = this.awarenessOwners.get(client);
    if (owner === undefined || owner === socket) return owner;
    const old = this.peers.get(owner);
    if (old && old.sessionToken !== peer.sessionToken) return owner;
    old?.awarenessIds.delete(client);
    this.awarenessOwners.delete(client);
    return undefined;
  }

  /**
   * The awareness state with `user.id` and `user.name` of the peer's session; undefined drops it. A live gesture has
   * its own size budget and is kept only when valid and sent by someone who may edit the drawing.
   */
  private presenceOf(peer: Peer, raw: string): string | undefined {
    if (raw.length > MAX_AWARENESS_STATE + MAX_GESTURE_CHARS) return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null) return raw;
    if (!isRecord(parsed)) return undefined;
    const { gesture, ...state } = parsed;
    const kept = peer.access === 'edit' ? boundGesture(gesture) : undefined;
    if (JSON.stringify(state).length > MAX_AWARENESS_STATE) return undefined;
    const user = isRecord(state.user) ? state.user : {};
    const trusted = peer.trusted && typeof user.id === 'string' && RESERVED_USERS.has(user.id);
    return JSON.stringify({ ...state, user: trusted ? user : { ...user, id: peer.userId, name: peer.userName }, ...(kept ? { gesture: kept } : {}) });
  }

  private onUpdate(update: Uint8Array, origin: unknown): void {
    if (this.probe) Y.applyUpdate(this.probe, update);
    this.relay.update(update, origin);
    // Two people adding the first comment of a new page at once must already share its list.
    if (origin === SHARED_ORIGIN) this.relay.flush();
    const author = origin instanceof TextOrigin ? origin.author : (this.peers.get(origin as PeerSocket)?.userId ?? this.actor);
    const peer = this.peers.get(origin as PeerSocket);
    if (peer || this.actor) this.lang = peer?.lang ?? uiLang();
    this.size += update.length;
    if (origin !== NOTES_ORIGIN) this.edits += 1;
    if (origin !== STORED_ORIGIN) this.addToBatch(update, author, origin !== NOTES_ORIGIN);
  }

  /**
   * Gives a diagram that appeared in this transaction (a new page) its shared containers right away, as a server change,
   * so two people adding its first comment or position at once both land in the same list. Looks only at what changed.
   */
  private addSharedContainers(events: Y.YEvent<Y.AbstractType<unknown>>[], tr: Y.Transaction): void {
    if (tr.origin === SHARED_ORIGIN || tr.origin === STORED_ORIGIN || tr.origin === NOTES_ORIGIN) return;
    const touched = new Set<Y.AbstractType<unknown>>();
    const add = (value: unknown): void => {
      if (value instanceof Y.AbstractType) touched.add(value);
    };
    for (const event of events) {
      const { target } = event;
      if (target instanceof Y.Map) {
        for (const [key, { action }] of event.keys) {
          if (key === 'type' || key in SHARED_CONTAINERS) add(target);
          else if (action !== 'delete') add(target.get(key));
        }
      } else if (target instanceof Y.Array) {
        for (const item of event.changes.added) for (const value of item.content.getContent() as unknown[]) add(value);
      }
    }
    if (touched.size > 0) yjsSync.ensureContainersIn(this.doc, touched, SHARED_ORIGIN);
  }

  /** Notes a change of the diagram that left the shared texts alone (the agent, the connector, a restore, a comment). */
  private followDiagram(tr: Y.Transaction): void {
    const texts = this.doc.getMap(DOC_SOURCE);
    if (texts.size === 0) {
      this.model = undefined;
      this.toFollow = undefined;
      return;
    }
    const changed = [...tr.changedParentTypes.keys()];
    if (!changed.some((type) => Object.is(type, this.doc.getMap(DOC_ROOT)))) {
      if (!this.toFollow) this.model ??= this.content();
      return;
    }
    if (tr.origin === STORED_ORIGIN || changed.some((type) => Object.is(type, texts))) {
      if (!this.toFollow) this.model = this.content();
      return;
    }
    const author = this.peers.get(tr.origin as PeerSocket)?.userId ?? this.actor;
    this.toFollow = { author: this.toFollow && this.toFollow.author !== author ? null : author };
  }

  /**
   * Writes the noted changes into each text with the fewest edits, so the carets of people typing there stay on their
   * letters. The room is the only one that does it; a text that does not parse is left to whoever is typing it.
   */
  private followNow(): void {
    const { toFollow, model: before } = this;
    if (!toFollow) return;
    this.toFollow = undefined;
    this.model = this.content();
    followDiagramInTexts(this.doc, before, this.model, new TextOrigin(toFollow.author));
  }

  private addToBatch(update: Uint8Array, userId: string | null, isEdit: boolean): void {
    const batch = (this.batch ??= { updates: [], bytes: 0, userId, isEdit });
    if (batch.userId !== userId) batch.userId = null;
    batch.isEdit ||= isEdit;
    batch.updates.push(update);
    batch.bytes += update.length;
    // After a failure, the next try is already on its way.
    if (this.failures > 0) return;
    if (batch.updates.length >= this.opts.flushEvery) this.writeSoon();
    else this.flushTimer ??= setTimeout(() => this.writeSoon(), this.opts.flushMs);
  }

  private writeSoon(): void {
    this.flushTimer = undefined;
    // Stored together: a room that is opened again finds the texts as the diagram.
    this.followNow();
    // `write` logged the failure and set the next try.
    (this.writing ??= this.write()).catch(() => undefined);
  }

  /** Stores the batches, one row each; one that is not full waits its time, unless somebody waits for it. What the database does not take stays, for the next try. */
  private async write(): Promise<void> {
    let isDue = true;
    try {
      while (!this.discarded && (isDue || this.isBehind)) {
        clearTimeout(this.flushTimer);
        this.flushTimer = undefined;
        const { batch } = this;
        this.batch = undefined;
        this.writingBytes = batch?.bytes ?? 0;
        const slow = setTimeout(() => this.tell(false), SLOW_MS);
        try {
          if (batch) await this.store(batch);
          if (this.isBehind) await this.catchUp();
        } catch (err) {
          this.retryLater(err);
          throw new NotStored(err);
        } finally {
          clearTimeout(slow);
          this.writingBytes = 0;
        }
        this.settled();
        await this.tidy();
        isDue = this.isBatchDue();
      }
    } finally {
      this.writing = undefined;
      this.isAwaited = false;
      if (this.batch && !this.discarded) this.flushTimer ??= setTimeout(() => this.writeSoon(), this.opts.flushMs);
    }
  }

  /** Whether what came during the last write goes now, and not with the next batch. */
  private isBatchDue(): boolean {
    return this.batch !== undefined && (this.isAwaited || this.batch.updates.length >= this.opts.flushEvery);
  }

  private async store(batch: Batch): Promise<void> {
    const now = Date.now();
    const touch = batch.isEdit && now - this.touchedAt >= TOUCH_MS;
    let seq: number | undefined;
    try {
      const update = batch.updates.length === 1 ? batch.updates[0] : Y.mergeUpdates(batch.updates);
      if (!update) return;
      // Merged once: a try that fails does not merge them all again.
      batch.updates = [update];
      seq = await this.opts.store.append(this.id, update, batch.userId, touch);
    } catch (err) {
      this.keep(batch);
      this.isUnsure = true;
      throw err;
    }
    if (seq === undefined) return this.gone();
    if (touch) this.touchedAt = now;
    if (batch.isEdit) this.untouched = !touch;
    this.sinceSnapshot += 1;
    if (seq === this.seq + 1) this.seq = seq;
    else this.isBehind = true;
  }

  /** Puts back a batch that was not stored, before what came after it. It never takes more memory than the whole document. */
  private keep(batch: Batch): void {
    const later = this.batch;
    const updates = [...batch.updates, ...(later?.updates ?? [])];
    const userId = !later || later.userId === batch.userId ? batch.userId : null;
    let bytes = updates.reduce((sum, u) => sum + u.length, 0);
    // `size` is an upper bound, which counts what was written over since.
    if (bytes > this.size / 2) {
      const state = this.state();
      this.size = state.length;
      if (bytes > state.length) {
        updates.splice(0, updates.length, state);
        bytes = state.length;
      }
    }
    this.batch = { updates, bytes, userId, isEdit: batch.isEdit || (later?.isEdit ?? false) };
  }

  /** Reads what another server stored: its people see the same, and a compaction here does not lose it. */
  private async catchUp(): Promise<void> {
    if (!this.isUnsure && !this.hasWarnedOfOther) {
      this.hasWarnedOfOther = true;
      this.logger.warn(`Otro servidor guarda cambios del documento ${this.id} en esta base. No se pierde ninguno, pero la gente de cada servidor ve tarde los del otro: deja uno solo.`);
    }
    const { updates, seq } = await this.opts.store.since(this.id, this.seq);
    if (this.discarded) return;
    this.followNow();
    this.doc.transact(() => {
      for (const update of updates) Y.applyUpdate(this.doc, update);
    }, STORED_ORIGIN);
    this.seq = Math.max(this.seq, seq);
    this.sinceSnapshot += updates.length;
    this.isBehind = false;
    this.isUnsure = false;
  }

  private retryLater(err: unknown): void {
    if (this.discarded) return;
    if (this.failures === 0) this.logger.error(`No se pudo guardar el documento ${this.id}, se reintenta: ${errorMessage(err)}`);
    this.tell(false);
    const wait = Math.min(FIRST_RETRY_MS * 2 ** this.failures, MAX_RETRY_MS);
    this.failures += 1;
    clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.writeSoon(), wait);
  }

  private settled(): void {
    if (this.discarded) return;
    if (this.failures > 0) this.logger.warn(`El documento ${this.id} ya está guardado.`);
    this.failures = 0;
    this.tell(true);
  }

  private tell(stored: boolean): void {
    if (stored === this.hasToldStored) return;
    this.hasToldStored = stored;
    for (const socket of this.peers.keys()) socket.send(storedMessage(stored));
  }

  /** The document was deleted by another server. */
  private gone(): void {
    this.discarded = true;
    this.closePeers(undefined, CLOSE.gone, DOC_DELETED);
    this.opts.onGone?.();
  }

  /** What follows a write, when it is due. Without it nothing is lost, so a failure waits for the next write. */
  private async tidy(): Promise<void> {
    if (this.discarded) return;
    try {
      if (this.sinceSnapshot >= this.opts.compactEvery && !this.isBehind) {
        this.pruneNotes();
        const state = this.state();
        this.size = state.length;
        if (await this.opts.store.compact(this.id, this.seq, state)) this.sinceSnapshot = 0;
        else this.isBehind = true;
      }
      await this.autoVersion();
    } catch (err) {
      this.logger.warn(`No se pudo ordenar la historia del documento ${this.id}: ${errorMessage(err)}`);
    }
  }

  private async autoVersion(): Promise<void> {
    const now = Date.now();
    const { edits } = this;
    if (edits === this.versionedEdits || now - this.lastVersionAt < this.opts.autoVersionMs) return;
    await this.opts.store.saveVersion({ docId: this.id, name: speakIn(this.lang, () => autoVersionName(new Date(now))), auto: true, state: this.state(), userId: null });
    this.lastVersionAt = now;
    this.versionedEdits = edits;
  }

  private onAwareness({ added, updated, removed }: AwarenessChange, origin: unknown): void {
    const peer = this.peers.get(origin as PeerSocket);
    if (peer) {
      // A tab that reconnects keeps its client id, and the awareness calls that an update.
      for (const id of [...added, ...updated]) {
        if (this.awarenessOwners.has(id) || !this.awareness.getStates().has(id)) continue;
        peer.awarenessIds.add(id);
        this.awarenessOwners.set(id, origin as PeerSocket);
      }
    }
    for (const id of removed) {
      const owner = this.awarenessOwners.get(id);
      if (owner) this.peers.get(owner)?.awarenessIds.delete(id);
      this.awarenessOwners.delete(id);
    }
    this.relay.presence([...added, ...updated, ...removed]);
    this.cursors.forget(removed);
    for (const id of removed) this.pages.delete(id);
    for (const id of [...added, ...updated]) {
      const state = this.awareness.getStates().get(id);
      if (!state) continue;
      const page = typeof state.page === 'string' ? state.page : null;
      if (this.pages.get(id) === page) continue;
      this.pages.set(id, page);
      this.cursors.turnedPage(id);
    }
  }
}
