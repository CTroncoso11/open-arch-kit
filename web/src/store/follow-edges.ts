import { edgeKey } from '../../../src/commands/refs.ts';
import { contentKey, sameJson } from '../../../src/model/list-pairs.ts';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';

export const edgesOf = (doc: JsonObject): readonly Json[] => {
  const list = doc[edgeKey(doc)];
  return Array.isArray(list) ? list : [];
};

const ENDS = ['from', 'to'] as const;
const NO_RENAMES: ReadonlyMap<string, string> = new Map();
const GONE = -1;

/** An end is the id of a box, or that of a table with its column after it. */
function renamedEnd(end: Json | undefined, renames: ReadonlyMap<string, string>): Json | undefined {
  if (typeof end !== 'string') return end;
  const whole = renames.get(end);
  if (whole !== undefined) return whole;
  const dot = end.indexOf('.');
  const table = dot < 0 ? undefined : renames.get(end.slice(0, dot));
  return table === undefined ? end : `${table}${end.slice(dot)}`;
}

function renamed(edge: Json, renames: ReadonlyMap<string, string>): Json {
  if (!isObject(edge)) return edge;
  const next = { ...edge };
  for (const key of ENDS) {
    const end = renamedEnd(edge[key], renames);
    if (end !== undefined) next[key] = end;
  }
  return next;
}

const endsOf = (edge: Json): string[] | undefined => (isObject(edge) ? ENDS.map((key) => contentKey(edge[key])) : undefined);
const boxesKey = (edge: Json): string | undefined => endsOf(edge)?.sort().join(' ');
const textKey = (edge: Json): string | undefined => (isObject(edge) ? [...(endsOf(edge) ?? []), contentKey(edge.label)].join(' ') : undefined);

/** One edit makes the other of it: its look and its way, or only its text. */
const isOneEdit = (a: Json | undefined, b: Json | undefined): boolean => isObject(a) && isObject(b) && (sameJson(a.label, b.label) || sameJson({ ...a, label: null }, { ...b, label: null }));

function placesBy(list: readonly Json[], keyOf: (edge: Json) => string | undefined, isLeft: (place: number) => boolean): Map<string, number[]> {
  const out = new Map<string, number[]>();
  list.forEach((edge, place) => {
    const key = isLeft(place) ? keyOf(edge) : undefined;
    if (key === undefined) return;
    const places = out.get(key);
    if (places) places.push(place);
    else out.set(key, [place]);
  });
  return out;
}

/**
 * Where each connection of `before` is in `after`; -1 when it is gone, or when another one could be it. They have no ids:
 * one is known for certain by all that it holds, then by its boxes and its text, and then as the only one between its
 * boxes. One that changed must also keep its place among those that did not: a new one comes last.
 * `renames`: new ids of boxes that the change brings.
 */
export function placesAfter(before: JsonObject, after: JsonObject, renames: ReadonlyMap<string, string> = NO_RENAMES): number[] {
  const now = edgesOf(after);
  const was = renames.size === 0 ? edgesOf(before) : edgesOf(before).map((edge) => renamed(edge, renames));
  const to = was.map(() => GONE);
  const taken = new Set<number>();

  const pair = (keyOf: (edge: Json) => string | undefined, most: number, isSame: (index: number, place: number) => boolean): void => {
    const next = placesBy(now, keyOf, (place) => !taken.has(place));
    const found: [number, number][] = [];
    for (const [key, indexes] of placesBy(was, keyOf, (index) => to[index] === GONE)) {
      const places = next.get(key) ?? [];
      if (places.length !== indexes.length || places.length > most) continue;
      indexes.forEach((index, i) => {
        const place = places[i];
        if (place !== undefined && isSame(index, place)) found.push([index, place]);
      });
    }
    for (const [index, place] of found) {
      to[index] = place;
      taken.add(place);
    }
  };
  const isInOrder = (index: number, place: number): boolean => to.every((other, i) => other === GONE || i < index === other < place);

  pair(contentKey, Infinity, () => true);
  pair(textKey, 1, isInOrder);
  pair(boxesKey, 1, (index, place) => isOneEdit(was[index], now[place]) && isInOrder(index, place));
  return to;
}

/** Where the connections `indexes` of `before` are in `after`, without those that cannot be followed for certain. */
export function edgesAfter(before: JsonObject, after: JsonObject, indexes: readonly number[], renames?: ReadonlyMap<string, string>): number[] {
  const places = placesAfter(before, after, renames);
  return indexes.map((index) => places[index] ?? GONE).filter((place) => place !== GONE);
}
