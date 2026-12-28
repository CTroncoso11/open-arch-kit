import type { Box } from 'oak-format/engine/model/model.js';
import { splitPath } from 'oak-format/engine/model/path.js';
import { isParticipantPath, reorderParticipant } from '../../../spec/parts/sequence';
import { boxOf, groups, idOf } from '../dom';
import { drawInsert } from '../overlay';
import { editParts } from '../part-actions';
import { Lift, slotAmong } from './drag';
import type { PartGesture } from './types';

const GAP = 8;

function insertX(boxes: readonly Box[], slot: number): number {
  const prev = boxes[slot - 1];
  const next = boxes[slot];
  if (prev && next) return (prev.x + prev.w + next.x) / 2;
  if (next) return next.x - GAP;
  return prev ? prev.x + prev.w + GAP : 0;
}

function bottomOf(svg: SVGSVGElement, boxes: readonly Box[]): number {
  const [, y, , h] = (svg.getAttribute('viewBox') ?? '').trim().split(/\s+/).map(Number);
  const heads = Math.max(...boxes.map((b) => b.y + b.h));
  return y !== undefined && h !== undefined && Number.isFinite(y + h) ? Math.max(heads, y + h) : heads;
}

/** Participant head boxes, in list order. */
function headBoxes(svg: SVGSVGElement): Box[] {
  return groups(svg, 'oak-node')
    .filter((g) => isParticipantPath(idOf(g)))
    .sort((a, b) => (splitPath(idOf(a))?.index ?? 0) - (splitPath(idOf(b))?.index ?? 0))
    .map(boxOf);
}

const centresOf = (boxes: readonly Box[]): number[] => boxes.map((b) => b.x + b.w / 2);

/** Drag a participant head sideways to move its column (with its lifeline) to another slot. */
export const sequenceGesture: PartGesture = {
  grip: (group) => (isParticipantPath(idOf(group)) ? '' : undefined),
  start(svg, press) {
    const from = splitPath(press.path)?.index;
    if (from === undefined) return undefined;
    const boxes = headBoxes(svg);
    const centres = centresOf(boxes);
    const top = Math.min(...boxes.map((b) => b.y));
    const bottom = bottomOf(svg, boxes);
    const life = svg.querySelector<SVGGElement>(`g.sq-life[data-life="${press.path}"]`);
    const lift = new Lift(svg, life ? [press.group, life] : [press.group]);
    let slot: number | undefined;
    return {
      move(p) {
        lift.shift(p.x - press.p0.x, 0);
        const at = slotAmong(centres, p.x);
        slot = at === from || at === from + 1 ? undefined : at;
        const x = slot === undefined ? undefined : insertX(boxes, slot);
        drawInsert(svg, x === undefined ? undefined : { x1: x, y1: top, x2: x, y2: bottom });
      },
      finish() {
        drawInsert(svg, undefined);
        lift.drop();
        const to = slot;
        return to !== undefined && editParts((doc) => reorderParticipant(doc, press.path, to));
      },
      restore() {
        drawInsert(svg, undefined);
        lift.restore();
      },
    };
  },
  placeDrop(svg, p, made) {
    const path = made.paths[0];
    const added = path !== undefined && isParticipantPath(path) ? splitPath(path)?.index : undefined;
    if (path === undefined || added === undefined) return undefined;
    const slot = slotAmong(centresOf(headBoxes(svg)), p.x);
    return reorderParticipant(made.doc, path, slot < added ? slot : slot + 1);
  },
};
