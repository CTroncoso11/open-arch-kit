import * as Y from 'yjs';
import { TYPICAL_SIZE } from 'oak-format/engine/size/defaults.js';
import type { VisualKind } from 'oak-format/engine/model/model.js';

/** Origin of the fixes below: not this tab's edit, so undo never brings a repeated id back. */
export const RENAME_ORIGIN = Symbol('oak-repeated-ids');

/** comments: only the file's own comments (all a comment-only session may change). */
export type RenameScope = 'all' | 'comments';

/** Keys whose string value names an item of the same diagram (edge ends, a comment's anchor, a task's predecessor). */
const REF_KEYS = new Set(['from', 'to', 'on', 'after']);
/** Keys of lists of ids (a lane's or namespace's members, a note's participants, a task's predecessors). */
const REF_LISTS = new Set(['nodes', 'classes', 'over', 'after']);
/** Lists that name an item as many times as they need, or that cannot be left empty: they only follow a new id. */
const ACTION_LISTS = new Set(['ids', 'on', 'path']);
/** Keys of maps keyed by item id. */
const ID_KEYED = new Set(['positions']);

type YType = Y.Map<unknown> | Y.Array<unknown>;

interface Rename {
  map: Y.Map<unknown>;
  id: string;
  /** The earlier item with the same id. */
  first: Y.Map<unknown>;
}

/** A string of a Y.Array, with its index and the client that inserted it. */
interface StringEntry {
  index: number;
  value: string;
  client: number;
}

const idOf = (value: unknown): string | undefined => {
  if (!(value instanceof Y.Map)) return undefined;
  const id: unknown = value.get('id');
  return typeof id === 'string' ? id : undefined;
};

/** The key `type` has in its parent map (undefined for array items and roots). */
const keyOf = (type: YType): string | undefined => type._item?.parentSub ?? undefined;

const isDiagram = (map: Y.Map<unknown>): boolean => typeof map.get('type') === 'string';

/** Items of `arr` whose id an earlier item of the same array already has. */
function repeatsOf(arr: Y.Array<unknown>): Rename[] {
  const seen = new Map<string, Y.Map<unknown>>();
  const repeats: Rename[] = [];
  arr.forEach((item) => {
    const id = idOf(item);
    if (id === undefined || !(item instanceof Y.Map)) return;
    const first = seen.get(id);
    if (first) repeats.push({ map: item, id, first });
    else seen.set(id, item);
  });
  return repeats;
}

function collect(value: unknown, out: Y.Array<unknown>[]): void {
  if (value instanceof Y.Array) {
    out.push(value);
    value.forEach((item) => collect(item, out));
  } else if (value instanceof Y.Map) {
    value.forEach((item) => collect(item, out));
  }
}

/** Every map and array of the diagram `scope`, itself included, without entering nested diagrams (pages). */
function typesOf(scope: Y.Map<unknown>): YType[] {
  const out: YType[] = [];
  const visit = (value: unknown): void => {
    if (value instanceof Y.Map && value !== scope && isDiagram(value)) return;
    if (!(value instanceof Y.Map || value instanceof Y.Array)) return;
    out.push(value);
    value.forEach((item: unknown) => visit(item));
  };
  visit(scope);
  return out;
}

/** The diagram that holds `type`: the nearest map with a `type` (a page's diagram), else the root. */
function scopeOf(type: YType, root: Y.Map<unknown>): Y.Map<unknown> {
  for (let at = type.parent; at instanceof Y.Map && at !== root; at = at.parent) {
    if (isDiagram(at)) return at;
  }
  return root;
}

function stringEntries(arr: Y.Array<unknown>): StringEntry[] {
  const out: StringEntry[] = [];
  let index = 0;
  for (let item = arr._start; item !== null; item = item.right) {
    if (item.deleted || !item.countable) continue;
    const values: unknown[] = item.content.getContent();
    const client = item.id.client;
    values.forEach((value, i) => {
      if (typeof value === 'string') out.push({ index: index + i, value, client });
    });
    index += item.length;
  }
  return out;
}

/** The client that set `key` of `map` last (undefined when the key is unset). */
const setterOf = (map: Y.Map<unknown>, key: string): number | undefined => {
  const item = map._map.get(key);
  return item && !item.deleted ? item.id.client : undefined;
};

const authorOf = (map: Y.Map<unknown>): number => map._item?.id.client ?? 0;

/** A suffix of the client that inserted the item: every tab computes the same new id for it. */
const authorSuffix = (map: Y.Map<unknown>): string => authorOf(map).toString(36).slice(-4);

const replaceAt = (arr: Y.Array<unknown>, index: number, value: string): void => {
  arr.delete(index, 1);
  arr.insert(index, [value]);
};

/**
 * Gives `to` the entry of `from` in an id-keyed map. `from` keeps it too: both authors wrote that key at once and only
 * the renamed one's value survived, so it is the best place left for the node that kept the id. Y types are copied,
 * since one cannot be inserted twice.
 */
function copyKey(map: Y.Map<unknown>, from: string, to: string): void {
  const value = map.get(from);
  map.set(to, value instanceof Y.Map || value instanceof Y.Array ? value.clone() : value);
}

/** A value written as a whole with another name in it: an id, or the two ends of a connection. The same value when it does not name it. */
function renamedIn(value: unknown, from: string, to: string): unknown {
  if (value === from) return to;
  if (typeof value !== 'object' || value === null || !('from' in value) || !('to' in value)) return value;
  return value.from === from || value.to === from ? { from: renamedIn(value.from, from, to), to: renamedIn(value.to, from, to) } : value;
}

/**
 * The renamed item's author also wrote references to it (lane members, edge ends, its position) while offline: they
 * name the renamed item, not the one that kept the id, so they follow the rename. References by others stay.
 */
function followRename(scope: Y.Map<unknown>, author: number, from: string, to: string): void {
  for (const type of typesOf(scope)) {
    const key = keyOf(type);
    if (type instanceof Y.Array) {
      if (key === undefined || !(REF_LISTS.has(key) || ACTION_LISTS.has(key))) continue;
      for (const entry of stringEntries(type)) if (entry.value === from && entry.client === author) replaceAt(type, entry.index, to);
      continue;
    }
    if (key !== undefined && ID_KEYED.has(key) && setterOf(type, from) === author) copyKey(type, from, to);
    for (const ref of REF_KEYS) {
      const value: unknown = type.get(ref);
      const next = value instanceof Y.AbstractType || setterOf(type, ref) !== author ? value : renamedIn(value, from, to);
      if (next !== value) type.set(ref, next);
    }
  }
}

const VISUAL = new Set<string>(Object.keys(TYPICAL_SIZE));
const isVisual = (kind: unknown): kind is VisualKind => typeof kind === 'string' && VISUAL.has(kind);
const GAP = 32;
const TRIES = 8;

const pointOf = (value: unknown): { x: number; y: number } | undefined => {
  const json: unknown = value instanceof Y.Map ? value.toJSON() : value;
  if (typeof json !== 'object' || json === null || !('x' in json) || !('y' in json)) return undefined;
  return typeof json.x === 'number' && typeof json.y === 'number' ? { x: json.x, y: json.y } : undefined;
};

/**
 * Two people who added a node from the same "+" offline pinned both at the same spot: after the rename, the renamed one
 * moves to the first free spot below, right, above or left of it, so neither hides the other. Every tab computes the
 * same spot from the same positions.
 */
function separate(scope: Y.Map<unknown>, id: string): void {
  const positions = scope.get('positions');
  if (!(positions instanceof Y.Map)) return;
  const at = pointOf(positions.get(id));
  if (!at) return;
  const kind: unknown = scope.get('type');
  const { w, h } = TYPICAL_SIZE[isVisual(kind) ? kind : 'flow'];
  const others: { x: number; y: number }[] = [];
  positions.forEach((value: unknown, key: string) => {
    const p = key === id ? undefined : pointOf(value);
    if (p) others.push(p);
  });
  const free = (x: number, y: number): boolean => others.every((o) => Math.abs(o.x - x) >= w + GAP / 2 || Math.abs(o.y - y) >= h + GAP / 2);
  if (free(at.x, at.y)) return;
  for (let k = 1; k <= TRIES; k++) {
    const spots = [
      { x: at.x, y: at.y + k * (h + GAP) },
      { x: at.x + k * (w + GAP), y: at.y },
      { x: at.x, y: at.y - k * (h + GAP) },
      { x: at.x - k * (w + GAP), y: at.y },
    ];
    const spot = spots.find((p) => free(p.x, p.y));
    if (!spot) continue;
    const entry = new Y.Map<unknown>();
    entry.set('x', spot.x);
    entry.set('y', spot.y);
    positions.set(id, entry);
    return;
  }
}

/**
 * Two people adding the same member to a list at once (or two tabs fixing the same rename at once) leave it listed
 * twice; a list of ids never names one item twice, so the later copies by another client go. A repeat typed by one
 * person stays, for the editor to report.
 */
function mergedRepeats(arr: Y.Array<unknown>): { index: number; clients: number[] }[] {
  const firstBy = new Map<string, number>();
  const drop: { index: number; clients: number[] }[] = [];
  for (const { index, value, client } of stringEntries(arr)) {
    const first = firstBy.get(value);
    if (first === undefined) firstBy.set(value, client);
    else if (first !== client) drop.push({ index, clients: [first, client] });
  }
  return drop;
}

const refLists = (arrays: Y.Array<unknown>[]): Y.Array<unknown>[] =>
  arrays.filter((arr) => {
    const key = keyOf(arr);
    return key !== undefined && REF_LISTS.has(key);
  });

/** What a repair of the repeated ids did: how many it fixed, and how many it left because someone is still writing them. */
export interface RepeatedIds {
  fixed: number;
  left: number;
}

const inserted = (map: Y.Map<unknown>, before: Map<number, number>): boolean => {
  const named = map._map.get('id')?.id;
  return named !== undefined && named.clock >= (before.get(named.client) ?? 0);
};

/** The items whose id `tr` brought and an item from before it already had: two people wrote it without knowing. */
export function clashesIn(tr: Y.Transaction, root: Y.Map<unknown>): Y.Map<unknown>[] {
  const arrays: Y.Array<unknown>[] = [];
  collect(root, arrays);
  return arrays.flatMap(repeatsOf).flatMap(({ map, first }) => (inserted(map, tr.beforeState) === inserted(first, tr.beforeState) ? [] : [map]));
}

/**
 * Two people offline can each create the same next id (`c-4`, `nueva-accion`); once their changes merge, the array
 * holds it twice and the document no longer validates. The later copy gets a new id derived from its author, the same
 * in every tab, so tabs that fix it at the same time write the same value; its author's references to it follow.
 * An id that one of `writing` wrote is left alone, unless its item is in `clashed`: the first letters of «api -> app»
 * are the id of a box for a moment.
 */
export function renameRepeatedIds(ydoc: Y.Doc, root: Y.Map<unknown>, scope: RenameScope, writing: ReadonlySet<number> = new Set(), clashed: ReadonlySet<Y.Map<unknown>> = new Set()): RepeatedIds {
  const arrays: Y.Array<unknown>[] = [];
  if (scope === 'all') collect(root, arrays);
  else {
    const comments = root.get('comments');
    if (comments instanceof Y.Array) arrays.push(comments);
  }
  const writes = (client: number | undefined): boolean => client !== undefined && writing.has(client);
  const halfTyped = ({ map, first }: Rename): boolean => !clashed.has(map) && (writes(setterOf(map, 'id')) || writes(setterOf(first, 'id')));
  const found = arrays.map((arr) => ({ arr, repeats: repeatsOf(arr) }));
  const fixes = found.map(({ arr, repeats }) => ({ arr, repeats: repeats.filter((r) => !halfTyped(r)) })).filter((f) => f.repeats.length > 0);
  const members = (scope === 'all' ? refLists(arrays) : []).map((arr) => ({ arr, repeats: mergedRepeats(arr) }));
  const drops = members.map(({ arr, repeats }) => ({ arr, repeats: repeats.filter(({ clients }) => !clients.some(writes)) })).filter((d) => d.repeats.length > 0);
  const count = (lists: { repeats: unknown[] }[]): number => lists.reduce((sum, { repeats }) => sum + repeats.length, 0);
  const left = count(found) + count(members) - count(fixes) - count(drops);
  if (fixes.length === 0 && drops.length === 0) return { fixed: 0, left };
  let fixed = 0;
  ydoc.transact(() => {
    for (const { arr, repeats } of fixes) {
      const taken = new Set(arr.toArray().flatMap((item) => idOf(item) ?? []));
      for (const { map, id } of repeats) {
        const base = `${id}-${authorSuffix(map)}`;
        let next = base;
        for (let i = 2; taken.has(next); i++) next = `${base}-${i}`;
        taken.add(next);
        map.set('id', next);
        if (scope === 'all') {
          const diagram = scopeOf(arr, root);
          followRename(diagram, authorOf(map), id, next);
          separate(diagram, next);
        }
        fixed++;
      }
    }
    // Read again: the references that followed a rename are other entries now.
    for (const { arr } of members) {
      const repeats = mergedRepeats(arr).filter(({ clients }) => !clients.some(writes));
      for (const { index } of repeats.reverse()) arr.delete(index, 1);
      fixed += repeats.length;
    }
  }, RENAME_ORIGIN);
  return { fixed, left };
}

/** The ids of each diagram of the document (the root, or each page's): what references may name. */
export function idsByDiagram(root: Y.Map<unknown>): Map<Y.Map<unknown>, Set<string>> {
  const scopes = new Map<Y.Map<unknown>, Set<string>>();
  const visit = (scope: Y.Map<unknown>): void => {
    const ids = new Set<string>();
    scopes.set(scope, ids);
    for (const type of typesOf(scope)) {
      type.forEach((item: unknown) => {
        if (item instanceof Y.Map && item !== scope && isDiagram(item)) return visit(item);
        const id = type instanceof Y.Array ? idOf(item) : undefined;
        if (id !== undefined) ids.add(id);
      });
    }
  };
  visit(root);
  return scopes;
}

/**
 * After this tab's undo removed items, list members and positions that still name them go too. They are left when the
 * item was renamed after a merge: the renamed references are not part of the undone step.
 */
export function dropDanglingRefs(ydoc: Y.Doc, before: Map<Y.Map<unknown>, Set<string>>, root: Y.Map<unknown>): number {
  const after = idsByDiagram(root);
  const work: { scope: Y.Map<unknown>; gone: Set<string> }[] = [];
  for (const [scope, ids] of before) {
    const now = after.get(scope);
    if (!now) continue;
    const gone = new Set([...ids].filter((id) => !now.has(id)));
    if (gone.size > 0) work.push({ scope, gone });
  }
  let dropped = 0;
  const drop = (): void => {
    for (const { scope, gone } of work) {
      for (const type of typesOf(scope)) {
        const key = keyOf(type);
        if (key === undefined) continue;
        if (type instanceof Y.Array && REF_LISTS.has(key)) {
          const doomed = stringEntries(type).filter((e) => gone.has(e.value));
          for (const { index } of doomed.reverse()) type.delete(index, 1);
          dropped += doomed.length;
        } else if (type instanceof Y.Map && ID_KEYED.has(key)) {
          for (const id of gone) {
            if (!type.has(id)) continue;
            type.delete(id);
            dropped++;
          }
        }
      }
    }
  };
  if (work.length > 0) ydoc.transact(drop, RENAME_ORIGIN);
  return dropped;
}
