import * as Y from 'yjs';
import type { DeleteSet } from './keep-moves';
import type { StackItem } from './undo-steps';
import { RESTORE_ORIGIN } from './yjs';

export interface FieldGuard {
  /** After others' changes arrive: keeps the values that lost to one of this tab, or to something it removed, so an undo can still use them. */
  keep: (tr: Y.Transaction) => void;
  /**
   * After this tab's undo or redo of `step`: puts a value in the fields it left without any. `removed` is what this
   * undo took away.
   */
  restore: (step: StackItem, removed: DeleteSet) => void;
}

/** What `item` says when it is a plain value of a map; undefined for a list, an object or a value already forgotten. */
const plainValue = (item: Y.Item): { value: unknown } | undefined => (item.content instanceof Y.ContentAny ? { value: item.content.arr.at(-1) } : undefined);

/** The map that holds `item` now: an undo brings back a removed one as a copy. */
function liveParent(ydoc: Y.Doc, item: Y.Item): { map: Y.Map<unknown>; copied: boolean } | undefined {
  if (!(item.parent instanceof Y.Map)) return undefined;
  let holder = item.parent._item;
  if (holder === null || !holder.deleted) return { map: item.parent, copied: false };
  while (holder !== null && holder.redone !== null) {
    const copy: unknown = Y.getItem(ydoc.store, holder.redone);
    holder = copy instanceof Y.Item ? copy : null;
  }
  const map: unknown = holder !== null && !holder.deleted && holder.content instanceof Y.ContentType ? holder.content.type : undefined;
  return map instanceof Y.Map ? { map, copied: true } : undefined;
}

/**
 * Two people set the same field at once, or one sets a field of something the other removes. Yjs does not bring back
 * the old value on undo then, because someone else wrote after it, and the field ends without any: a box without its
 * label, a position without `x`, a style without `order`, which does not even draw. This puts there what the other person
 * wrote or, when that is not known, what the field said before the step.
 */
export function guardFields(ydoc: Y.Doc): FieldGuard {
  const others = (item: Y.Item): boolean => item.id.client !== ydoc.clientID;

  function keep(tr: Y.Transaction): void {
    Y.iterateDeletedStructs(tr, tr.deleteSet, (item) => {
      if (!(item instanceof Y.Item) || item.parentSub === null || !others(item)) return;
      if (item.id.clock >= (tr.beforeState.get(item.id.client) ?? 0) && plainValue(item)) item.keep = true;
    });
  }

  function restore({ insertions, deletions }: StackItem, removed: DeleteSet): void {
    ydoc.transact((tr) => {
      Y.iterateDeletedStructs(tr, deletions, (item) => {
        if (!(item instanceof Y.Item) || item.parentSub === null || item.redone !== null) return;
        const parent = liveParent(ydoc, item);
        if (!parent || parent.map.has(item.parentSub)) return;
        // What the step wrote and wrote over itself (a long press) is not from before it.
        let found = Y.isDeleted(insertions, item.id) ? undefined : plainValue(item);
        let wasThere = parent.copied;
        for (let later = item.right; later !== null; later = later.right) {
          if (others(later)) found = plainValue(later) ?? found;
          wasThere ||= Y.isDeleted(removed, later.id);
        }
        if (found && wasThere) parent.map.set(item.parentSub, found.value);
      });
    }, RESTORE_ORIGIN);
  }

  return { keep, restore };
}
