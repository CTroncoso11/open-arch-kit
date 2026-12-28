import { encodeSample, samplesMessage, type CursorSample } from '../../../src/cursors.js';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import type { RelaySocket } from './relay.js';

const MAX_WINDOW_MS = 100;
/** Up to this many people a move leaves at once. */
const AT_ONCE = 4;
/** Each round costs at most one message per person: a frame or so in a small room, slower as it fills. */
const windowFor = (people: number): number => (people <= AT_ONCE ? 0 : Math.min(MAX_WINDOW_MS, 20 + people * 0.15));
/** What was held back (cursors near the edge of a view, slow connections) is looked at again this often. */
const LATER_MS = 200;
/** A connection with this much waiting gets no cursors until it drains, and then only where each one is now. */
const MAX_BUFFERED_BYTES = 64 * 1024;
/** Around the view, in sizes of the view: cursors this near go at full pace, the ones up to `FAR` at a slow one. */
const NEAR = 0.25;
const FAR = 1;

interface Cursor extends Point {
  owner: RelaySocket;
  version: number;
  sample: CursorSample;
  encoded: Uint8Array;
}

/** The last a viewer got of a cursor. */
interface Seen extends Point {
  version: number;
}

interface Viewer {
  view: Box | undefined;
  readonly seen: Map<number, Seen>;
  /** Looks at every cursor in the next round, not only at the ones that moved. */
  rescan: boolean;
}

export interface CursorRoom {
  peers: ReadonlyMap<RelaySocket, unknown>;
  /** The socket that `client` belongs to. */
  ownerOf(client: number): RelaySocket | undefined;
  /** The page a client is on; null in a document without pages. */
  pageOf(client: number): string | null;
  /** The page a socket looks at; undefined while it has not said. */
  pageSeenBy(socket: RelaySocket): string | null | undefined;
}

const within = (view: Box, p: Point, margin: number): boolean =>
  p.x >= view.x - view.w * margin && p.x <= view.x + view.w * (1 + margin) && p.y >= view.y - view.h * margin && p.y <= view.y + view.h * (1 + margin);

/**
 * Tells each person where the pointers they can see are. Only the last place of a pointer counts, so one that moves
 * twice between rounds is sent once, and one out of sight is not sent at all: the more people, the more that saves.
 */
export class CursorRelay {
  private readonly cursors = new Map<number, Cursor>();
  private readonly viewers = new Map<RelaySocket, Viewer>();
  private readonly moved = new Set<number>();
  private timer: NodeJS.Timeout | undefined;
  private dueAt = Infinity;
  private sentAt = -Infinity;
  private laterAt = Infinity;

  constructor(private readonly room: CursorRoom) {}

  join(socket: RelaySocket): void {
    this.viewers.set(socket, { view: undefined, seen: new Map(), rescan: true });
    if (this.cursors.size > 0) this.schedule();
  }

  leave(socket: RelaySocket): void {
    this.viewers.delete(socket);
  }

  /** A sample of a client that is not the sender's is ignored. */
  point(socket: RelaySocket, sample: CursorSample): void {
    if (this.room.ownerOf(sample.client) === socket) this.put(socket, sample);
  }

  look(socket: RelaySocket, view: Box): void {
    const viewer = this.viewers.get(socket);
    if (!viewer) return;
    viewer.view = view;
    this.rescan(viewer);
  }

  /** `client` went to another page: its pointer was on the old one, so it is gone until it moves; its own tab sees other ones. */
  turnedPage(client: number): void {
    const cursor = this.cursors.get(client);
    if (cursor && cursor.sample.state !== 'gone') {
      this.put(cursor.owner, { ...cursor.sample, state: 'gone' });
      // Now, before a move on the new page takes its place.
      this.wakeAt(-Infinity);
    }
    const owner = this.room.ownerOf(client);
    const viewer = owner && this.viewers.get(owner);
    if (viewer) this.rescan(viewer);
  }

  /** The awareness says who left, so nobody needs a last message. */
  forget(clients: readonly number[]): void {
    for (const id of clients) {
      if (!this.cursors.delete(id)) continue;
      this.moved.delete(id);
      for (const { seen } of this.viewers.values()) seen.delete(id);
    }
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.dueAt = Infinity;
  }

  private put(owner: RelaySocket, sample: CursorSample): void {
    const { client, x, y } = sample;
    const version = (this.cursors.get(client)?.version ?? 0) + 1;
    this.cursors.set(client, { owner, x, y, version, sample, encoded: encodeSample(sample) });
    this.moved.add(client);
    this.schedule();
  }

  private rescan(viewer: Viewer): void {
    viewer.rescan = true;
    if (this.cursors.size > 0) this.schedule();
  }

  private schedule(): void {
    this.wakeAt(this.sentAt + windowFor(this.room.peers.size));
  }

  private wakeAt(at: number): void {
    if (at >= this.dueAt) return;
    this.stop();
    const wait = at - performance.now();
    if (wait <= 0) return this.round();
    this.dueAt = at;
    this.timer = setTimeout(() => this.round(), wait);
  }

  private round(): void {
    this.stop();
    const now = performance.now();
    const later = now >= this.laterAt;
    if (later) this.laterAt = Infinity;
    const moved = [...this.moved];
    this.moved.clear();
    let everyone: Uint8Array | undefined;
    let held = false;
    for (const [socket, viewer] of this.viewers) {
      if (socket.buffered > MAX_BUFFERED_BYTES) {
        viewer.rescan = true;
        held = true;
        continue;
      }
      const all = viewer.rescan || later;
      viewer.rescan = false;
      const picked = this.pick(socket, viewer, all ? this.cursors.keys() : moved, later);
      held ||= picked.held;
      if (picked.ids.length === 0) continue;
      // Most rooms fit in everybody's view: one message then serves all, with each one's own pointer in it.
      if (!all && picked.complete) socket.send((everyone ??= this.message(moved)));
      else socket.send(this.message(picked.ids));
    }
    this.sentAt = performance.now();
    if (held && this.laterAt === Infinity) this.laterAt = this.sentAt + LATER_MS;
    if (this.laterAt < Infinity) this.wakeAt(this.laterAt);
  }

  /** The cursors among `ids` that the viewer gets now. `held`: some wait for a later round. `complete`: it gets all but its own. */
  private pick(socket: RelaySocket, viewer: Viewer, ids: Iterable<number>, later: boolean): { ids: number[]; held: boolean; complete: boolean } {
    const page = this.room.pageSeenBy(socket);
    const picked: number[] = [];
    let held = false;
    let complete = true;
    for (const id of ids) {
      const cursor = this.cursors.get(id);
      if (!cursor || cursor.owner === socket) continue;
      const seen = viewer.seen.get(id);
      if (seen?.version === cursor.version) continue;
      const reach = this.reach(viewer.view, cursor, seen);
      const gone = cursor.sample.state === 'gone';
      if (reach === 'none' || (gone ? !seen : this.room.pageOf(id) !== page)) complete = false;
      else if (reach === 'far' && !later) {
        complete = false;
        held = true;
      } else {
        picked.push(id);
        viewer.seen.set(id, { version: cursor.version, x: cursor.x, y: cursor.y });
      }
    }
    return { ids: picked, held, complete };
  }

  /** The place the viewer last got counts too: a pointer that left the view must be seen leaving. */
  private reach(view: Box | undefined, cursor: Cursor, seen: Seen | undefined): 'near' | 'far' | 'none' {
    if (!view || cursor.sample.state === 'gone') return 'near';
    const some = (margin: number): boolean => within(view, cursor, margin) || (seen !== undefined && within(view, seen, margin));
    if (some(NEAR)) return 'near';
    return some(FAR) ? 'far' : 'none';
  }

  private message(ids: readonly number[]): Uint8Array {
    return samplesMessage(ids.flatMap((id) => this.cursors.get(id)?.encoded ?? []));
  }
}
