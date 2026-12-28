import { sameDoc, type JsonObject } from 'oak-sync';
import * as Y from 'yjs';
import type { DeleteSet } from './keep-moves';
import { rebaseDoc } from './text-source';

export type StackItem = Y.UndoManager['undoStack'][number];

/** What an edit starts from or ends in: the diagram, or the shared text when it is typed. */
type Said = JsonObject | string;

export interface StepGuard {
  /** Before an edit of this tab. */
  begin: () => void;
  /** After it: `before` is what it was made on (undefined when that does not tell what the step changes) and `after` what it left. */
  note: (before: Said | undefined, after: Said) => void;
  /**
   * Takes the last step out when all its edits together change nothing (a value that went up and came back): an undo
   * of it would do nothing. Returns whether it did.
   */
  dropEmpty: () => boolean;
  /** Before an undo or a redo: the steps of `stack` leave alone the fields where someone else's later value is back. */
  spare: (stack: readonly StackItem[]) => void;
  /** After an undo or a redo of `from`, which made the opposite step `to`. */
  carry: (from: StackItem, to: StackItem) => void;
  /** After others' changes arrive: remembers what they took away. */
  keep: (tr: Y.Transaction) => void;
  /** Whether someone else took away, or wrote over, something that one of `steps` changed. */
  takenByOthers: (steps: readonly StackItem[]) => boolean;
}

/** How many removals of others wait before they become one, so a long session does not fill the memory. */
const MERGE_AT = 200;

/** `set` without the items `client` made from `clock` on, `len` of them. */
export function withoutRange(set: DeleteSet, client: number, clock: number, len: number): DeleteSet {
  const out = Y.mergeDeleteSets([set]);
  const ranges = out.clients.get(client);
  if (!ranges) return out;
  const end = clock + len;
  const left = ranges.flatMap((r) => {
    const rEnd = r.clock + r.len;
    if (rEnd <= clock || r.clock >= end) return [r];
    const kept: typeof ranges = [];
    if (r.clock < clock) kept.push({ clock: r.clock, len: clock - r.clock });
    if (rEnd > end) kept.push({ clock: end, len: rEnd - end });
    return kept;
  });
  // Yjs does not read a client without ranges.
  if (left.length > 0) out.clients.set(client, left);
  else out.clients.delete(client);
  return out;
}

/** What is in both sets. */
function common(a: DeleteSet, b: DeleteSet): DeleteSet {
  const both = Y.createDeleteSet();
  for (const [client, ranges] of a.clients) {
    const shared = ranges.flatMap((r) =>
      (b.clients.get(client) ?? []).flatMap((o) => {
        const clock = Math.max(r.clock, o.clock);
        const len = Math.min(r.clock + r.len, o.clock + o.len) - clock;
        return len > 0 ? [{ clock, len }] : [];
      }),
    );
    if (shared.length > 0) both.clients.set(client, shared);
  }
  return both;
}

/**
 * Yjs does not bring a value back when it finds a later one that no step took away: it takes that one for another
 * person's. `gone` are values that this tab wrote and took away itself, so a step remembers them as made and removed
 * in it, which changes nothing else.
 */
function markOwn(step: StackItem, gone: DeleteSet): void {
  step.insertions = Y.mergeDeleteSets([step.insertions, gone]);
  step.deletions = Y.mergeDeleteSets([step.deletions, gone]);
}

/** The items of `set`, whole. */
function* itemsOf(ydoc: Y.Doc, set: DeleteSet): Generator<Y.Item | Y.GC> {
  for (const [client, ranges] of set.clients)
    for (const { clock, len } of ranges)
      for (let at = clock; at < clock + len; ) {
        const item: Y.Item | Y.GC = Y.getItem(ydoc.store, Y.createID(client, at));
        yield item;
        at = item.id.clock + item.length;
      }
}

/** Knows what each undo step of this tab really changes, and which ones someone else left without effect. */
export function guardSteps(ydoc: Y.Doc, history: Y.UndoManager): StepGuard {
  /** The step the edits of this tab join now, with what there was before it and after its last edit. */
  let open: { step: StackItem; before: Said | undefined; after: Said } | undefined;
  /** The step made since the last `begin`. */
  let fresh: StackItem | undefined;
  let taken: DeleteSet[] = [];
  const covered = new WeakSet<StackItem>();
  /** What this tab had undone before this edit: the edit ends its redo. */
  let undone: DeleteSet | undefined;

  history.on('stack-item-added', ({ stackItem, type }: { stackItem: StackItem; type: 'undo' | 'redo' }) => {
    if (type === 'undo') fresh = stackItem;
    open = undefined;
  });

  /** What the open step started from, with what others changed between its last edit and this one. */
  const startFor = (before: Said | undefined): Said | undefined => {
    if (!open || open.after === before) return open?.before;
    const { before: start, after } = open;
    return typeof start === 'object' && typeof after === 'object' && typeof before === 'object' ? rebaseDoc(start, after, before) : undefined;
  };

  function note(before: Said | undefined, after: Said): void {
    const step = history.undoStack.at(-1);
    if (!step) return;
    if (undone && history.redoStack.length === 0) markOwn(step, undone);
    undone = undefined;
    if (step === fresh) open = { step, before, after };
    else if (step === open?.step) open = { step, before: startFor(before), after };
  }

  /** Everything the step put there is gone, and it took away nothing else. */
  const isHollow = ({ insertions, deletions }: StackItem): boolean => {
    const own = Y.mergeDeleteSets([insertions]);
    return Y.equalDeleteSets(own, Y.mergeDeleteSets([insertions, deletions])) && [...itemsOf(ydoc, own)].every((item) => item.deleted);
  };

  /** The copies that an undo and a redo made of what is in `set`. */
  const copiesOf = (set: DeleteSet): DeleteSet => {
    const copies = Y.createDeleteSet();
    for (let item of itemsOf(ydoc, set))
      while (item instanceof Y.Item && item.redone !== null) {
        const { client, clock } = item.redone;
        copies.clients.set(client, [...(copies.clients.get(client) ?? []), { clock, len: item.length }]);
        item = Y.getItem(ydoc.store, item.redone);
      }
    return copies;
  };

  function dropEmpty(): boolean {
    const step = history.undoStack.at(-1);
    if (!step || step !== open?.step) return false;
    const isBack = open.before !== undefined && sameDoc(open.before, open.after);
    if (!isBack && !isHollow(step)) return false;
    history.undoStack.pop();
    // The step below may have made what this one wrote again: it must still find it.
    const below = history.undoStack.at(-1);
    if (below) {
      below.insertions = Y.mergeDeleteSets([below.insertions, copiesOf(below.insertions), step.insertions]);
      below.deletions = Y.mergeDeleteSets([below.deletions, step.deletions]);
    }
    open = undefined;
    history.stopCapturing();
    return true;
  }

  /** Someone else wrote in the same field later, and an undo put that value back: Yjs takes the copy for one of this tab. */
  const isCovered = (item: Y.Item | Y.GC): boolean => {
    if (!(item instanceof Y.Item) || item.parentSub === null) return false;
    for (let later = item.right; later !== null; later = later.right) {
      if (later.id.client === ydoc.clientID) continue;
      let copy: Y.Item | Y.GC = later;
      while (copy instanceof Y.Item && copy.redone !== null) copy = Y.getItem(ydoc.store, copy.redone);
      if (!copy.deleted) return true;
    }
    return false;
  };

  function spare(stack: readonly StackItem[]): void {
    for (const step of stack)
      for (const item of itemsOf(ydoc, step.deletions)) {
        if (!isCovered(item)) continue;
        covered.add(step);
        step.deletions = withoutRange(step.deletions, item.id.client, item.id.clock, item.length);
      }
  }

  function keep(tr: Y.Transaction): void {
    if (history.undoStack.length + history.redoStack.length === 0) taken = [];
    else if (tr.deleteSet.clients.size > 0) taken.push(tr.deleteSet);
    if (taken.length > MERGE_AT) taken = [Y.mergeDeleteSets(taken)];
  }

  /** Someone else wrote in the same field later, or took away what holds it. */
  const isLost = (item: Y.Item): boolean => {
    let last = item;
    while (item.parentSub !== null && last.right !== null) last = last.right;
    if (last !== item && last.id.client !== ydoc.clientID) return true;
    for (let holder = item.parent instanceof Y.AbstractType ? item.parent._item : null; holder !== null; holder = holder.parent instanceof Y.AbstractType ? holder.parent._item : null) {
      const { id } = holder;
      if (taken.some((set) => Y.isDeleted(set, id))) return true;
    }
    return false;
  };

  const isTaken = ({ insertions, deletions }: StackItem): boolean =>
    taken.some((set) => common(set, insertions).clients.size > 0) || [...itemsOf(ydoc, deletions)].some((item) => item instanceof Y.Item && isLost(item));

  const takenByOthers = (steps: readonly StackItem[]): boolean => steps.some((step) => covered.has(step) || isTaken(step));

  return {
    begin: () => {
      fresh = undefined;
      undone = history.redoStack.length > 0 ? Y.mergeDeleteSets(history.redoStack.map(({ deletions }) => deletions)) : undefined;
    },
    note,
    dropEmpty,
    spare,
    carry: (from, to) => markOwn(to, common(from.insertions, from.deletions)),
    keep,
    takenByOthers,
  };
}
