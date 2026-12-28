import type { JsonObject } from 'oak-format/engine/model/model.js';
import { sameJson } from '../../../src/model/list-pairs.ts';
import { currentDoc, flushCollab, useDoc } from './doc';
import { edgesOf, placesAfter } from './follow-edges';

/*
 * The connections of a diagram have no ids, only a place in its list, which any change can move. Here each one gets an
 * identity that goes with it for certain or ends: who keeps a connection while the diagram may change keeps that, and
 * asks for its place when it needs it.
 */

export type EdgeId = number;

interface Known {
  file: string | undefined;
  page: string | undefined;
  text: string;
  doc: JsonObject;
  /** The identity of each connection, by its place; the same list while none of them moves. */
  ids: readonly EdgeId[];
  places: ReadonlyMap<EdgeId, number>;
}

/** The last diagram that could be read: while the text cannot be, the drawing is still that one. */
let known: Known | undefined;
/** The change that is being shown, while it is being shown: a merge may say next that it gave other ids to some boxes. */
let lastStep: { before: Known; after: Known } | undefined;
/** The last texts: undoing gives back the same connections, and a drawing may be of one of them. */
let seen: Pick<Known, 'text' | 'ids'>[] = [];
const MAX_SEEN = 50;
let isKept = false;
let serial = 0;
const listeners = new Set<() => void>();

const announce = (): void => {
  for (const listener of listeners) listener();
};

function put(next: Known): void {
  known = next;
  const { text, ids } = next;
  seen = [...seen.filter((one) => one.text !== text), { text, ids }].slice(-MAX_SEEN);
}

/** `ids`: those of the connections that no old one is. */
function idsFrom(before: Known, places: readonly number[], ids: readonly EdgeId[]): EdgeId[] {
  const next = [...ids];
  places.forEach((place, index) => {
    const id = before.ids[index];
    if (place >= 0 && id !== undefined) next[place] = id;
  });
  return next;
}

const placesOf = (ids: readonly EdgeId[]): ReadonlyMap<EdgeId, number> => new Map(ids.map((id, place) => [id, place]));

function sync(): Known | undefined {
  const { file, page, text } = useDoc.getState();
  if (known && (known.file !== file || known.page !== page)) {
    known = undefined;
    lastStep = undefined;
    seen = [];
  }
  if (known?.text === text) return known;
  const doc = currentDoc();
  if (!doc) return known;
  const before = known;
  const now = edgesOf(doc);
  const wasKept = isKept && before?.ids.length === now.length;
  isKept = false;
  const at = { file, page, text, doc };
  if (before && (wasKept || sameJson(edgesOf(before.doc), now))) {
    put({ ...at, ids: before.ids, places: before.places });
    return known;
  }
  const old = seen.find((one) => one.text === text);
  const fresh = (): EdgeId[] => now.map(() => ++serial);
  const ids = old?.ids ?? (before ? idsFrom(before, placesAfter(before.doc, doc), fresh()) : fresh());
  const next = { ...at, ids, places: placesOf(ids) };
  put(next);
  if (!before) return known;
  const step = { before, after: next };
  lastStep = step;
  queueMicrotask(() => {
    if (lastStep === step) lastStep = undefined;
  });
  announce();
  return known;
}

/** The identities of the connections of the diagram, by their place; undefined when there is no diagram. */
export const edgesNow = (): readonly EdgeId[] | undefined => sync()?.ids;

/** Those of an earlier text of this same diagram; undefined when it is too old. */
export const edgesIn = (text: string): readonly EdgeId[] | undefined => (sync(), seen.find((one) => one.text === text)?.ids);

export function edgeIds(places: readonly number[]): EdgeId[] {
  const ids = edgesNow() ?? [];
  return places.flatMap((place) => ids[place] ?? []);
}

/** Where a connection is now; undefined when it is gone, or when it cannot be told which one it is. */
export const edgePlace = (id: EdgeId): number | undefined => sync()?.places.get(id);
export const edgePlaces = (ids: readonly EdgeId[]): number[] => ids.flatMap((id) => edgePlace(id) ?? []);

/** Its place for an edit of this tab. What waits to be sent goes first, as in any edit, and that can bring changes of others. */
export function placeToEdit(id: EdgeId | undefined): number | undefined {
  flushCollab();
  return id === undefined ? undefined : edgePlace(id);
}

/** Calls `listener` when a change moved or ended some connection. */
export function onEdgesMoved(listener: () => void): void {
  listeners.add(listener);
}

/** Runs an edit of this tab that leaves each connection in its place, whatever it changes in them. */
export function keepingEdges<T>(edit: () => T): T {
  flushCollab();
  sync();
  isKept = true;
  try {
    return edit();
  } finally {
    isKept = false;
  }
}

/** The change that has just been shown gave other ids to boxes of this tab: its connections are those between the new ids. */
export function followRenamedEdges(renames: ReadonlyMap<string, string>): void {
  const now = sync();
  if (!now || !lastStep || lastStep.after !== now) return;
  const { before } = lastStep;
  const ids = idsFrom(before, placesAfter(before.doc, now.doc, renames), now.ids);
  const next = { ...now, ids, places: placesOf(ids) };
  put(next);
  lastStep = { before, after: next };
  announce();
}

useDoc.subscribe((s, prev) => {
  if (s.text !== prev.text || s.file !== prev.file || s.page !== prev.page) sync();
});
