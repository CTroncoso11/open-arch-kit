import type { Box, Point } from 'oak-format/engine/model/model.js';
import { isInside, splitPath } from 'oak-format/engine/model/path.js';
import { childList, isControlPath, moveControl } from '../../../spec/parts/wireframe';
import { groups, idOf } from '../dom';
import { clearLayer, drawInsert, drawTarget } from '../overlay';
import { editParts } from '../part-actions';
import { seenBox } from '../turn';
import { Lift, partAt, slotAmong } from './drag';
import type { PartGesture } from './types';
import { CLS } from '../svg-names';

const MARK = 6;

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** Where a dragged control would land: the container, the index among its children and the insertion marker. */
interface WireDrop {
  target: string;
  index: number;
  line: Line;
}

interface Piece {
  path: string;
  box: Box;
}

function marker(axis: string, kids: readonly Piece[], index: number, frame: Box): Line {
  const at = kids[index]?.box;
  const last = kids[kids.length - 1]?.box;
  if (axis === 'x') {
    const ref = at ?? last ?? frame;
    const x = at ? at.x - MARK : last ? last.x + last.w + MARK : frame.x + frame.w / 2;
    return { x1: x, y1: ref.y, x2: x, y2: ref.y + ref.h };
  }
  const ref = at ?? last;
  const y = at ? at.y - MARK : last ? last.y + last.h + MARK : frame.y + frame.h / 2;
  return ref ? { x1: ref.x, y1: y, x2: ref.x + ref.w, y2: y } : { x1: frame.x + MARK, y1: y, x2: frame.x + frame.w - MARK, y2: y };
}

/** Innermost screen or container under `p` (never `dragged` or its descendants) and the slot among its children. */
export function wireDropAt(svg: SVGSVGElement, dragged: string, p: Point): WireDrop | undefined {
  const all = groups(svg, CLS.node);
  const containers = new Set(all.filter((g) => g.hasAttribute('data-axis')).map(idOf));
  const hit = partAt(svg, p, (path) => containers.has(path) && path !== dragged && !isInside(path, dragged));
  if (!hit) return undefined;
  const target = idOf(hit);
  const axis = hit.getAttribute('data-axis') ?? 'y';
  const list = childList(target);
  const kids: Piece[] = all
    .map((g) => ({ path: idOf(g), box: seenBox(g) }))
    .filter((k) => splitPath(k.path)?.list === list)
    .sort((a, b) => (splitPath(a.path)?.index ?? 0) - (splitPath(b.path)?.index ?? 0));
  const v = axis === 'x' ? p.x : p.y;
  const index = slotAmong(
    kids.map((k) => (axis === 'x' ? k.box.x + k.box.w / 2 : k.box.y + k.box.h / 2)),
    v,
  );
  return { target, index, line: marker(axis, kids, index, seenBox(hit)) };
}

/** Drag a control to reorder it or move it into another container or screen (screens themselves stay put). */
export const wireframeGesture: PartGesture = {
  grip: (group) => (isControlPath(idOf(group)) ? '' : undefined),
  start(svg, press) {
    const lift = new Lift(svg, [press.group]);
    let drop: WireDrop | undefined;
    const clear = (): void => {
      clearLayer(svg, 'drop');
      drawInsert(svg, undefined);
    };
    return {
      move(p) {
        lift.shift(p.x - press.p0.x, p.y - press.p0.y);
        drop = wireDropAt(svg, press.path, p);
        drawTarget(svg, drop?.target);
        drawInsert(svg, drop?.line);
      },
      finish() {
        clear();
        lift.drop();
        const d = drop;
        return d !== undefined && editParts((doc) => moveControl(doc, press.path, d.target, d.index));
      },
      restore() {
        clear();
        lift.restore();
      },
    };
  },
};
