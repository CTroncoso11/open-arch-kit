import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';

/* Which item of a list each item of another version of it is, when the items have no ids: a diff of lines, or of whatever the items are. */

/** Past this many changed lines the diff gives up and replaces the changed middle in one edit. */
export const MAX_LINE_EDITS = 1000;

export const KEEP = 0;
export const REMOVE = 1;
const ADD = 2;
export type LineOp = typeof KEEP | typeof REMOVE | typeof ADD;

/** Myers' diff of two line lists, or undefined when they differ in more than `limit` lines. */
export function lineOps(a: readonly string[], b: readonly string[], limit: number): LineOp[] | undefined {
  const n = a.length;
  const m = b.length;
  const off = n + m + 1;
  const v = new Int32Array(2 * off + 1);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= Math.min(n + m, limit); d++) {
    trace.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && (v[off + k - 1] ?? 0) < (v[off + k + 1] ?? 0));
      let x = down ? (v[off + k + 1] ?? 0) : (v[off + k - 1] ?? 0) + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) return backtrack(trace, d, n, m);
    }
  }
  return undefined;
}

function backtrack(trace: readonly Int32Array[], last: number, n: number, m: number): LineOp[] {
  const ops: LineOp[] = [];
  let x = n;
  let y = m;
  for (let d = last; d > 0; d--) {
    const saved = trace[d];
    const at = (k: number): number => saved?.[k + d + 1] ?? 0;
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const prevK = down ? k + 1 : k - 1;
    const prevX = at(prevK);
    const midX = down ? prevX : prevX + 1;
    for (; x > midX; x--, y--) ops.push(KEEP);
    ops.push(down ? ADD : REMOVE);
    x = prevX;
    y = prevX - prevK;
  }
  for (; x > 0; x--) ops.push(KEEP);
  return ops.reverse();
}

export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  if (isObject(a)) {
    if (!isObject(b)) return false;
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && sameJson(a[k], b[k]));
  }
  return false;
}

/** How many items two lists share at the start and, after those, at the end. */
export function commonEnds(a: readonly unknown[], b: readonly unknown[]): { head: number; tail: number } {
  const max = Math.min(a.length, b.length);
  let head = 0;
  while (head < max && sameJson(a[head], b[head])) head++;
  let tail = 0;
  while (tail < max - head && sameJson(a[a.length - 1 - tail], b[b.length - 1 - tail])) tail++;
  return { head, tail };
}

/** Text that is equal for two values exactly when `sameJson` says they are. */
export function contentKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(contentKey).join(',')}]`;
  if (!isObject(value)) return JSON.stringify(value) ?? 'undefined';
  const fields = Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${contentKey(value[key])}`);
  return `{${fields.join(',')}}`;
}

/** What a field counts for when two items are compared: a name or a text says more about an item than a number. */
const fieldWeight = (value: Json | undefined): number => Math.min(8, Math.max(4, contentKey(value).length));

/** How much of two items is equal, from 0 to 1. */
function likeness(a: unknown, b: unknown): number {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length + b.length === 0) return 1;
    const keys = new Set(b.map(contentKey));
    const equal = a.filter((x) => keys.has(contentKey(x))).length;
    const inPlace = a.slice(0, b.length).reduce<number>((sum, x, i) => sum + likeness(x, b[i]), 0);
    return Math.min(1, (2 * Math.max(equal, inPlace)) / (a.length + b.length));
  }
  if (!isObject(a) || !isObject(b)) return sameJson(a, b) ? 1 : 0;
  if (typeof a.id === 'string' && typeof b.id === 'string' && a.id !== b.id) return 0;
  const total = (item: JsonObject): number => Object.values(item).reduce<number>((sum, v) => sum + fieldWeight(v), 0);
  const smaller = Math.min(total(a), total(b));
  if (smaller === 0) return 1;
  let shared = 0;
  for (const [key, value] of Object.entries(a)) if (Object.hasOwn(b, key)) shared += likeness(value, b[key]) * Math.min(fieldWeight(value), fieldWeight(b[key]));
  return shared / smaller;
}

/** From this likeness on, two different items in the same stretch of a list are one item that was edited. */
const EDITED_LIKENESS = 0.3;
/** The same for items far apart: without a common place to go by, they must have more in common. */
const MOVED_LIKENESS = 0.6;
/** Stretches with more item pairs than this are compared place by place, not every item with every other. */
const MAX_COMPARED_PAIRS = 2500;

const fieldCount = (value: unknown): number => (typeof value === 'object' && value !== null ? Object.keys(value).length : 0);

/** Whether the item now in the place of `a` can be `a` edited: always for words and items of one field, else if they are alike. */
const editedInPlace = (a: unknown, b: unknown): boolean => Math.max(fieldCount(a), fieldCount(b)) < 2 || likeness(a, b) >= EDITED_LIKENESS;

/** Which item of a newer list each item of a base list is. */
interface ItemPairs {
  /** Index in the newer list, or -1 when the item is no longer there. */
  to: number[];
  /** Base indexes of the items that changed place; the others keep their order. */
  moved: Set<number>;
}

/**
 * Matches the items of `base`, which have no ids, with those of `other`: equal items in order first (a diff), then equal
 * items that moved, then, between two matched neighbours, the edited ones, and last the ones both moved and edited.
 */
export function pairItems(base: readonly unknown[], other: readonly unknown[]): ItemPairs {
  const { head, tail } = commonEnds(base, other);
  const to = base.map((_x, i) => (i < head ? i : i >= base.length - tail ? other.length - base.length + i : -1));
  const moved = new Set<number>();
  const fromKeys = base.slice(head, base.length - tail).map(contentKey);
  const toKeys = other.slice(head, other.length - tail).map(contentKey);
  const ops = lineOps(fromKeys, toKeys, MAX_LINE_EDITS) ?? [...fromKeys.map((): LineOp => REMOVE), ...toKeys.map((): LineOp => ADD)];

  let gap: { from: number[]; into: number[] } = { from: [], into: [] };
  const gaps = [gap];
  let i = head;
  let j = head;
  for (const op of ops) {
    if (op === REMOVE) gap.from.push(i++);
    else if (op === ADD) gap.into.push(j++);
    else {
      to[i++] = j++;
      gap = { from: [], into: [] };
      gaps.push(gap);
    }
  }

  const free = new Map<string, number[]>();
  for (const at of gaps.flatMap((g) => g.into)) {
    const key = toKeys[at - head] ?? '';
    const places = free.get(key);
    if (places) places.push(at);
    else free.set(key, [at]);
  }
  const taken = new Set<number>();
  for (const at of gaps.flatMap((g) => g.from)) {
    const place = free.get(fromKeys[at - head] ?? '')?.shift();
    if (place === undefined) continue;
    to[at] = place;
    moved.add(at);
    taken.add(place);
  }

  for (const { from, into } of gaps) {
    const pairs = editedPairs(base, other, from.filter((at) => !moved.has(at)), into.filter((at) => !taken.has(at)));
    for (const [a, b] of pairs) {
      to[a] = b;
      taken.add(b);
    }
  }
  const lost = gaps.flatMap((g) => g.from).filter((at) => to[at] === -1);
  const fresh = gaps.flatMap((g) => g.into).filter((at) => !taken.has(at));
  for (const [a, b] of movedPairs(base, other, lost, fresh)) {
    to[a] = b;
    moved.add(a);
  }
  return { to, moved };
}

/** Pairs, the most alike first and in any order, the indexes `from` of `base` with the indexes `into` of `other`. */
export function movedPairs(base: readonly unknown[], other: readonly unknown[], from: number[], into: number[]): [number, number][] {
  if (from.length * into.length > MAX_COMPARED_PAIRS) return [];
  const alike = from.flatMap((a) => into.map((b) => ({ a, b, value: likeness(base[a], other[b]) })));
  const seen = { a: new Set<number>(), b: new Set<number>() };
  const pairs: [number, number][] = [];
  for (const { a, b } of alike.filter(({ value }) => value >= MOVED_LIKENESS).sort((x, y) => y.value - x.value)) {
    if (seen.a.has(a) || seen.b.has(b)) continue;
    seen.a.add(a);
    seen.b.add(b);
    pairs.push([a, b]);
  }
  return pairs;
}

/** Pairs, in order, the indexes `from` of `base` with the indexes `into` of `other` that hold the same items, edited. */
function editedPairs(base: readonly unknown[], other: readonly unknown[], from: number[], into: number[]): [number, number][] {
  const pairs: [number, number][] = [];
  const byPlace = (a: number[], b: number[]): void => {
    a.forEach((at, n) => {
      const place = b[n];
      if (place !== undefined && editedInPlace(base[at], other[place])) pairs.push([at, place]);
    });
  };
  if (from.length * into.length > MAX_COMPARED_PAIRS) {
    byPlace(from, into);
    return pairs;
  }
  const alike = from.map((a) =>
    into.map((b) => {
      const value = likeness(base[a], other[b]);
      return value >= EDITED_LIKENESS ? value : 0;
    }),
  );
  /** Best total likeness of what is left from item `a` of `from` and item `b` of `into` on. */
  const best = Array.from({ length: from.length + 1 }, () => new Array<number>(into.length + 1).fill(0));
  const bestAt = (a: number, b: number): number => best[a]?.[b] ?? 0;
  const paired = (a: number, b: number): number => (alike[a]?.[b] ?? 0) + bestAt(a + 1, b + 1);
  for (let a = from.length - 1; a >= 0; a--) {
    const row = best[a] ?? [];
    for (let b = into.length - 1; b >= 0; b--) row[b] = Math.max(paired(a, b), bestAt(a + 1, b), bestAt(a, b + 1));
  }
  let a = 0;
  let b = 0;
  let fromA = 0;
  let fromB = 0;
  const flush = (): void => {
    if (a - fromA === b - fromB) byPlace(from.slice(fromA, a), into.slice(fromB, b));
  };
  while (a < from.length && b < into.length) {
    if ((alike[a]?.[b] ?? 0) > 0 && bestAt(a, b) === paired(a, b)) {
      flush();
      pairs.push([from[a] ?? 0, into[b] ?? 0]);
      fromA = ++a;
      fromB = ++b;
    } else if (bestAt(a, b) === bestAt(a + 1, b)) a++;
    else b++;
  }
  a = from.length;
  b = into.length;
  flush();
  return pairs;
}
