/**
 * A diagram document kept in a Yjs doc, so several people (and the agent) can edit it at once and their changes merge.
 *
 * Objects become Y.Maps, arrays Y.Arrays, other values stay plain. A new document state is applied as the smallest set
 * of changes: keys that did not change are left alone, and arrays of objects with unique string ids (nodes, zones,
 * lanes…) are matched by id, so two people editing different nodes never overwrite each other.
 *
 * The functions take the caller's Yjs module instead of importing one: the panel, the server and the tests each bundle
 * their own copy, and Yjs breaks when two copies share a document.
 */

import { KEEP, MAX_LINE_EDITS, REMOVE, commonEnds, lineOps, pairItems, sameJson } from '../model/list-pairs.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { DOC_FORMATS, type DocFormat } from './doc-formats.js';
import { goneEntries, parseGone, withDefinitionsBack } from './gone.js';
import { healDiagram, healDoc } from './heal.js';
import { newIdsApart, withIdsApart } from './ids-apart.js';
import { editMemory } from './moved-edits.js';
import { SHARED_CONTAINERS, isEmptiedAnimation, isOrdered, isWhole, keptKind, own, placeAt, placeIn, placeOf, sameDoc, withoutEmptyContainers, type Place } from './places.js';
import { ROW_KEY, dropOrphanCells, dropRowAliases, keyParts, packRows, parseRenames, renameEntries, unpackRows, type RowRenames } from './rows.js';
import { mergeStepTrees, type MergeOwn } from './step-tree.js';
import { keyOf, originOf, parentOf } from './yjs-item.js';

type JsonPrimitive = string | number | boolean | null;
export type Json = JsonPrimitive | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/** The part of a Y.Map these functions use. */
export interface YMapLike {
  readonly doc?: YDocLike | null;
  get(key: string): unknown;
  set(key: string, value: unknown): unknown;
  delete(key: string): void;
  keys(): IterableIterator<string>;
  toJSON(): unknown;
}

/** The part of a Y.Array these functions use. */
export interface YArrayLike {
  readonly length: number;
  get(index: number): unknown;
  insert(index: number, content: unknown[]): void;
  delete(index: number, length?: number): void;
  toArray(): unknown[];
  toJSON(): unknown;
}

/** The part of a Y.Doc these functions use. */
export interface YDocLike {
  getMap(name: string): YMapLike;
  transact(fn: () => void, origin?: unknown): void;
}

/** The part of the Yjs module these functions use: pass `import * as Y from 'yjs'` (D is then that module's Y.Doc). */
export interface YjsLike<D extends YDocLike = YDocLike> {
  Map: new () => YMapLike;
  Array: new () => YArrayLike;
  Doc: new () => D;
}

export { SHARED_CONTAINERS, sameDoc };

/** Name of the root map that holds the diagram document. */
export const DOC_ROOT = 'doc';
/** Name of the map with the document's settings: `format` ('json' | 'oak') and `title`. */
export const DOC_META = 'meta';
/** Name of the root map with the old names of renamed columns and the definitions that were taken out, kept apart so old readers see only the document. */
export const DOC_RENAMES = '\u0000row-renames';
/** In that same map, `[NOTED_AT, <key of a note>]` says when the server first saw the note. Who reads notes passes over it. */
const NOTED_AT = 'at';
const notedAtKey = (note: string): string => JSON.stringify([NOTED_AT, note]);
const isNote = (key: string): boolean => keyParts(key)?.[0] !== NOTED_AT || keyParts(key)?.length !== 2;

/** How long the notes stay: who edited without a connection for longer loses the repair, not the edit. */
const KEEP_NOTES_MS = 24 * 60 * 60 * 1000;
/** Past this size, only those of the last minutes stay: they count for the size limit of the document. */
const MAX_NOTES_CHARS = 512 * 1024;
const KEEP_MANY_NOTES_MS = 10 * 60 * 1000;

export interface PruneOptions {
  now?: number;
  /** When a note that has no time yet was written, at the latest. Default: now. */
  unknownAt?: number;
  /** The notes written again since the last call: their time is not the one they have. */
  rewritten?: ReadonlySet<string>;
  /** Takes out every note, however new: before the document is shown to somebody else. */
  all?: boolean;
}

export { DOC_FORMATS, type DocFormat };

/** The format of a room's document: .oak, unless it says JSON or nothing. */
export const docFormatOf = (meta: Pick<YMapLike, 'get'>): DocFormat => ([undefined, 'json'].includes(meta.get('format') as string | undefined) ? 'json' : 'oak');

export interface JsonSync<D extends YDocLike = YDocLike> {
  /**
   * Turns `target` (a diagram, the root of a document) into `next` with the fewest changes. The shared containers, the
   * colours, the styles and the steps `next` lacks are emptied, not deleted. Call it inside `doc.transact` so it is one update.
   */
  applyJson(target: YMapLike, next: JsonObject): void;
  /**
   * Three-way: applies to `target` only what changed from `base` to `next`, so changes others made to `target` since
   * `base` survive. Keys and items equal in `base` and `next` are left alone; arrays of objects with ids are matched by
   * id (items removed in `next` go, new ones are inserted after their previous neighbour, edited ones are merged the
   * same way, an item someone else deleted stays deleted, a new order is carried over only for pages, scenarios, rows, endpoints, participants, tasks and groups); the items of other lists
   * are matched by content and place, with the same rules, and moved ones do go to their new place; other changed
   * values are replaced. A list or object `base` did not have but someone else already created is merged into, not
   * replaced. Call it inside `doc.transact`. It first puts back what `restoreLost` would.
   */
  applyChanges(target: YMapLike, base: JsonObject, next: JsonObject): void;
  /**
   * When this client and someone else create the same list or object at once (the first comment, the first position),
   * Yjs keeps only one of them. This puts the items of the one `applyChanges` created here and lost into the one that
   * won, as one transaction tagged with `origin`. Call it after remote updates arrive; returns whether it changed the doc.
   * `onRestored` is called inside the transaction right after the items of each lost list or object are put back.
   * It also does again what `applyChanges` changed in a step, an action, a scenario, a row, an endpoint or a task that someone else moved at the same time.
   */
  restoreLost(doc: YDocLike, origin?: unknown, onRestored?: (lost: YTypeLike) => void): boolean;
  /** `value` as new Yjs types (lists and objects; other values stay plain), ready to insert into a document. */
  toYjs(value: Json): unknown;
  /** The plain JSON of a Y.Map. */
  toJson(map: YMapLike): JsonObject;
  /** Sets the diagram of `doc` to `next` as one transaction tagged with `origin`. */
  setDoc(doc: YDocLike, next: JsonObject, origin?: unknown): void;
  /** The diagram of `doc`. */
  readDoc(doc: YDocLike): JsonObject;
  /**
   * Takes out the old notes about deleted definitions and renamed columns, which hold what people deleted, and writes down
   * the time of the new ones. What a note still gives to the diagram is written into it first, so `readDoc` says the
   * same. One transaction tagged with `origin`; returns whether it changed the doc.
   */
  pruneNotes(doc: YDocLike, options?: PruneOptions, origin?: unknown): boolean;
  /** A new Y.Doc holding `json`. */
  docFromJson(json: JsonObject): D;
  /**
   * Creates the shared lists and objects (`SHARED_CONTAINERS`) the diagram of `doc` lacks, as one transaction tagged
   * with `origin`. The server calls it when it creates or loads a document, before anyone edits: then nobody owns them,
   * so two people adding the first comment at once both land in the same list, and an undo removes only its own items.
   * Returns whether it changed the doc.
   */
  ensureContainers(doc: YDocLike, origin?: unknown): boolean;
  /**
   * `ensureContainers` limited to `values` (lists and objects of `doc`, such as the ones an update added, and what they
   * hold), so a room can give a page created mid-session its containers without walking the whole document.
   */
  ensureContainersIn(doc: YDocLike, values: Iterable<unknown>, origin?: unknown): boolean;
}

/**
 * Keys of an array whose items are all objects with string ids, or rows of a table, or undefined when they are not. A repeated id (two
 * people picked the same one at once) gets its occurrence number, so the n-th item with an id matches the n-th one.
 */
const idOf = (item: unknown): string | undefined => {
  const id = isObject(item) ? (item.id ?? item[ROW_KEY]) : undefined;
  return typeof id === 'string' ? id : undefined;
};

function keysOf(items: readonly unknown[]): string[] | undefined {
  const keys: string[] = [];
  const seen = new Map<string, number>();
  for (const item of items) {
    const id = idOf(item);
    if (id === undefined) return undefined;
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    keys.push(n === 0 ? id : `${id}\u0000${n}`);
  }
  return keys;
}

/** A Y.Map or Y.Array. */
export type YTypeLike = YMapLike | YArrayLike;

/** A list or object `applyChanges` created at a key that had none, with what it last held, to put back if it loses. */
interface Created {
  parent: YMapLike;
  key: string;
  value: YTypeLike;
  origin: string;
  json: Json;
  place: Place;
}

/** The parts of a diagram that a merge of right changes can leave wrong. */
const HEALED_KEYS = ['motions', 'packets', 'datasets', 'transitions', 'effects', 'animate', 'scenarios', 'taps', 'shapes'];
const HEALED_KEYS_OF: ReadonlyMap<Json | undefined, readonly string[]> = new Map([
  ['architecture', ['nodes', 'zones']],
  ['sankey', ['nodes', 'links', 'data']],
  ['topic', ['partitions', 'events', 'groups']],
  ['chart', ['categories', 'series', 'points', 'matrix', 'data']],
  ['sequence', ['participants']],
  ['gantt', ['sections']],
  ['pages', ['pages']],
]);

export function jsonSync<D extends YDocLike>(Y: YjsLike<D>): JsonSync<D> {
  const isMap = (v: unknown): v is YMapLike => v instanceof Y.Map;
  const isArray = (v: unknown): v is YArrayLike => v instanceof Y.Array;
  /** The creations of each document root that can still lose to someone else's. */
  const created = new WeakMap<YMapLike, Created[]>();
  /** What this copy changed in steps and actions that someone else can move at the same time. */
  const edited = editMemory({ isMap, isArray, toJson: (map) => toJson(map), build: (value) => build(value), change: (map, from, to, place) => changes(map, from, to, place), idOf });
  /** Where `setKey` records the lists and objects it creates, while `applyChanges` runs. */
  let creating: Created[] | undefined;

  /** What a document said right after this copy wrote it wrong itself (half typed JSON, for instance): its author reads it as it is. */
  const unhealed = new WeakMap<YMapLike, JsonObject>();

  const build = (value: Json): unknown => {
    if (Array.isArray(value)) {
      const arr = new Y.Array();
      arr.insert(0, value.map(build));
      return arr;
    }
    if (isObject(value)) {
      const map = new Y.Map();
      for (const [k, v] of Object.entries(value)) map.set(k, build(v));
      return map;
    }
    return value;
  };

  const mapJson = (map: YMapLike): JsonObject => {
    const entries: [string, Json][] = [];
    for (const key of map.keys()) entries.push([key, jsonOf(map.get(key))]);
    return Object.fromEntries(entries);
  };

  const jsonOf = (value: unknown): Json => {
    if (isMap(value)) return mapJson(value);
    if (isArray(value)) return value.toArray().map(jsonOf);
    if (Array.isArray(value)) return value.map((item) => jsonOf(item));
    if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, jsonOf(item)] as const));
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    return null;
  };

  const itemsOf = (arr: YArrayLike): Json[] => {
    const json = jsonOf(arr);
    return Array.isArray(json) ? json : [];
  };

  const plain = (v: unknown): unknown => (isMap(v) || isArray(v) ? jsonOf(v) : v);

  const notesOf = (root: YMapLike): JsonObject => (root.doc ? mapJson(root.doc.getMap(DOC_RENAMES)) : {});
  const renamesOf = (root: YMapLike): RowRenames => parseRenames(notesOf(root));

  function applyJson(target: YMapLike, next: JsonObject, place: Place = 'diagram'): void {
    for (const key of [...target.keys()]) if (!Object.hasOwn(next, key)) removeKey(target, key, place);
    for (const [key, value] of Object.entries(next)) setKey(target, key, value, place);
  }

  /** Deletes `key`, or only empties it when it is a container to keep. */
  function removeKey(map: YMapLike, key: string, place: Place): void {
    const cur = map.get(key);
    const kind = keptKind(place, key);
    if (kind === 'list' && isArray(cur)) {
      if (cur.length > 0) cur.delete(0, cur.length);
    } else if (kind === 'object' && isMap(cur) && keepsEmpty(key, cur)) {
      for (const k of [...cur.keys()]) removeKey(cur, k, placeIn(place, key) ?? 'other');
    } else {
      map.delete(key);
    }
  }

  /** An animation without a list of steps has nothing to keep, and left empty it would say something. */
  const keepsEmpty = (key: string, cur: YMapLike): boolean => key !== 'animate' || isArray(cur.get('steps'));

  /** Writes `{}` over an animation that was emptied: from then on it is there. */
  function writeEmptyAnimation(cur: YMapLike): void {
    if (isEmptiedAnimation(toJson(cur))) cur.delete('steps');
  }

  function setKey(map: YMapLike, key: string, value: Json, place: Place): void {
    const cur = map.get(key);
    const whole = isWhole(place, key, value);
    if (isObject(value) && isMap(cur) && !whole) {
      const inside = placeAt(place, key, value);
      applyJson(cur, value, inside);
      if (inside === 'animation' && Object.keys(value).length === 0) writeEmptyAnimation(cur);
      return;
    }
    if (Array.isArray(value) && isArray(cur) && !whole) return applyArray(cur, value, placeIn(place, key));
    if (whole ? sameJson(plain(cur), value) : !isMap(cur) && !isArray(cur) && cur === value) return;
    const built = build(value);
    map.set(key, built);
    if (whole || cur !== undefined || !creating || !(isMap(built) || isArray(built))) return;
    const origin = originOf(built);
    if (origin !== undefined) creating.push({ parent: map, key, value: built, origin, json: value, place: isObject(value) ? placeAt(place, key, value) : place });
  }

  /** Makes item `i` of `arr` equal to `value`, editing it in place when both are maps or both arrays. `known` is what the items of the list are. */
  function setAt(arr: YArrayLike, i: number, value: Json, known?: Place): void {
    const cur = arr.get(i);
    if (isObject(value) && isMap(cur)) return applyJson(cur, value, placeOf(value, known));
    if (Array.isArray(value) && isArray(cur)) return applyArray(cur, value);
    if (sameJson(plain(cur), value)) return;
    arr.delete(i, 1);
    arr.insert(i, [build(value)]);
  }

  function applyArray(arr: YArrayLike, next: Json[], known?: Place): void {
    const oldItems = itemsOf(arr);
    const oldIds = keysOf(oldItems);
    const newIds = keysOf(next);
    if (oldIds && newIds) return applyKeyed(arr, oldIds, newIds, next, known);
    applyPositional(arr, oldItems, next, known);
  }

  /** Arrays of objects with ids: removed ids go, kept ones are edited in place, new and moved ones are inserted. */
  function applyKeyed(arr: YArrayLike, oldIds: string[], newIds: string[], next: Json[], known?: Place): void {
    const wanted = new Set(newIds);
    const ids = [...oldIds];
    for (let i = ids.length - 1; i >= 0; i--) {
      if (wanted.has(ids[i] ?? '')) continue;
      arr.delete(i, 1);
      ids.splice(i, 1);
    }
    next.forEach((value, i) => {
      const id = newIds[i] ?? '';
      if (ids[i] === id) return setAt(arr, i, value, known);
      const from = ids.indexOf(id, i + 1);
      if (from >= 0) {
        arr.delete(from, 1);
        ids.splice(from, 1);
      }
      arr.insert(i, [build(value)]);
      ids.splice(i, 0, id);
    });
    if (ids.length > next.length) arr.delete(next.length, ids.length - next.length);
  }

  /** Other arrays: equal head and tail are kept, the middle is edited pair by pair, the rest inserted or deleted. */
  function applyPositional(arr: YArrayLike, old: unknown[], next: Json[], known?: Place): void {
    const { head, tail } = commonEnds(old, next);
    const oldMid = old.length - head - tail;
    const newMid = next.length - head - tail;
    const pairs = Math.min(oldMid, newMid);
    for (let k = 0; k < pairs; k++) setAt(arr, head + k, next[head + k] ?? null, known);
    if (oldMid > newMid) arr.delete(head + pairs, oldMid - newMid);
    if (newMid > oldMid) arr.insert(head + pairs, next.slice(head + pairs, head + newMid).map(build));
  }

  function applyChanges(target: YMapLike, base: JsonObject, wanted: JsonObject): void {
    const entries = created.get(target) ?? [];
    putBack(settle(entries));
    const next = sameJson(base, wanted) ? wanted : newIdsApart(base, wanted, healDoc(unpackRows(toJson(target), renamesOf(target))));
    const from = packRows(base);
    const to = packRows(next, base);
    edited.during(target, base, () => {
      creating = entries;
      try {
        writeRenames(target, base, next);
        showIds(target.get('comments'), own(base, 'comments'));
        changes(target, from, to);
        settleRenames(target, from, to);
      } finally {
        creating = undefined;
      }
    });
    settle(entries);
    if (entries.length > 0) created.set(target, entries);
    else created.delete(target);
    noteWritten(target, next);
  }

  function writeRenames(target: YMapLike, base: JsonObject, next: JsonObject): void {
    const entries = [...renameEntries(base, next), ...goneEntries(base, next)];
    const doc = target.doc;
    if (entries.length === 0 || !doc) return;
    const meta = doc.getMap(DOC_RENAMES);
    for (const [key, value] of entries) meta.set(key, build(value));
  }

  function settleRenames(target: YMapLike, from: JsonObject, to: JsonObject): void {
    const aliases = renamesOf(target);
    if (aliases.size === 0) return;
    const live = toJson(target);
    const cleaned = dropRowAliases(live, from, to, aliases);
    if (cleaned !== live) changes(target, live, cleaned, 'diagram', false);
  }

  function clearRenames(target: YMapLike): void {
    const doc = target.doc;
    if (!doc) return;
    const meta = doc.getMap(DOC_RENAMES);
    for (const key of [...meta.keys()]) meta.delete(key);
  }

  /** Remembers what `target` says after writing `next` when `next` is one of those that `readDoc` puts right. */
  function noteWritten(target: YMapLike, next: JsonObject): void {
    if (healDoc(next) === next) unhealed.delete(target);
    else unhealed.set(target, toJson(target));
  }

  function writeDoc(target: YMapLike, next: JsonObject): void {
    applyJson(target, packRows(next));
    clearRenames(target);
    noteWritten(target, next);
  }

  function readDoc(doc: YDocLike): JsonObject {
    const root = doc.getMap(DOC_ROOT);
    const json = toJson(root);
    const notes = notesOf(root);
    const read = unpackRows(json, parseRenames(notes));
    return withoutEmptyContainers(sameJson(unhealed.get(root), json) ? read : healDoc(withDefinitionsBack(read, parseGone(notes))));
  }

  function pruneNotes(doc: YDocLike, { now = Date.now(), unknownAt = now, rewritten, all = false }: PruneOptions = {}, origin?: unknown): boolean {
    const map = doc.getMap(DOC_RENAMES);
    const keys = [...map.keys()];
    if (keys.length === 0) return false;
    const notes = keys.filter(isNote);
    const known = new Set(notes);
    const forgotten = keys.filter((key) => !isNote(key) && !known.has(keyParts(key)?.[1] ?? ''));
    const isBig = JSON.stringify(notesOf(doc.getMap(DOC_ROOT))).length > MAX_NOTES_CHARS;
    const keepMs = isBig ? KEEP_MANY_NOTES_MS : KEEP_NOTES_MS;
    const old: string[] = [];
    const timed: [string, number][] = [];
    for (const key of notes) {
      const written = map.get(notedAtKey(key));
      const isTimed = typeof written === 'number' && !rewritten?.has(key);
      const at = isTimed ? written : rewritten?.has(key) ? now : unknownAt;
      if (all || now - at >= keepMs) old.push(key);
      else if (!isTimed) timed.push([key, at]);
    }
    if (old.length + timed.length + forgotten.length === 0) return false;
    doc.transact(() => {
      for (const key of forgotten) map.delete(key);
      for (const [key, at] of timed) map.set(notedAtKey(key), at);
      if (old.length > 0) takeOut(doc, map, old);
    }, origin);
    return true;
  }

  /** Deletes `notes`, and what they left in the rows, without a change in what the diagram says. */
  function takeOut(doc: YDocLike, map: YMapLike, notes: readonly string[]): void {
    const root = doc.getMap(DOC_ROOT);
    const said = readDoc(doc);
    const isAsWritten = sameJson(unhealed.get(root), toJson(root));
    const drop = (keys: readonly string[]): void => {
      for (const key of keys) {
        map.delete(key);
        map.delete(notedAtKey(key));
      }
      edited.aside(() => {
        const live = toJson(root);
        const now = readDoc(doc);
        if (!sameJson(now, said)) changes(root, packRows(now), packRows(said), 'diagram', false);
        const left = toJson(root);
        const clean = dropOrphanCells(left, renamesOf(root));
        if (clean !== left) changes(root, left, clean, 'diagram', false);
        if (isAsWritten && !sameJson(live, toJson(root))) unhealed.set(root, toJson(root));
      });
    };
    drop(notes);
    // A cell can depend on two notes, one that goes and one that stays. Without any note a cell says what is written in it.
    if (!sameJson(readDoc(doc), said)) drop([...map.keys()].filter(isNote));
  }

  /**
   * Keeps the creations still in place (with what they hold now) and returns the ones someone else's creation made at
   * the same time replaced, with the winner. Creations deleted or replaced by someone who saw them are dropped.
   */
  function settle(entries: Created[]): [Created, YTypeLike][] {
    const lost: [Created, YTypeLike][] = [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (!entry) continue;
      const cur = entry.parent.get(entry.key);
      if (cur === entry.value) {
        entry.json = jsonOf(entry.value);
        continue;
      }
      entries.splice(i, 1);
      const winner = (isMap(cur) && isMap(entry.value)) || (isArray(cur) && isArray(entry.value)) ? cur : undefined;
      if (winner && originOf(winner) === entry.origin) lost.push([entry, winner]);
    }
    return lost;
  }

  const putBack = (lost: [Created, YTypeLike][], onRestored?: (lost: YTypeLike) => void): void => {
    for (const [entry, winner] of lost) {
      mergeInto(winner, entry.json, entry.place);
      onRestored?.(entry.value);
    }
  };

  /** Adds to `target` what `json` has and it lacks: missing items at the end, missing keys, nested lists and objects merged. Whole values keep the one already there. */
  function mergeInto(target: YTypeLike, json: Json, place: Place): void {
    if (isArray(target) && Array.isArray(json)) {
      const items = itemsOf(target);
      for (const item of json) {
        if (items.some((x) => sameJson(x, item))) continue;
        target.insert(target.length, [build(item)]);
        items.push(item);
      }
      return;
    }
    if (!isMap(target) || !isObject(json)) return;
    for (const [key, value] of Object.entries(json)) {
      const cur = target.get(key);
      if (cur === undefined) target.set(key, build(value));
      else if (isWhole(place, key, value)) continue;
      else if (isMap(cur) && isObject(value)) mergeInto(cur, value, placeAt(place, key, value));
      else if (isArray(cur) && Array.isArray(value)) mergeInto(cur, value, placeIn(place, key) ?? 'other');
    }
  }

  function restoreLost(doc: YDocLike, origin?: unknown, onRestored?: (lost: YTypeLike) => void): boolean {
    const root = doc.getMap(DOC_ROOT);
    unhealed.delete(root);
    const entries = created.get(root) ?? [];
    const lost = settle(entries);
    if (entries.length === 0) created.delete(root);
    if (lost.length === 0 && !edited.hasLost(root)) {
      edited.giveBack(root);
      return false;
    }
    let isWritten = lost.length > 0;
    doc.transact(() => {
      putBack(lost, onRestored);
      isWritten = edited.giveBack(root) || isWritten;
    }, origin);
    return isWritten;
  }

  function changes(target: YMapLike, base: JsonObject, next: JsonObject, place: Place = 'diagram', heal = true): void {
    if (place === 'diagram' && heal) healLive(target, base, next);
    for (const key of new Set([...Object.keys(base), ...Object.keys(next)])) {
      const from = own(base, key);
      const to = own(next, key);
      if (sameJson(from, to)) continue;
      const cur = target.get(key);
      const kind = keptKind(place, key);
      if (to === undefined) {
        if (kind === 'list' && isArray(cur) && Array.isArray(from)) changeList(cur, from, [], placeIn(place, key));
        else if (kind === 'object' && isMap(cur) && isObject(from) && keepsEmpty(key, cur)) changes(cur, from, {}, placeAt(place, key, from));
        else target.delete(key);
        continue;
      }
      if (isWhole(place, key, to)) setKey(target, key, to, place);
      else if (isObject(to) && isMap(cur) && (isObject(from) || from === undefined)) {
        const inside = placeAt(place, key, to);
        changes(cur, from ?? {}, to, inside);
        if (inside === 'animation' && Object.keys(to).length === 0) writeEmptyAnimation(cur);
      } else if (Array.isArray(to) && isArray(cur) && (Array.isArray(from) || from === undefined)) changeList(cur, from, to, placeIn(place, key));
      else setKey(target, key, to, place);
    }
  }

  /** Gives the shared comments the ids that `seen` saw them with when two had the same one; in place, so two who do it at once leave no copy. */
  function showIds(list: unknown, seen: Json | undefined): void {
    if (!isArray(list) || !Array.isArray(seen)) return;
    const comments = itemsOf(list);
    const ids = new Set(comments.map(idOf));
    if (seen.every((item) => ids.has(idOf(item)))) return;
    const apart = withIdsApart({ comments }, 'comments').comments;
    if (!Array.isArray(apart) || apart.length !== comments.length) return;
    apart.forEach((item, i) => {
      const map = list.get(i);
      const id = idOf(item);
      if (isMap(map) && id !== undefined && map.get('id') !== id) map.set('id', id);
    });
  }

  /**
   * Whoever changes the animation of a diagram that a merge left wrong saw it already put right: then it is written so
   * first, for their changes to find what they saw. Nobody else writes it, since each reader puts it right by itself.
   */
  function healLive(target: YMapLike, base: JsonObject, next: JsonObject): void {
    const { type } = next;
    const keys = [...HEALED_KEYS, ...(HEALED_KEYS_OF.get(type) ?? [])];
    if (keys.every((key) => sameJson(own(base, key), own(next, key)))) return;
    const aliases = renamesOf(target);
    const seen = unpackRows(base, aliases);
    if (healDiagram(seen) !== seen) return;
    const live: JsonObject = type === undefined ? {} : { type };
    for (const key of keys) {
      const value = target.get(key);
      if (isMap(value)) live[key] = toJson(value);
      else if (isArray(value)) live[key] = itemsOf(value);
      else if (typeof value === 'number') live[key] = value;
    }
    const read = unpackRows(live, aliases);
    const healed = healDiagram(read);
    if (healed !== read) changes(target, live, packRows(healed), 'diagram', false);
  }

  const mergeOwn: MergeOwn = (base, next, live, isStep) =>
    edited.aside(() => {
      const scratch = new Y.Doc();
      const map = scratch.getMap(DOC_ROOT);
      const place = isStep ? 'step' : 'action';
      scratch.transact(() => {
        applyJson(map, live, place);
        changes(map, base, next, place);
      });
      return toJson(map);
    });

  function changeList(arr: YArrayLike, base: Json[] | undefined, next: Json[], known?: Place): void {
    const live = known === 'step' && base ? itemsOf(arr) : undefined;
    const merged = live && base && !sameJson(live, base) ? mergeStepTrees(base, next, live, mergeOwn) : undefined;
    if (merged) changeArray(arr, live, merged, known);
    else changeArray(arr, base, next, known);
  }

  /** `base` is undefined when the list is new for the person who wrote `next`, but someone else already created it. */
  function changeArray(arr: YArrayLike, base: Json[] | undefined, next: Json[], known?: Place): void {
    const current = itemsOf(arr);
    const baseIds = keysOf(base ?? []);
    const nextIds = keysOf(next);
    const before = baseIds && byKey(baseIds, base ?? []);
    const curIds = before && alignedKeys(current, before);
    if (before && nextIds && curIds) return changeKeyed(arr, curIds, before, byKey(nextIds, next), known);
    changeUnkeyed(arr, current, base ?? sharedItems(next, current), next, known);
  }

  /** The items of `next` that `current` has too. */
  function sharedItems(next: Json[], current: Json[]): Json[] {
    const { to } = pairItems(next, current);
    return next.filter((item, i) => sameJson(item, current[to[i] ?? -1]));
  }

  /**
   * Lists whose items have no ids: what changed from `base` to `next` is done to the same items of the live list. An
   * item someone else deleted stays deleted, a moved one takes along what others changed in it, and new ones go after
   * their previous neighbour.
   */
  function changeUnkeyed(arr: YArrayLike, current: Json[], base: Json[], next: Json[], known?: Place): void {
    const mine = pairItems(base, next);
    const live = pairItems(base, current);
    const gone = new Set<number>();
    /** Live index of each item of `next` that stays where it is. */
    const kept = new Map<number, number>();
    /** What to insert for each item of `next` that is new, or moved. */
    const added = new Map(next.entries());
    /** The moved items that were edited too: what they were before. */
    const editedMoves = new Map<number, Json>();
    base.forEach((item, i) => {
      const j = mine.to[i] ?? -1;
      const k = live.to[i] ?? -1;
      const value = next[j];
      added.delete(j);
      if (k < 0) return;
      if (value === undefined) {
        gone.add(k);
      } else if (mine.moved.has(i)) {
        gone.add(k);
        const changed = !sameJson(item, value);
        const untouched = sameJson(item, current[k]);
        added.set(j, changed && untouched ? value : (current[k] ?? value));
        if (changed && !untouched) editedMoves.set(j, item);
      } else {
        kept.set(j, k);
        changeItem(arr, k, item, value, known);
      }
    });

    /** Index each live item has once the ones in `gone` are deleted. */
    const place: number[] = [];
    let left = 0;
    for (let k = 0; k < current.length; k++) place.push(gone.has(k) ? left : left++);
    for (let end = current.length; end > 0; end--) {
      let start = end;
      while (start > 0 && gone.has(start - 1)) start--;
      if (start === end) continue;
      arr.delete(start, end - start);
      end = start;
    }

    const inserts = new Map<number, number[]>();
    let spot = 0;
    for (let j = 0; j < next.length; j++) {
      const k = kept.get(j);
      if (k !== undefined) {
        spot = (place[k] ?? 0) + 1;
      } else if (added.has(j)) {
        const together = inserts.get(spot);
        if (together) together.push(j);
        else inserts.set(spot, [j]);
      }
    }
    for (const [at, items] of [...inserts].sort(([a], [b]) => b - a)) {
      arr.insert(at, items.map((j) => build(added.get(j) ?? null)));
      items.forEach((j, n) => {
        const before = editedMoves.get(j);
        if (before !== undefined) changeItem(arr, at + n, before, next[j] ?? null, known);
      });
    }
  }

  /** Does to item `i` of `arr` what changed from `from` to `to`. */
  function changeItem(arr: YArrayLike, i: number, from: Json, to: Json, known?: Place): void {
    if (sameJson(from, to)) return;
    const cur = arr.get(i);
    if (isObject(from) && isObject(to) && isMap(cur)) {
      const place = placeOf(to, known);
      edited.note(cur, place);
      changes(cur, from, to, place);
    } else if (Array.isArray(from) && Array.isArray(to) && isArray(cur)) changeArray(cur, from, to);
    else setAt(arr, i, to, known);
  }

  const byKey = (keys: string[], items: Json[]): Map<string, JsonObject> => new Map(items.flatMap((item, i) => (isObject(item) ? [[keys[i] ?? '', item] as const] : [])));

  /**
   * Keys of the live items, lined up with `base`: when an id repeats, the live item equal to a base item takes that
   * item's key (then the rest in order), and live items no base item matches get keys of their own, so nobody else's
   * item is edited or removed by mistake.
   */
  function alignedKeys(current: unknown[], base: Map<string, JsonObject>): string[] | undefined {
    const keys = keysOf(current);
    if (!keys) return undefined;
    const idAt = (i: number): string => idOf(current[i]) ?? '';
    const repeated = new Set(keys.filter((k) => k.includes('\u0000')).map((k) => k.slice(0, k.indexOf('\u0000'))));
    for (const id of repeated) {
      const free = keys.flatMap((_k, i) => (idAt(i) === id ? [i] : []));
      const wanted = [...base].filter(([, item]) => idOf(item) === id);
      const take = (key: string, at: number): void => {
        keys[free[at] ?? -1] = key;
        free.splice(at, 1);
      };
      const unmatched = wanted.filter(([key, item]) => {
        const at = free.findIndex((i) => sameJson(current[i], item));
        if (at < 0) return true;
        take(key, at);
        return false;
      });
      for (const [key] of unmatched) if (free.length > 0) take(key, 0);
      free.forEach((i, n) => (keys[i] = `${id}\u0000live${n}`));
    }
    return keys;
  }

  /** Those that whoever wrote `after` put in another place. */
  function movedKeys(before: Map<string, JsonObject>, after: Map<string, JsonObject>): Set<string> {
    const old = [...before.keys()].filter((id) => after.has(id));
    const { moved } = pairItems(old, [...after.keys()].filter((id) => before.has(id)));
    return new Set(old.filter((_id, i) => moved.has(i)));
  }

  function changeKeyed(arr: YArrayLike, ids: string[], before: Map<string, JsonObject>, after: Map<string, JsonObject>, known?: Place): void {
    for (const id of before.keys()) {
      const at = ids.indexOf(id);
      if (after.has(id) || at < 0) continue;
      arr.delete(at, 1);
      ids.splice(at, 1);
    }
    const moved = isOrdered(known) ? movedKeys(before, after) : undefined;
    let previous: string | undefined;
    for (const [id, item] of after) {
      const old = before.get(id);
      const at = ids.indexOf(id);
      if (at >= 0) {
        const cur = arr.get(at);
        if (old && isMap(cur)) {
          const place = placeOf(item, known);
          if (!sameJson(old, item)) edited.note(cur, place);
          changes(cur, old, item, place);
        }
        else if (!old) setAt(arr, at, item, known);
        if (moved?.has(id)) {
          const now = itemsOf(arr)[at] ?? item;
          arr.delete(at, 1);
          ids.splice(at, 1);
          const pos = previous === undefined ? 0 : ids.indexOf(previous) + 1;
          arr.insert(pos, [build(now)]);
          ids.splice(pos, 0, id);
        }
      } else if (!old) {
        const pos = previous === undefined ? 0 : ids.indexOf(previous) + 1;
        arr.insert(pos, [build(item)]);
        ids.splice(pos, 0, id);
      }
      if (ids.includes(id)) previous = id;
    }
  }

  const toJson = (map: YMapLike): JsonObject => mapJson(map);

  const isPages = (value: unknown, root: YMapLike): boolean => isArray(value) && keyOf(value) === 'pages' && parentOf(value) === root;

  /** The diagrams that a list or an object of the document is or has: the root, and the one of each page. Anything else with a `type` is not one. */
  function diagramsIn(value: unknown, root: YMapLike): YMapLike[] {
    if (value === root) return [root, ...diagramsIn(root.get('pages'), root)];
    if (isArray(value)) return isPages(value, root) ? value.toArray().flatMap((page) => diagramsIn(page, root)) : [];
    if (!isMap(value)) return [];
    const owner = parentOf(value);
    if (isPages(owner, root)) return [...value.keys()].flatMap((key) => diagramsIn(value.get(key), root));
    return owner && isPages(parentOf(owner), root) && typeof value.get('type') === 'string' ? [value] : [];
  }

  function ensureContainersIn(doc: YDocLike, values: Iterable<unknown>, origin?: unknown): boolean {
    const root = doc.getMap(DOC_ROOT);
    let added = false;
    doc.transact(() => {
      for (const diagram of [...values].flatMap((value) => diagramsIn(value, root))) {
        for (const [key, kind] of Object.entries(SHARED_CONTAINERS)) {
          if (diagram.get(key) !== undefined) continue;
          diagram.set(key, kind === 'list' ? new Y.Array() : new Y.Map());
          added = true;
        }
      }
    }, origin);
    return added;
  }

  return {
    applyJson: writeDoc,
    applyChanges,
    restoreLost,
    toYjs: (value) => build(isObject(value) ? packRows(value) : value),
    toJson: (map) => unpackRows(toJson(map), renamesOf(map)),
    setDoc: (doc, next, origin) => doc.transact(() => writeDoc(doc.getMap(DOC_ROOT), next), origin),
    readDoc,
    pruneNotes,
    ensureContainers: (doc, origin) => ensureContainersIn(doc, [doc.getMap(DOC_ROOT)], origin),
    ensureContainersIn,
    docFromJson(json) {
      const doc = new Y.Doc();
      doc.transact(() => writeDoc(doc.getMap(DOC_ROOT), json));
      return doc;
    },
  };
}

/** Name of the map with the document's shared text: one Y.Text per format, so a format switch starts a text of its own. */
export const DOC_SOURCE = 'source';

/** The part of a Y.Text these functions use. */
interface YTextLike {
  readonly length: number;
  insert(index: number, text: string): void;
  delete(index: number, length: number): void;
  toString(): string;
}

/** At `index` of the old text, `remove` characters go and `insert` comes in their place. */
export interface TextEdit {
  index: number;
  remove: number;
  insert: string;
}

const splitLines = (text: string): string[] => text.split(/(?<=\n)/);

/** One edit replacing `removed` (at `index`) with `inserted`, without their common start and end. */
function trimmedEdit(index: number, removed: string, inserted: string): TextEdit | undefined {
  if (removed === inserted) return undefined;
  const max = Math.min(removed.length, inserted.length);
  let start = 0;
  while (start < max && removed[start] === inserted[start]) start++;
  let end = 0;
  while (end < max - start && removed[removed.length - 1 - end] === inserted[inserted.length - 1 - end]) end++;
  return { index: index + start, remove: removed.length - start - end, insert: inserted.slice(start, inserted.length - end) };
}

/**
 * The edits that turn `from` into `to`, in order, with indexes of `from`. Lines that did not change are left alone (a
 * line diff) and a changed run of lines keeps its common start and end, so the cursors of people elsewhere stay put.
 */
export function textEdits(from: string, to: string): TextEdit[] {
  if (from === to) return [];
  const a = splitLines(from);
  const b = splitLines(to);
  let head = 0;
  let headLength = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) headLength += a[head++]?.length ?? 0;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const ops = lineOps(midA, midB, MAX_LINE_EDITS);
  if (!ops) {
    const edit = trimmedEdit(headLength, midA.join(''), midB.join(''));
    return edit ? [edit] : [];
  }
  const edits: TextEdit[] = [];
  let i = 0;
  let j = 0;
  let at = headLength;
  for (let o = 0; o < ops.length; ) {
    if (ops[o] === KEEP) {
      at += midA[i++]?.length ?? 0;
      j++;
      o++;
      continue;
    }
    let removed = '';
    let inserted = '';
    for (; o < ops.length && ops[o] !== KEEP; o++) {
      if (ops[o] === REMOVE) removed += midA[i++] ?? '';
      else inserted += midB[j++] ?? '';
    }
    const edit = trimmedEdit(at, removed, inserted);
    if (edit) edits.push(edit);
    at += removed.length;
  }
  return edits;
}

/** Applies `edits` (indexes of the text before them, in order) to `text`. */
export function applyTextEdits(text: string, edits: readonly TextEdit[]): string {
  let out = text;
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    if (e) out = out.slice(0, e.index) + e.insert + out.slice(e.index + e.remove);
  }
  return out;
}

/** Turns the shared `text` into `next` with `textEdits`; call it inside a transaction so it is one update. Returns whether it changed. */
export function writeText(text: YTextLike, next: string): boolean {
  const edits = textEdits(text.toString(), next);
  for (let i = edits.length - 1; i >= 0; i--) {
    const e = edits[i];
    if (!e) continue;
    if (e.remove > 0) text.delete(e.index, e.remove);
    if (e.insert) text.insert(e.index, e.insert);
  }
  return edits.length > 0;
}
