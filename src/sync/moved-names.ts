import { sameJson } from '../model/list-pairs.js';
import type { JsonObject, YMapLike } from './json-yjs.js';
import { owed, without, type Change } from './owed.js';
import type { Place } from './places.js';
import { isByOther, isDeleted, parentOf } from './yjs-item.js';

/*
 * What has a name of its own and an order (a scenario, a row, an endpoint, a task) is also deleted and made again when
 * someone moves it. The new one has the same name in the same list, so what this copy changed in the old one goes there.
 */

interface NamedEdit extends Change {
  place: Place;
}

interface Tools {
  mapsOf: (list: unknown) => YMapLike[];
  read: (map: YMapLike, place: Place) => JsonObject;
  /** Does to `map` what changed from `from` to `to`. */
  change: (map: YMapLike, from: JsonObject, to: JsonObject, place: Place) => void;
  idOf: (item: unknown) => string | undefined;
}

export interface NamedMemory {
  /** Call it before changing an item of a list of the document of `root`. */
  note(root: YMapLike, item: YMapLike, place: Place): void;
  /** Call it when all the changes are written. */
  settle(root: YMapLike): void;
  hasLost(root: YMapLike): boolean;
  /** Does the lost changes again, where the things are now, and says whether it wrote; call it inside a transaction. */
  giveBack(root: YMapLike): boolean;
}

const MOST_EDITS = 200;

export function namedMemory({ mapsOf, read, change, idOf }: Tools): NamedMemory {
  const memories = new WeakMap<YMapLike, Map<YMapLike, NamedEdit>>();
  const hasLost = (root: YMapLike): boolean => [...(memories.get(root)?.keys() ?? [])].some(isDeleted);

  /** The new ones that others made in the list of `map`: two when two people moved it, and they have to stay equal to be one again. */
  function homesOf(map: YMapLike, { place, after }: NamedEdit): YMapLike[] {
    const list = parentOf(map);
    const id = idOf(after);
    if (id === undefined || !list || isDeleted(list)) return [];
    return mapsOf(list).filter((item) => isByOther(item) && idOf(read(item, place)) === id);
  }

  return {
    hasLost,
    note(root, item, place) {
      const edits = memories.get(root) ?? new Map<YMapLike, NamedEdit>();
      memories.set(root, edits);
      if (edits.has(item)) return;
      const before = read(item, place);
      edits.set(item, { place, before, after: before });
      const [oldest] = edits.keys();
      if (edits.size > MOST_EDITS && oldest) edits.delete(oldest);
    },
    settle(root) {
      for (const [map, edit] of memories.get(root) ?? []) if (!isDeleted(map)) edit.after = read(map, edit.place);
    },
    giveBack(root) {
      let isWritten = false;
      const edits = memories.get(root);
      if (!edits) return false;
      for (const [map, edit] of [...edits]) {
        const { place } = edit;
        if (!isDeleted(map)) {
          const after = read(map, place);
          const before = without(edit, after);
          if (sameJson(before, after)) edits.delete(map);
          else edits.set(map, { place, before, after });
          continue;
        }
        edits.delete(map);
        for (const home of homesOf(map, edit)) {
          const before = read(home, place);
          const lost = owed(edit.before, edit.after, before, place);
          if (!lost) continue;
          change(home, ...lost, place);
          isWritten = true;
          edits.set(home, { place, before, after: read(home, place) });
        }
      }
      if (edits.size === 0) memories.delete(root);
      return isWritten;
    },
  };
}
