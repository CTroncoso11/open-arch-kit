import * as encoding from 'lib0/encoding';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as syncProtocol from 'y-protocols/sync';
import * as Y from 'yjs';
import { pace } from '../../../src/cursors.js';
import { MESSAGE_AWARENESS, MESSAGE_SYNC } from '../../../src/sync/protocol.js';


/** A peer with more than this waiting in its connection gets nothing new until it drains; then it gets what it missed. */
export const MAX_BUFFERED_BYTES = 1024 * 1024;

/** Up to this many people every change leaves at once. */
const AT_ONCE = 4;
/** A slow peer is looked at again this often, at least. */
const MIN_RETRY_MS = 20;

/** How long a room of `people` gathers changes: the fewer they are, the less there is to save and the sooner they go. */
export const relayWindow = (people: number, maxMs: number): number => (people <= AT_ONCE ? 0 : pace(people, 0, maxMs));

/** Where the relay delivers: `buffered` is what the connection has not sent yet, in bytes. */
export interface RelaySocket {
  readonly buffered: number;
  send(message: Uint8Array): void;
}

/** What a slow peer has: the document up to `vector`, without `edits`. */
interface Behind {
  vector: Uint8Array;
  edits: Uint8Array | undefined;
}

function updateMessage(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export function awarenessMessage(awareness: awarenessProtocol.Awareness, clients: number[]): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
  encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, clients));
  return encoding.toUint8Array(encoder);
}

/**
 * Tells the peers of a room about its changes. Each send costs the same whatever it carries, and a room makes one per
 * peer, so the changes that follow another within the window wait and go together: the first one leaves at once.
 */
export class Relay {
  private edits: Uint8Array[] = [];
  private readonly origins = new Set<unknown>();
  private readonly clients = new Set<number>();
  private readonly behind = new Map<RelaySocket, Behind>();
  private timer: NodeJS.Timeout | undefined;
  private flushedAt = -Infinity;

  constructor(
    private readonly peers: ReadonlyMap<RelaySocket, unknown>,
    private readonly doc: Y.Doc,
    private readonly awareness: awarenessProtocol.Awareness,
    private readonly windowMs: () => number,
    /** Makes the changes that follow from the ones that wait, so they go in the same message. */
    private readonly beforeFlush: () => void = () => undefined,
  ) {}

  /** `origin` made the change: it gets no copy unless other people's changes go in the same message. */
  update(update: Uint8Array, origin: unknown): void {
    this.edits.push(update);
    this.origins.add(origin);
    this.schedule();
  }

  presence(clients: number[]): void {
    for (const id of clients) this.clients.add(id);
    this.schedule();
  }

  forget(socket: RelaySocket): void {
    this.behind.delete(socket);
  }

  /** Sends what waits now. */
  flush(): void {
    // From before the changes that follow: when they are made inside another change, they come here only after this flush.
    const vector = [...this.peers.keys()].some(({ buffered }) => buffered > MAX_BUFFERED_BYTES) ? Y.encodeStateVector(this.doc) : undefined;
    this.beforeFlush();
    this.stop();
    const edits = this.edits.length > 1 ? Y.mergeUpdates(this.edits) : this.edits[0];
    const sender = this.origins.size === 1 ? [...this.origins][0] : undefined;
    const clients = [...this.clients];
    this.edits = [];
    this.origins.clear();
    this.clients.clear();
    if (this.peers.size > 0) this.deliver(edits, sender, clients, vector);
    this.flushedAt = performance.now();
    if (this.behind.size > 0) this.timer = setTimeout(() => this.flush(), Math.max(MIN_RETRY_MS, this.windowMs()));
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private schedule(): void {
    if (this.timer) return;
    const wait = this.flushedAt + this.windowMs() - performance.now();
    if (wait <= 0) this.flush();
    else this.timer = setTimeout(() => this.flush(), wait);
  }

  private deliver(edits: Uint8Array | undefined, sender: unknown, clients: number[], before: Uint8Array | undefined): void {
    const messages = [
      ...(edits ? [{ data: updateMessage(edits), except: sender }] : []),
      ...(clients.length > 0 ? [{ data: awarenessMessage(this.awareness, clients), except: undefined }] : []),
    ];
    let vector = before;
    for (const socket of this.peers.keys()) {
      const missed = this.behind.get(socket);
      if (socket.buffered > MAX_BUFFERED_BYTES) {
        if (!missed && messages.length > 0) this.behind.set(socket, { vector: (vector ??= Y.encodeStateVector(this.doc)), edits });
      } else if (missed) this.catchUp(socket, missed);
      else for (const { data, except } of messages) if (socket !== except) socket.send(data);
    }
  }

  /** The awareness goes whole, with the people who left (`meta` remembers them). */
  private catchUp(socket: RelaySocket, missed: Behind): void {
    this.behind.delete(socket);
    const since = Y.encodeStateAsUpdate(this.doc, missed.vector);
    socket.send(updateMessage(missed.edits ? Y.mergeUpdates([missed.edits, since]) : since));
    const known = [...this.awareness.meta.keys()];
    if (known.length > 0) socket.send(awarenessMessage(this.awareness, known));
  }
}
