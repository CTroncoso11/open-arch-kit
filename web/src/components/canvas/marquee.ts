import type { Box, Point, SelectionParts } from 'oak-format/engine/model/model.js';
import { segmentHitsBox, type Segment } from 'oak-format/engine/model/edit/placement.js';
import { rotatedCorners } from 'oak-format/engine/geometry-rotation.js';
import { withGroups } from 'oak-format/engine/model/shapes.js';
import { boxAround } from 'oak-format/engine/render/geometry.js';
import { currentDoc } from '../../store/doc';
import { type SelectedParts, type Selection, selectionOfParts, selectionParts } from '../../store/selected';
import { type EdgeId, edgeIds, edgePlaces } from '../../store/edge-trail';
import { holdSelection, useSelection } from '../../store/selection';
import { groups, hasBBox, idOf, outline } from './dom';
import { traitsOf } from './kinds';
import { drawnEdges, edgeLine, edgePoints, segmentsOf } from './edge-geometry';
import { clearLayer } from './overlay';
import type { PartDrag } from './parts/types';
import { shapeGroups } from './shape-dom';
import { inTurned, rectOf, seen, toLocal, turnedOf, type Turned } from './turn';
import { CLS } from './svg-names';

const between = (a: Point, b: Point): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

const cornersOf = (b: Turned): Point[] => rotatedCorners(rectOf(b), b.turn ?? 0);
const holds = (a: Turned, b: Turned): boolean => cornersOf(b).every((p) => inTurned(p, a));
const around = (points: readonly Point[]): Box => {
  const { x, y, width, height } = boxAround(points);
  return { x, y, w: width, h: height };
};
const crosses = (a: Box, b: Box): boolean => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

/** Partly inside; not what the box is being drawn in (a lane's or a screen's own content). Neither along the axes of the page nor along those of the turned one are they apart. */
const meets = (a: Box, b: Turned): boolean => crosses(a, seen(b)) && crosses(around(cornersOf(a).map((p) => toLocal(p, b))), b) && !holds(b, a);

const union = <T>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];

type Part = keyof SelectionParts;

interface Candidate {
  part: Part;
  id: string;
  box: Turned;
}

function candidates(svg: SVGSVGElement): Candidate[] {
  const of = (part: Part, els: readonly SVGGElement[]): Candidate[] => els.map((el) => ({ part, id: idOf(el), box: turnedOf(el) })).filter((c) => c.id !== '');
  return [...of('nodes', groups(svg, CLS.node)), ...of('zones', groups(svg, CLS.zone)), ...of('shapes', shapeGroups(svg))];
}

interface Line {
  id: EdgeId;
  box: Box;
  segments: readonly Segment[];
}

/** The box of a line, exact where the browser can measure it: the points of a curve go beyond what is drawn. */
function lineBox(svg: SVGSVGElement, index: number, points: readonly Point[]): Box {
  const line = edgeLine(svg, index);
  if (!line || !hasBBox(line)) return around(points);
  const { x, y, width, height } = line.getBBox();
  return { x, y, w: width, h: height };
}

/** The connections, as they are drawn: a label on one of them does not count. */
function linesIn(svg: SVGSVGElement): Line[] {
  return drawnEdges(svg).flatMap((index) => {
    const [id] = edgeIds([index]);
    const points = edgePoints(svg, index);
    return id !== undefined && points.length > 1 ? [{ id, box: lineBox(svg, index, points), segments: segmentsOf(points) }] : [];
  });
}

/** A piece named by its path holds others: the outermost ones are enough. */
const outermost = (paths: readonly string[]): string[] => paths.filter((p) => !paths.some((q) => p.startsWith(`${q}.`)));

const sameParts = (a: SelectedParts, b: SelectedParts): boolean => (['nodes', 'shapes', 'zones', 'edges'] as const).every((k) => a[k].length === b[k].length && a[k].every((id, i) => id === b[k][i]));

/**
 * Drag on empty canvas: a box that selects what it holds whole while it is drawn; with Alt also what it
 * only touches, and with `add` (Shift) on top of the selection. Esc puts the selection back.
 */
export function marqueeDrag(svg: SVGSVGElement, p0: Point, add: boolean): PartDrag {
  const { selection } = useSelection.getState();
  const before = holdSelection(selection);
  const base = selectionParts(add ? selection : { kind: 'none' });
  const baseEdges = edgeIds(base.edges);
  const all = candidates(svg);
  const lines = linesIn(svg);
  const isNested = traitsOf(svg).key === 'data-path';
  let rect: Box | undefined;

  const picked = (box: Box, touching: boolean): Selection => {
    const hit = all.filter((c) => holds(box, c.box) || (touching && c.part !== 'zones' && meets(box, c.box)));
    const ids = (part: Part): string[] => hit.flatMap((c) => (c.part === part ? [c.id] : []));
    const doc = currentDoc();
    const shapes = ids('shapes');
    return selectionOfParts({
      nodes: union(base.nodes, isNested ? outermost(ids('nodes')) : ids('nodes')),
      shapes: union(base.shapes, doc && shapes.length > 0 ? withGroups(doc, shapes) : shapes),
      zones: union(base.zones, ids('zones')),
      edges: edgePlaces(
        union(
          baseEdges,
          lines.filter((line) => holds(box, line.box) || (touching && line.segments.some((s) => segmentHitsBox(s, box)))).map(({ id }) => id),
        ),
      ),
    });
  };

  return {
    move(p, touching) {
      rect = between(p0, p);
      outline(clearLayer(svg, 'drop'), rect, 0, 'ghost');
      const next = picked(rect, touching);
      const now = useSelection.getState().selection;
      if (now.kind === 'lane' || !sameParts(selectionParts(next), selectionParts(now))) useSelection.getState().select(next);
    },
    finish() {
      clearLayer(svg, 'drop');
      return rect !== undefined;
    },
    restore() {
      clearLayer(svg, 'drop');
      useSelection.getState().select(before());
    },
  };
}
