import type { EdgeEnd } from '../../../../src/model/edit/edges.ts';
import { END_LABEL, SIDE_LABEL, SIDES, type Side } from '../../../../src/model/edit/route.ts';
import type { Point } from 'oak-format/engine/model/model.js';
import { edgeAt, edgeEnds } from 'oak-format/engine/model/ops.js';
import { currentDoc } from '../../store/doc';
import { closestIn, groups, idOf, outline, shape, svgUnit } from './dom';
import { traitsOf } from './kinds';
import { bodyOf } from './drawn-turn';
import { edgePoints } from './edge-geometry';
import { reconnectEnd } from './node-actions';
import { clearLayer, clearTransient, drawWire, layer } from './overlay';
import type { PartDrag } from './parts/types';
import { boxAtEnd, portNear, type Port } from './ports';
import { drawGrip } from './route-marks';
import type { BeginDrag } from './shape-gestures';
import { inTurned, seen, sidePoints, toLocal, turnedLayer, type Turned } from './turn';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { type EdgeId, edgeIds, edgePlace } from '../../store/edge-trail';
import type { Selection } from '../../store/selected';
import { distance } from './geometry';
import { middle } from 'oak-format/engine/model/edit/placement.js';
import { CLS } from './svg-names';

/** What a connection may end on, by id, with its turn. */
export function endBoxes(svg: SVGSVGElement): Record<string, Turned> {
  const els = [...groups(svg, CLS.zone), ...groups(svg, CLS.lane), ...groups(svg, CLS.node)];
  return Object.fromEntries(els.map((g) => [idOf(g), bodyOf(g)]));
}

/** The one of `endBoxes` with an id, without reading the others. */
export function endBox(svg: SVGSVGElement, id: string): Turned | undefined {
  for (const cls of [CLS.node, CLS.lane, CLS.zone] as const) {
    const g = groups(svg, cls).findLast((el) => idOf(el) === id);
    if (g) return bodyOf(g);
  }
  return undefined;
}

/** Both drawn ends of edge `index`, told apart by which one lies nearer the `from` node. */
export function edgeEndPoints(svg: SVGSVGElement, index: number): Record<EdgeEnd, Point> | undefined {
  const pts = edgePoints(svg, index);
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (!a || !b) return undefined;
  const doc = currentDoc();
  const from = doc && edgeAt(doc, index)?.from;
  const box = typeof from === 'string' ? endBox(svg, boxAtEnd(svg, from)) : undefined;
  if (!box) return { from: a, to: b };
  return distance(a, middle(box)) <= distance(b, middle(box)) ? { from: a, to: b } : { from: b, to: a };
}

const END_TITLE = canvasTexts().edge.reconnect;

export function drawEdgeHandles(svg: SVGSVGElement, target: SVGGElement, sel: Selection): void {
  if (sel.kind !== 'edge' || !traitsOf(svg).hasLines) return;
  const ends = edgeEndPoints(svg, sel.index);
  if (!ends) return;
  for (const end of ['from', 'to'] as const) {
    drawGrip(target, { cls: 'rcn', kind: 'end', at: ends[end], title: END_TITLE, data: { 'data-index': sel.index, 'data-end': end } });
  }
}

/** Innermost node (or composite state) that may be an edge end under `p`. */
export function endAt(svg: SVGSVGElement, p: Point, boxes = endBoxes(svg)): string | undefined {
  const doc = currentDoc();
  if (!doc) return undefined;
  let best: string | undefined;
  let area = Infinity;
  for (const id of edgeEnds(doc)) {
    const b = boxes[id];
    if (b && inTurned(p, b) && b.w * b.h < area) {
      best = id;
      area = b.w * b.h;
    }
  }
  return best;
}

/** The side of the page `p` is nearest to; a turned box has the points where connections reach it as its sides. */
export function nearestSide(box: Turned, p: Point): Side {
  const at = sidePoints(box);
  const gaps: [Side, number][] = box.turn ? SIDES.map((side) => [side, distance(at[side], p)]) : [
    ['top', Math.abs(p.y - box.y)],
    ['right', Math.abs(box.x + box.w - p.x)],
    ['bottom', Math.abs(box.y + box.h - p.y)],
    ['left', Math.abs(p.x - box.x)],
  ];
  return gaps.reduce((best, g) => (g[1] < best[1] ? g : best))[0];
}

/** Side picked by a drop: none (automatic) in the middle third of the box, else the nearest side. */
function dropSide(box: Turned, p: Point): Side | undefined {
  const q = toLocal(p, box);
  const central = Math.abs(q.x - box.x - box.w / 2) < box.w / 6 && Math.abs(q.y - box.y - box.h / 2) < box.h / 6;
  return central ? undefined : nearestSide(box, p);
}

function sideLine(box: Turned, side: Side, inset: number): { x1: number; y1: number; x2: number; y2: number } {
  const [l, r, t, b] = [box.x, box.x + box.w, box.y, box.y + box.h];
  const dx = Math.min(inset, box.w / 4);
  const dy = Math.min(inset, box.h / 4);
  switch (side) {
    case 'top':
      return { x1: l + dx, y1: t, x2: r - dx, y2: t };
    case 'bottom':
      return { x1: l + dx, y1: b, x2: r - dx, y2: b };
    case 'left':
      return { x1: l, y1: t + dy, x2: l, y2: b - dy };
    case 'right':
      return { x1: r, y1: t + dy, x2: r, y2: b - dy };
  }
}

/** The side of a turned box, before its turn, that a connection reaches from `side` of the page. */
const ownSide = ({ turn, ...box }: Turned, side: Side): Side => (turn ? nearestSide(box, toLocal(sidePoints({ ...box, turn })[side], { ...box, turn })) : side);

/** Where a dragged end would land: the side `dropSide` picks marked on the box, or the whole box when the router picks it. */
function drawEndTarget(svg: SVGSVGElement, end: EdgeEnd, box: Turned | undefined, side: Side | undefined): void {
  const l = clearLayer(svg, 'drop');
  if (!box) return;
  const u = svgUnit(svg);
  const on = turnedLayer(l, box);
  outline(on, box, 4 * u, side ? 'tgt-box' : 'tgt-auto');
  if (side) shape(on, 'line', { ...sideLine(box, ownSide(box, side), 8 * u), class: 'tgt-side' });
  const room = seen(box);
  const tag = shape(l, 'text', { x: room.x - 4 * u, y: room.y - 10 * u, class: 'tgt-tag', 'data-side': side ?? 'auto' });
  tag.textContent = `${END_LABEL[end]}: ${side ? SIDE_LABEL[side] : canvasTexts().edge.automaticSide}`;
}

/** How near a port a dragged end sticks to it, in screen px. */
const DROP_PORT_PX = 16;

function reconnectDrag(svg: SVGSVGElement, edge: EdgeId, end: EdgeEnd, fixed: Point): PartDrag {
  const sel = layer(svg, 'sel');
  // The drawing waits until the drag ends, so what is in it is read once.
  const boxes = endBoxes(svg);
  let target: string | undefined;
  let drop: Point | undefined;
  let port: Port | undefined;
  const done = (): void => {
    sel.style.visibility = '';
    clearTransient(svg);
  };
  return {
    move(p) {
      sel.style.visibility = 'hidden';
      drawWire(svg, fixed, p);
      drop = p;
      target = endAt(svg, p, boxes);
      const box = target === undefined ? undefined : boxes[target];
      port = target === undefined ? undefined : portNear(svg, target, p, DROP_PORT_PX * svgUnit(svg));
      drawEndTarget(svg, end, box, port || !box ? undefined : dropSide(box, p));
      if (port) shape(layer(svg, 'drop'), 'circle', { cx: port.at.x, cy: port.at.y, class: 'aim-dot aim-on' });
    },
    finish() {
      done();
      const box = target === undefined ? undefined : boxes[target];
      const index = edgePlace(edge);
      if (port && index !== undefined) return reconnectEnd(index, end, port.id);
      return target !== undefined && index !== undefined && reconnectEnd(index, end, target, box && drop ? dropSide(box, drop) : undefined);
    },
    restore: done,
  };
}

/** Pointerdown on an end handle of the selected edge: drag it onto another node. */
export function reconnectPlan(svg: SVGSVGElement, target: EventTarget | null): BeginDrag | undefined {
  const handle = closestIn(target, '.rcn');
  const end = handle?.getAttribute('data-end');
  if (!handle || (end !== 'from' && end !== 'to')) return undefined;
  const index = Number(handle.getAttribute('data-index'));
  const fixed = edgeEndPoints(svg, index)?.[end === 'from' ? 'to' : 'from'];
  const [edge] = edgeIds([index]);
  return fixed && edge !== undefined ? (s) => reconnectDrag(s, edge, end, fixed) : undefined;
}
