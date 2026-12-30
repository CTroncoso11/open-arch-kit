import { sameDoc, type Json, type JsonObject } from 'oak-sync';
import * as Y from 'yjs';
import { RESTORE_ORIGIN, sync } from './yjs';

/** A key of an object, or the id of an item of a list of objects with ids. */
type Step = { key: string } | { id: string };

/** An item someone else put inside a list or object this tab created, and where it sits. */
export interface Foreign {
  /** The list or object that holds it, from the document root. */
  path: Step[];
  at: Step;
  /** Id of the item before it in its list. */
  after?: string;
  value: Json;
}

/** A list without ids that this tab created (the steps, the rows of a table), with what others put in it. */
interface ForeignList {
  /** The list, from the document root: its last step is a key. */
  path: Step[];
  /** The items of others or, in rows of cells, all the rows with the text of this tab blank. */
  items: Json[];
}

/** An object of a list without ids that this tab put there (a step it moved), where others wrote some fields. */
interface ForeignFields {
  list: Y.Array<unknown>;
  item: Y.Map<unknown>;
  own: JsonObject;
  others: JsonObject;
}

export interface ForeignContent {
  items: Foreign[];
  lists: ForeignList[];
  fields: ForeignFields[];
}

export interface ForeignGuard {
  /** Before this tab's undo or redo: what others put inside the lists and objects this tab created. */
  snapshot: () => ForeignContent;
  /**
   * After it: puts back what it took away with them, as a change undo never tracks. `from` is the clock of this tab
   * before the undo. Returns how many came back.
   */
  restore: (before: ForeignContent, from: number) => number;
  /** After this tab's own edit: forgets the put-back items it removed, so a later undo or redo may remove them again. */
  prune: () => void;
}

export type Container = Y.Map<unknown> | Y.Array<unknown>;

const isContainer = (value: unknown): value is Container => value instanceof Y.Map || value instanceof Y.Array;

export const idOf = (value: unknown): string | undefined => {
  if (!(value instanceof Y.Map)) return undefined;
  const id: unknown = value.get('id');
  return typeof id === 'string' ? id : undefined;
};

/** The items of a list of objects with ids, with their ids; undefined for any other list. */
function keyedItems(arr: Y.Array<unknown>): [Y.Map<unknown>, string][] | undefined {
  const items: [Y.Map<unknown>, string][] = [];
  for (const item of arr.toArray()) {
    const id = idOf(item);
    if (id === undefined || !(item instanceof Y.Map)) return undefined;
    items.push([item, id]);
  }
  return items;
}

/** An item of a list, by the client and the clock that inserted it. */
interface Entry {
  client: number;
  clock: number;
  value: unknown;
}

function entriesOf(list: Y.Array<unknown>): Entry[] {
  const out: Entry[] = [];
  for (let item = list._start; item !== null; item = item.right) {
    if (item.deleted || !item.countable) continue;
    const { client, clock } = item.id;
    item.content.getContent().forEach((value: unknown, i) => out.push({ client, clock: clock + i, value }));
  }
  return out;
}

const jsonOf = (value: unknown): Json => (isContainer(value) ? (value.toJSON() as Json) : (value as Json));

const placeKey = (path: Step[], at: Step): string => JSON.stringify([...path, at]);

const child = (container: Container, step: Step): unknown => {
  if ('key' in step) return container instanceof Y.Map ? container.get(step.key) : undefined;
  return container instanceof Y.Array ? keyedItems(container)?.find(([, id]) => id === step.id)?.[0] : undefined;
};

/**
 * The list or object at `path`. Missing objects and lists at keys are created when `create` is set; an item of a
 * list that is gone stays gone (it was removed, so what it held goes with it).
 */
function containerAt(root: Y.Map<unknown>, path: Step[], leaf: Step, create: boolean): Container | undefined {
  let at: Container = root;
  for (const [i, step] of path.entries()) {
    let next = child(at, step);
    if (next === undefined && create && 'key' in step && at instanceof Y.Map) {
      next = 'id' in (path[i + 1] ?? leaf) ? new Y.Array() : new Y.Map();
      at.set(step.key, next);
    }
    if (!isContainer(next)) return undefined;
    at = next;
  }
  return at;
}

/** The place of a style is this tab's, but what others wrote in the style does not draw without it. */
const goesAlong = (container: Container, at: Step): boolean => 'key' in at && at.key === 'order' && container instanceof Y.Map && typeof container.get('order') === 'number';

const present = (root: Y.Map<unknown>, path: Step[], at: Step): boolean => {
  const container = containerAt(root, path, at, false);
  return container !== undefined && child(container, at) !== undefined;
};

function putBack(root: Y.Map<unknown>, { path, at, after, value }: Foreign): boolean {
  const container = containerAt(root, path, at, true);
  if ('key' in at) {
    if (!(container instanceof Y.Map) || container.has(at.key)) return false;
    container.set(at.key, sync.toYjs(value));
    return true;
  }
  const items = container instanceof Y.Array ? keyedItems(container) : undefined;
  if (!(container instanceof Y.Array) || !items || items.some(([, id]) => id === at.id)) return false;
  const before = after === undefined ? -1 : items.findIndex(([, id]) => id === after);
  container.insert(before >= 0 ? before + 1 : items.length, [sync.toYjs(value)]);
  return true;
}

/**
 * Yjs undo removes what this tab's step inserted, and with a list or object it removes everything inside, also what
 * other people added there since (a reply in the comment list this tab created, the comment a merge restored into it,
 * the position someone else dragged). Those items are put back. Items are this tab's when this tab's client inserted
 * them and did not put them back here.
 */
export function guardForeign(ydoc: Y.Doc, root: Y.Map<unknown>): ForeignGuard {
  const restored = new Map<string, { path: Step[]; at: Step }>();
  const mine = (type: Y.Item, path: Step[], at: Step): boolean => type.id.client === ydoc.clientID && !restored.has(placeKey(path, at));
  /** Clocks of the items of lists without ids that this tab inserted for others: put back here, or by a redo. */
  const forOthers = new Set<number>();
  const ownEntry = ({ client, clock }: Entry): boolean => client === ydoc.clientID && !forOthers.has(clock);

  /** What others have in a list without ids that this tab created. */
  function othersIn(entries: readonly Entry[]): Json[] {
    const rows = entries.flatMap(({ value }) => (value instanceof Y.Array ? [value] : []));
    if (rows.length < entries.length || rows.length === 0) return entries.filter((entry) => !ownEntry(entry)).map(({ value }) => jsonOf(value));
    const touched = entries.some((entry) => !ownEntry(entry)) || rows.some((row) => entriesOf(row).some((cell) => !ownEntry(cell)));
    if (!touched) return [];
    return entries.map((entry, i): Json => (ownEntry(entry) ? entriesOf(rows[i] ?? new Y.Array()).map((cell) => (ownEntry(cell) ? '' : jsonOf(cell.value))) : jsonOf(entry.value)));
  }

  /** The fields that others wrote in an object this tab put in a list without ids. */
  function fieldsIn(list: Y.Array<unknown>, item: Y.Map<unknown>): ForeignFields | undefined {
    const own: JsonObject = {};
    const others: JsonObject = {};
    for (const [key, field] of item._map) if (!field.deleted) (field.id.client === ydoc.clientID ? own : others)[key] = jsonOf(item.get(key));
    return Object.keys(others).length > 0 ? { list, item, own, others } : undefined;
  }

  function snapshot(): ForeignContent {
    const out: ForeignContent = { items: [], lists: [], fields: [] };
    const visitUnkeyed = (list: Y.Array<unknown>, path: Step[], inMine: boolean): void => {
      const entries = entriesOf(list);
      const items = inMine ? othersIn(entries) : [];
      if (items.length > 0) out.lists.push({ path, items });
      for (const entry of entries) {
        const fields = ownEntry(entry) && entry.value instanceof Y.Map ? fieldsIn(list, entry.value) : undefined;
        if (fields) out.fields.push(fields);
      }
    };
    const visit = (container: Container, path: Step[], inMine: boolean): void => {
      const entries: [Y.Item, unknown, Step, string | undefined][] = [];
      if (container instanceof Y.Map) {
        for (const [key, item] of container._map) if (!item.deleted) entries.push([item, container.get(key), { key }, undefined]);
      } else {
        const keyed = keyedItems(container);
        if (!keyed) return visitUnkeyed(container, path, inMine);
        let previous: string | undefined;
        for (const [item, id] of keyed) {
          if (item._item) entries.push([item._item, item, { id }, previous]);
          previous = id;
        }
      }
      const shared = entries.some(([item, , at]) => !mine(item, path, at));
      for (const [item, value, at, after] of entries) {
        const own = mine(item, path, at) && !(shared && goesAlong(container, at));
        if (!own && inMine) out.items.push({ path, at, after, value: jsonOf(value) });
        else if (isContainer(value)) visit(value, [...path, at], inMine || own);
      }
    };
    visit(root, [], false);
    return out;
  }

  /** From now on, the items of `list` that say the same as `items` count as others'. Rows are compared cell by cell. */
  function markForOthers(list: Y.Array<unknown>, items: readonly Json[]): void {
    const left = [...items];
    entriesOf(list).forEach((entry, i) => {
      const wanted = items[i];
      if (entry.value instanceof Y.Array && Array.isArray(wanted)) {
        entriesOf(entry.value).forEach((cell, c) => {
          if (cell.value !== '' && cell.value === wanted[c]) forOthers.add(cell.clock);
        });
        return;
      }
      const json = jsonOf(entry.value);
      const at = left.findIndex((item) => sameDoc(item, json));
      if (at < 0) return;
      left.splice(at, 1);
      if (entry.client === ydoc.clientID) forOthers.add(entry.clock);
    });
  }

  function putBackList({ path, items }: ForeignList): boolean {
    const at = path.at(-1);
    if (!at || !('key' in at)) return false;
    const holder = containerAt(root, path.slice(0, -1), at, true);
    if (!(holder instanceof Y.Map)) return false;
    const there: unknown = holder.get(at.key);
    if (there === undefined) holder.set(at.key, sync.toYjs(items));
    const list: unknown = holder.get(at.key);
    if (list instanceof Y.Array) markForOthers(list, items);
    return there === undefined;
  }

  /** The step went back to where it was, as it was: gives it what others wrote in the one this undo took away. */
  function putBackFields({ list, item, own, others }: ForeignFields, from: number): boolean {
    if (!item._item?.deleted || list._item?.deleted) return false;
    const equalFields = (value: Y.Map<unknown>): number => Object.keys(own).filter((key) => sameDoc(own[key], jsonOf(value.get(key)))).length;
    const [back] = entriesOf(list)
      .filter(({ client, clock }) => client === ydoc.clientID && clock >= from)
      .flatMap(({ value }) => (value instanceof Y.Map ? [{ value, equal: equalFields(value) }] : []))
      .sort((a, b) => b.equal - a.equal);
    if (!back || back.equal === 0) return false;
    for (const [key, value] of Object.entries(others)) back.value.set(key, sync.toYjs(value));
    return true;
  }

  function restore({ items, lists, fields }: ForeignContent, from: number): number {
    let count = 0;
    ydoc.transact(() => {
      for (const f of items) {
        if (present(root, f.path, f.at) || !putBack(root, f)) continue;
        restored.set(placeKey(f.path, f.at), { path: f.path, at: f.at });
        count++;
      }
      for (const list of lists) if (putBackList(list)) count++;
      for (const field of fields) if (putBackFields(field, from)) count++;
    }, RESTORE_ORIGIN);
    return count;
  }

  function prune(): void {
    for (const [key, { path, at }] of restored) if (!present(root, path, at)) restored.delete(key);
  }

  return { snapshot, restore, prune };
}
