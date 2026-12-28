import type { Json } from 'oak-sync';
import * as Y from 'yjs';
import type { MovedNode } from '../store/doc';
import { RESTORE_ORIGIN, sync } from './yjs';

export type DeleteSet = ReturnType<typeof Y.createDeleteSet>;

/** Keeps what `tr` deleted from being collected, so an undo step that joins these changes can bring it back. */
export function keepDeleted(tr: Y.Transaction): Y.Transaction {
  Y.iterateDeletedStructs(tr, tr.deleteSet, (item) => {
    if (item instanceof Y.Item) item.keep = true;
  });
  return tr;
}

/** A position this tab set for a node the user moved, with what it last held. */
interface Move {
  positions: Y.Map<unknown>;
  id: string;
  value: Y.Map<unknown>;
  json: Json;
}

/** The moves put back after a merge, and the transaction that did it. */
export interface KeptMoves {
  /** The positions of this tab that lost, as they were inserted (their steps still name them). */
  lost: Y.Map<unknown>[];
  /** What putting them back replaced: the other person's concurrent position. */
  deleted: DeleteSet;
}

export interface MoveGuard {
  /** After this tab's push: remembers the positions it set for the nodes the user moved. */
  note: (moved: readonly MovedNode[]) => void;
  /**
   * After others' changes arrive: a move that lost to a position someone set at the same time without seeing it (the
   * pin of an unmoved node, or their own move) is set again, as a change undo never tracks. Undefined when none lost.
   */
  restore: () => KeptMoves | undefined;
}

/** Per document, so the moves outlive a rebind of the same Y.Doc. */
const movesOf = new WeakMap<Y.Doc, Move[]>();

const diagramOf = (root: Y.Map<unknown>, page: string | undefined): Y.Map<unknown> | undefined => {
  if (page === undefined) return root;
  const pages = root.get('pages');
  if (!(pages instanceof Y.Array)) return undefined;
  const found: unknown = pages.toArray().find((p) => p instanceof Y.Map && p.get('id') === page);
  const diagram: unknown = found instanceof Y.Map ? found.get('diagram') : undefined;
  return diagram instanceof Y.Map ? diagram : undefined;
};

/** Both were set at a key that then held the same thing: neither writer saw the other's. */
function concurrent(a: Y.Item | null, b: Y.Item | null): boolean {
  if (!a || !b) return false;
  if (a.origin === null || b.origin === null) return a.origin === b.origin;
  return Y.compareIDs(a.origin, b.origin);
}

/**
 * Yjs keeps one writer per key of a map: when two people set the first positions at once (each pins every unmoved node
 * and moves one), the client that wins takes every key, also the node the other one moved. This keeps those moves.
 */
export function guardMoves(ydoc: Y.Doc, root: Y.Map<unknown>): MoveGuard {
  const moves = movesOf.get(ydoc) ?? [];
  movesOf.set(ydoc, moves);

  function note(moved: readonly MovedNode[]): void {
    for (const { page, id } of moved) {
      const positions = diagramOf(root, page)?.get('positions');
      const value: unknown = positions instanceof Y.Map ? positions.get(id) : undefined;
      if (!(positions instanceof Y.Map) || !(value instanceof Y.Map) || value._item?.id.client !== ydoc.clientID) continue;
      const at = moves.findIndex((m) => m.positions === positions && m.id === id);
      const move = { positions, id, value, json: value.toJSON() as Json };
      if (at >= 0) moves[at] = move;
      else moves.push(move);
    }
  }

  function restore(): KeptMoves | undefined {
    const lost: Move[] = [];
    for (let i = moves.length - 1; i >= 0; i--) {
      const move = moves[i];
      if (!move) continue;
      const cur: unknown = move.positions.get(move.id);
      if (cur === move.value) {
        move.json = move.value.toJSON() as Json;
        continue;
      }
      moves.splice(i, 1);
      const won = cur instanceof Y.Map && concurrent(move.value._item, cur._item);
      if (won && JSON.stringify(cur.toJSON()) !== JSON.stringify(move.json)) lost.push(move);
    }
    if (lost.length === 0) return undefined;
    const done = ydoc.transact((tr) => {
      for (const move of lost) move.positions.set(move.id, sync.toYjs(move.json));
      return keepDeleted(tr);
    }, RESTORE_ORIGIN);
    return { lost: lost.map((m) => m.value), deleted: done.deleteSet };
  }

  return { note, restore };
}
