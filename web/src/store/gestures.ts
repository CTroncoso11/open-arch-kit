import { create } from 'zustand';
import { GESTURE_HOLD_MS, GESTURE_STALE_MS, type GestureFrame, type GestureKind, type GestureText } from '../../../src/gesture.ts';

/** Another person's gesture in progress, as last received. */
export interface RemoteGesture {
  clientId: string;
  /** The file it happens on (in collaborative mode, the room's document). */
  file: string;
  frame: GestureFrame;
  /** When it last arrived (local clock): it goes stale after GESTURE_STALE_MS, or GESTURE_HOLD_MS once ended. */
  at: number;
  /** How many renders of the document had happened when its first frame arrived. */
  renders: number;
  /** Its author's change of the document comes under the same client id, so the drag stays until that very change is drawn. */
  signed: boolean;
}

interface GesturesState {
  /** Gestures of the others, by client id; never written per frame anywhere React renders. */
  remote: Record<string, RemoteGesture>;
  /** Text this tab is typing on the canvas (or in the id field), shown live to the others. */
  draft: GestureText | undefined;
  /** `signed`: see RemoteGesture. `wait`: how long to hold the frame back, so a drag moves with its author's pointer, which plays a moment late. */
  receive: (clientId: string, file: string, frame: GestureFrame | null, now?: number, wait?: number, signed?: boolean) => void;
  drop: (clientId: string) => void;
  /** `clientId` changed the document, whose text here is still `text`: a drag of theirs ends with the first render of a newer one. */
  changed: (clientId: string, text: string) => void;
  /** `text` is drawn: removes the gestures whose change is in it, and the stale ones. */
  release: (now?: number, text?: string) => void;
  sweep: (now?: number) => void;
  reset: () => void;
  setDraft: (draft: GestureText | undefined) => void;
}

/** Highest frame number seen per client, kept after its gesture ends so a late frame cannot bring it back. */
const lastSeq = new Map<string, number>();
let timer: ReturnType<typeof setTimeout> | undefined;
let renders = 0;

interface Held {
  clientId: string;
  due: number;
  frame: GestureFrame | null;
  signed: boolean;
  timer: ReturnType<typeof setTimeout>;
  take: () => void;
}
/** Frames that wait for their moment, in the order they came. */
let held: Held[] = [];
/** Whose drag is over, with the last text without their change: it can come before the frame that says so, and must not be moved twice. */
const closing = new Map<string, string>();

const POINTER_KINDS: readonly GestureKind[] = ['drag', 'drop'];
const byPointer = (frame: GestureFrame | null | undefined): boolean => !!frame && POINTER_KINDS.includes(frame.kind);

const expiry = (g: RemoteGesture): number => g.at + (g.frame.end ? GESTURE_HOLD_MS : GESTURE_STALE_MS);

function without(remote: Record<string, RemoteGesture>, keep: (g: RemoteGesture) => boolean): Record<string, RemoteGesture> {
  const out: Record<string, RemoteGesture> = {};
  let changed = false;
  for (const [id, g] of Object.entries(remote)) {
    if (keep(g)) out[id] = g;
    else changed = true;
  }
  return changed ? out : remote;
}

export const useGestures = create<GesturesState>()((set, get) => {
  const schedule = (): void => {
    clearTimeout(timer);
    const next = Math.min(...Object.values(get().remote).map(expiry));
    if (Number.isFinite(next)) timer = setTimeout(() => get().sweep(), Math.max(0, next - Date.now()));
  };
  const put = (remote: Record<string, RemoteGesture>): void => {
    if (remote === get().remote) return;
    set({ remote });
    schedule();
  };
  /** Takes the frames of one person (or of everybody) out of the wait. */
  const unhold = (clientId?: string): Held[] => {
    const out = held.filter((h) => clientId === undefined || h.clientId === clientId);
    for (const h of out) clearTimeout(h.timer);
    held = held.filter((h) => !out.includes(h));
    return out;
  };
  /** The change a gesture ends with is on screen already, as far as this tab can tell. */
  const isDrawn = (g: RemoteGesture): boolean => !(g.signed && byPointer(g.frame)) && g.renders !== renders;
  const accept = (clientId: string, file: string, frame: GestureFrame | null, now: number, signed: boolean): void => {
    const { remote } = get();
    if (frame === null) return put(without(remote, (g) => g.clientId !== clientId));
    if (frame.seq <= (lastSeq.get(clientId) ?? -1)) return;
    lastSeq.set(clientId, frame.seq);
    if (frame.end === 'cancel' || (frame.end && !(clientId in remote))) return put(without(remote, (g) => g.clientId !== clientId));
    const before = remote[clientId];
    if (frame.end === 'commit' && before && isDrawn(before)) return put(without(remote, (g) => g.clientId !== clientId));
    put({ ...remote, [clientId]: { clientId, file, frame, at: now, renders: before && !before.frame.end ? before.renders : renders, signed } });
  };
  return {
    remote: {},
    draft: undefined,

    receive(clientId, file, frame, now = Date.now(), wait = 0, signed = false) {
      // Still dragging after the change: it was another one (a key pressed meanwhile).
      if (frame && !frame.end) closing.delete(clientId);
      const due = Math.max(now + wait, held.findLast((h) => h.clientId === clientId)?.due ?? 0);
      const shown = get().remote[clientId];
      const drawn = frame?.end === 'commit' && shown !== undefined && isDrawn(shown);
      if (due <= now || drawn) {
        for (const h of unhold(clientId)) h.take();
        return accept(clientId, file, frame, now, signed);
      }
      const item: Held = {
        clientId,
        due,
        frame,
        signed,
        take: () => accept(clientId, file, frame, due, signed),
        timer: setTimeout(() => {
          held = held.filter((h) => h !== item);
          item.take();
        }, due - now),
      };
      held.push(item);
    },

    drop(clientId) {
      closing.delete(clientId);
      unhold(clientId);
      put(without(get().remote, (g) => g.clientId !== clientId));
    },

    changed(clientId, text) {
      const frame = held.findLast((h) => h.clientId === clientId)?.frame ?? get().remote[clientId]?.frame;
      if (byPointer(frame) && !closing.has(clientId)) closing.set(clientId, text);
    },

    release(now = Date.now(), text = '') {
      for (const [id, before] of closing) if (text !== before) get().drop(id);
      const ended = held.filter((h) => h.frame?.end && !(h.signed && byPointer(h.frame)));
      for (const id of new Set(ended.map((h) => h.clientId))) for (const h of unhold(id)) h.take();
      renders++;
      put(without(get().remote, (g) => (!g.frame.end || (g.signed && byPointer(g.frame))) && expiry(g) > now));
    },

    sweep: (now = Date.now()) => put(without(get().remote, (g) => expiry(g) > now)),

    reset() {
      clearTimeout(timer);
      unhold();
      closing.clear();
      lastSeq.clear();
      renders = 0;
      set({ remote: {} });
    },

    setDraft: (draft) => set({ draft }),
  };
});
