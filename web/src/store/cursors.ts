import { CursorTrack, type TrackSample } from '../components/canvas/cursor-track';
import type { Point } from 'oak-format/engine/model/model.js';

/** Without news for this long, a pointer that comes without its author's clock has stopped. */
const QUIET_MS = 100;

/** The pointers of the others, by client id. Outside React and zustand: they change on every frame. */
const tracks = new Map<string, CursorTrack>();
const quiet = new Map<string, ReturnType<typeof setTimeout>>();
const listeners = new Set<() => void>();

const changed = (): void => {
  for (const listener of listeners) listener();
};

export const cursorTrack = (clientId: string): CursorTrack | undefined => tracks.get(clientId);

export function moveCursor(clientId: string, sample: TrackSample, now: number = performance.now()): void {
  let track = tracks.get(clientId);
  if (!track) {
    track = new CursorTrack();
    tracks.set(clientId, track);
  }
  track.push(sample, now);
  changed();
}

/** A pointer known only by where it is now (the file server's presence): its samples get the time they arrive. */
export function followCursor(clientId: string, point: Point): void {
  moveCursor(clientId, { ...point, t: performance.now(), rest: false });
  clearTimeout(quiet.get(clientId));
  quiet.set(
    clientId,
    setTimeout(() => {
      quiet.delete(clientId);
      moveCursor(clientId, { ...point, t: performance.now(), rest: true });
    }, QUIET_MS),
  );
}

/** How long until the pointer of `clientId` gets on screen to the last place it sent: a drag that comes now belongs there. */
export const cursorPending = (clientId: string): number => tracks.get(clientId)?.pending(performance.now()) ?? 0;

export function dropCursor(clientId: string): void {
  clearTimeout(quiet.get(clientId));
  quiet.delete(clientId);
  if (tracks.delete(clientId)) changed();
}

export function resetCursors(): void {
  for (const timer of quiet.values()) clearTimeout(timer);
  quiet.clear();
  if (tracks.size === 0) return;
  tracks.clear();
  changed();
}

/** Calls `listener` whenever a pointer gets a new place, appears or goes. */
export function onCursors(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
