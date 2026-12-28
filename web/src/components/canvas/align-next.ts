import { landOn, type Side } from 'oak-format/engine/model/edit/placement.js';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { findNode, nudge } from 'oak-format/engine/model/ops.js';
import { currentDoc, useDoc } from '../../store/doc';

interface Track {
  /** How far the node, as it was really drawn, is from its spot. */
  off: (made: Box) => Point;
  /** Still waiting for its first name: the rename changes its size, so it lands once more after it. */
  naming: boolean;
}

/**
 * Nodes made by a "+": their first name changes their size, and positions pin the top-left corner. Before a render that
 * shows one off its spot is drawn, the node is moved onto the spot, so it appears once, already in place. The move joins
 * the current undo step.
 */
const tracked = new Map<string, Track>();

/** Made by a "+": centred across its side, the edge facing its source where the ghost (`spot`) had it. */
export function trackAlign(id: string, spot: Box, side: Side, naming: boolean): void {
  tracked.set(id, { off: (made) => landOn(spot, made, side), naming });
}


export const aligning = (): boolean => tracked.size > 0;

/** The first rename (or its cancel) of a tracked node; `next` is its id after the rename. */
export function namedAlign(id: string, next: string | undefined): void {
  const t = tracked.get(id);
  if (!t) return;
  tracked.delete(id);
  if (next !== undefined) tracked.set(next, { ...t, naming: false });
}

/**
 * Checks the node boxes of a render about to be drawn; true when it shows a tracked node off its spot, so it must not be
 * drawn. `current`: the render shows the doc as it is now, so the node is moved (a newer render follows); otherwise the
 * newer render is already on its way.
 */
export function realignTracked(boxes: Record<string, Box>, current: boolean): boolean {
  const doc = currentDoc();
  let wait = false;
  for (const [id, t] of [...tracked]) {
    if (!doc || !findNode(doc, id)) {
      tracked.delete(id);
      continue;
    }
    const made = boxes[id];
    if (!made) continue;
    const move = t.off(made);
    const off = Math.abs(move.x) >= 1 || Math.abs(move.y) >= 1;
    if (off && !current) {
      wait = true;
      continue;
    }
    if (!t.naming) tracked.delete(id);
    if (off && useDoc.getState().edit((d) => nudge(d, [id], move, {}), 'skip')) wait = true;
  }
  return wait;
}

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file || s.page !== prev.page) tracked.clear();
});
