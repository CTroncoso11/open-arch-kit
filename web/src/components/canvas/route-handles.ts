import { roundedPathData } from 'oak-format/engine/render/geometry.js';
import { closestOnSegment, labelBoxAt, manualPoints, pointAlong } from 'oak-format/engine/render/route-manual.js';
import { facing, type RouteStyle } from 'oak-format/engine/render/route.js';
import { edgeVia, sideOf, type Side } from '../../../../src/model/edit/route.ts';
import type { Json, Point } from 'oak-format/engine/model/model.js';
import { edgeAt } from 'oak-format/engine/model/ops.js';
import { edgeRef, runUi } from '../../commands/run';
import { currentDoc, currentResolved } from '../../store/doc';
import { type EdgeId, edgeIds, edgePlace, placeToEdit } from '../../store/edge-trail';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { boxOf, closestIn, svgUnit } from './dom';
import { traitsOf } from './kinds';
import { placeOf } from './drawn-edges';
import { edgeEndPoints, endBoxes, nearestSide } from './edge-handles';
import { edgePoints, segmentsOf } from './edge-geometry';
import { readContext, routedPoints } from './live-route';
import { clearLayer, layer } from './overlay';
import type { PartDrag } from './parts/types';
import { drawGrip, drawMark } from './route-marks';
import type { BeginDrag } from './shape-gestures';
import { rectOf, seen, sidePoints, type Turned } from './turn';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { distance } from './geometry';

const MIN_SEGMENT_PX = 32;
/** Screen size of a grip's hit target: a midpoint needs one of them of room on each side, two beside an edge end. */
const HIT_PX = 24;
const REDUNDANT_PX = 4;
const FLAT = 0.5;
const GRIPS = '.rvia, .rmid, .rseg';
const VIA_TITLE = canvasTexts().route.via;
const MID_TITLE = canvasTexts().route.middle;
const SEG_TITLE = canvasTexts().route.segment;

interface EdgeLine {
  id: EdgeId | undefined;
  style: RouteStyle;
  loop: boolean;
  /** Corners of the drawn line, from the `from` end to the `to` end. */
  points: Point[];
  via: Point[];
  exit: Side | undefined;
  enter: Side | undefined;
  /** Sides the drawn line uses now; a segment slide pins them, so only that segment moves. */
  drawnExit: Side | undefined;
  drawnEnter: Side | undefined;
  fromBox: Turned | undefined;
  toBox: Turned | undefined;
}

const isVertical = (a: Point, b: Point): boolean => Math.abs(b.x - a.x) < Math.abs(b.y - a.y);

const segmentDistance = (p: Point, a: Point, b: Point): number => closestOnSegment(a, b, p).dist;

const lengthOf = (points: readonly Point[]): number => segmentsOf(points).reduce((sum, s) => sum + distance(s.a, s.b), 0);

/** Length along the line up to the point of it nearest `p`. */
function arcOf(points: readonly Point[], p: Point): number {
  let best = Infinity;
  let arc = 0;
  let run = 0;
  for (const { a, b } of segmentsOf(points)) {
    const near = closestOnSegment(a, b, p);
    if (near.dist < best) {
      best = near.dist;
      arc = run + distance(a, b) * near.t;
    }
    run += distance(a, b);
  }
  return arc;
}

export function shareOnPath(points: Point[], p: Point): number {
  const total = lengthOf(points);
  return total > 0 ? arcOf(points, p) / total : 0;
}

const slid = (p: Point, vertical: boolean, delta: number): Point => (vertical ? { x: p.x + delta, y: p.y } : { x: p.x, y: p.y + delta });

/** Moves segment `seg` (points[seg] → points[seg + 1]) along its normal. */
export function slideSegment(points: Point[], seg: number, delta: number): Point[] {
  const a = points[seg];
  const b = points[seg + 1];
  if (!a || !b) return points.map((p) => ({ ...p }));
  const vertical = isVertical(a, b);
  return points.map((p, i) => (i === seg || i === seg + 1 ? slid(p, vertical, delta) : { ...p }));
}

/** The via points after sliding segment `seg`: the existing ones plus its two moved corners, in path order. */
export function viaAfterSlide(via: Point[], points: Point[], seg: number, delta: number): Point[] {
  const a = points[seg];
  const b = points[seg + 1];
  if (!a || !b) return [...via];
  const vertical = isVertical(a, b);
  const start = lengthOf(points.slice(0, seg + 1));
  const entries = [
    ...via.map((p) => ({ arc: arcOf(points, p), p: segmentDistance(p, a, b) <= FLAT ? slid(p, vertical, delta) : p })),
    { arc: start, p: slid(a, vertical, delta) },
    { arc: start + distance(a, b), p: slid(b, vertical, delta) },
  ].sort((x, y) => x.arc - y.arc);
  const out: Point[] = [];
  for (const { p } of entries) {
    const last = out[out.length - 1];
    if (!last || distance(last, p) > FLAT) out.push(p);
  }
  return out;
}

/** `via` with `at` inserted between the via points around it along the line. */
export function insertVia(via: Point[], points: Point[], at: Point): Point[] {
  const arc = arcOf(points, at);
  const i = via.findIndex((v) => arcOf(points, v) > arc);
  return i < 0 ? [...via, at] : [...via.slice(0, i), at, ...via.slice(i)];
}

/** `unit` is the drawing units per screen pixel (see `svgUnit`). */
export const isRedundant = (prev: Point, p: Point, next: Point, unit: number): boolean => segmentDistance(p, prev, next) <= REDUNDANT_PX * unit;

/** A click on an end or route handle keeps the edge selected. */
export const onEdgeHandle = (target: EventTarget | null): boolean => closestIn(target, `.rcn, ${GRIPS}`) !== null;

function corners(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && distance(last, p) < FLAT) continue;
    const prev = out[out.length - 2];
    if (last && prev && segmentDistance(last, prev, p) < FLAT) out.pop();
    out.push(p);
  }
  return out;
}

const sameEnds = (a: readonly Point[], b: readonly Point[]): boolean => {
  const [a0, a1, b0, b1] = [a[0], a[a.length - 1], b[0], b[b.length - 1]];
  return !!a0 && !!a1 && !!b0 && !!b1 && distance(a0, b0) <= 1 && distance(a1, b1) <= 1;
};

const styleOf = (route: Json | undefined): RouteStyle => (route === 'curved' || route === 'straight' ? route : 'ortho');
const boxFor = (svg: SVGSVGElement, id: Json | undefined): Turned | undefined => (typeof id === 'string' ? endBoxes(svg)[id] : undefined);

function lineOf(svg: SVGSVGElement, index: number): EdgeLine | undefined {
  const doc = currentResolved();
  const e = doc && edgeAt(doc, index);
  if (!doc || !e) return undefined;
  const drawn = corners(edgePoints(svg, index));
  const routed = routedPoints(svg).get(index);
  const raw = routed && sameEnds(routed, drawn) ? routed : drawn;
  const first = raw[0];
  const last = raw[raw.length - 1];
  if (!first || !last || raw.length < 2) return undefined;
  const from = edgeEndPoints(svg, index)?.from;
  const points = from && distance(last, from) < distance(first, from) ? [...raw].reverse() : raw;
  const fromBox = boxFor(svg, e.from);
  const toBox = boxFor(svg, e.to);
  const [start, end] = [points[0], points[points.length - 1]];
  return {
    id: edgeIds([index])[0],
    style: styleOf(e.route),
    loop: e.from === e.to,
    points,
    via: edgeVia(doc, index),
    exit: sideOf(e.exit),
    enter: sideOf(e.enter),
    drawnExit: fromBox && start ? nearestSide(fromBox, start) : undefined,
    drawnEnter: toBox && end ? nearestSide(toBox, end) : undefined,
    fromBox,
    toBox,
  };
}

/** A midpoint handle fits a span of `px` screen pixels without crowding its neighbours. */
export const midFits = (px: number, touchesEnd: boolean): boolean => px >= (touchesEnd ? 2 : 1) * HIT_PX;

const midGrip = (target: SVGGElement, at: Point, n: number): SVGElement => drawGrip(target, { cls: 'rmid', kind: 'mid', at, title: MID_TITLE, data: { 'data-n': n } });

/** Inner ortho segments long enough slide; every other ortho segment with room gets a point to drag out a bend. */
function orthoHandles(target: SVGGElement, points: readonly Point[], u: number): void {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (!a || !b) continue;
    const px = distance(a, b) / u;
    const inner = i >= 1 && i < points.length - 2;
    const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const vertical = isVertical(a, b);
    if (inner && (a.x === b.x || a.y === b.y) && px >= MIN_SEGMENT_PX) {
      drawGrip(target, { cls: 'rseg', kind: 'seg', at, title: SEG_TITLE, data: { 'data-n': i, 'data-axis': vertical ? 'x' : 'y' }, vertical });
    } else if (midFits(px, !inner)) midGrip(target, at, i);
  }
}

/** One point halfway along each span between the ends and the bends of a straight or curved edge. */
function spanHandles(target: SVGGElement, points: readonly Point[], via: readonly Point[], u: number): void {
  const total = lengthOf(points);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || total === 0) return;
  const arcs = [first, ...via, last].map((p) => arcOf(points, p));
  for (let i = 1; i < arcs.length; i++) {
    const a = arcs[i - 1] ?? 0;
    const b = arcs[i] ?? 0;
    if (midFits(Math.abs(b - a) / u, i === 1 || i === arcs.length - 1)) midGrip(target, pointAlong(points, (a + b) / 2 / total), i - 1);
  }
}

/** Bend, middle and segment handles of the selected edge. */
export function drawRouteHandles(svg: SVGSVGElement, target: SVGGElement, sel: Selection): void {
  if (sel.kind !== 'edge' || !traitsOf(svg).hasLines) return;
  const line = lineOf(svg, sel.index);
  if (!line || line.loop) return;
  const u = svgUnit(svg);
  if (line.style === 'ortho') orthoHandles(target, line.points, u);
  else spanHandles(target, line.points, line.via, u);
  line.via.forEach((at, i) => drawGrip(target, { cls: 'rvia', kind: 'via', at, title: VIA_TITLE, data: { 'data-n': i } }));
}

function sideToward(end: Point, next: Point): Side {
  const dx = next.x - end.x;
  const dy = next.y - end.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left';
  return dy >= 0 ? 'bottom' : 'top';
}

/** Side of `box` the router picks toward `p` (same rule as `facing` in route.ts, for a point). */
export const facingPoint = (box: Turned, p: Point): Side => facing(rectOf(seen(box)), { x: p.x, y: p.y, width: 0, height: 0 });

/** End of the previewed line: the side set in the spec, else the one facing the nearest via point, as the router does. */
function endFor(box: Turned | undefined, drawn: Point, next: Point, set: Side | undefined, toward: Point): { at: Point; side: Side } {
  if (!box) return { at: drawn, side: set ?? sideToward(drawn, next) };
  const side = set ?? facingPoint(box, toward);
  return { at: side === nearestSide(box, drawn) ? drawn : sidePoints(box)[side], side };
}

function throughVia(line: EdgeLine, via: Point[]): Point[] {
  const { points } = line;
  const [a, a1, b, b1] = [points[0], points[1], points[points.length - 1], points[points.length - 2]];
  const [first, last] = [via[0], via[via.length - 1]];
  if (!a || !a1 || !b || !b1 || !first || !last) return points;
  const s = endFor(line.fromBox, a, a1, line.exit, first);
  const t = endFor(line.toBox, b, b1, line.enter, last);
  return manualPoints(line.style, s.at, s.side, via, t.at, t.side);
}

interface EdgeRouteChange {
  via?: Point[];
  exit?: Side;
  enter?: Side;
  labelAt?: number;
}

/** Via points after a segment slide; the edge also keeps the sides it is drawn with, so only that segment moves. */
function slidArgs(line: EdgeLine, via: readonly Point[]): EdgeRouteChange {
  const args: EdgeRouteChange = { via: [...via] };
  if (via.length === 0) return args;
  if (!line.exit && line.drawnExit) args.exit = line.drawnExit;
  if (!line.enter && line.drawnEnter) args.enter = line.drawnEnter;
  return args;
}

const placeNow = ({ id }: EdgeLine): number | undefined => (id === undefined ? undefined : edgePlace(id));

const routeEdge = (index: number, change: EdgeRouteChange): boolean => runUi('edge_route', { id: edgeRef(index), ...change }).changed;

/** The line may have gone while it was dragged. */
function commitEdge(line: EdgeLine, change: EdgeRouteChange): boolean {
  const index = placeToEdit(line.id);
  return index !== undefined && routeEdge(index, change);
}

/** Redraws the selected edge with previewed points while a handle is dragged, and puts it back. */
class Preview {
  private readonly paths: { el: Element; d: string | null }[];
  private readonly sel: SVGGElement;

  constructor(
    private readonly svg: SVGSVGElement,
    line: EdgeLine,
  ) {
    const index = placeNow(line) ?? -1;
    this.paths = [...svg.querySelectorAll(`g.oak-edge[data-index="${index}"] path`)].map((el) => ({ el, d: el.getAttribute('d') }));
    this.sel = layer(svg, 'sel');
  }

  show(points: Point[], marker?: Point): void {
    this.sel.style.visibility = 'hidden';
    const wire = clearLayer(this.svg, 'wire');
    if (marker) drawMark(wire, 'via', marker);
    if (points.length < 2) return;
    const d = roundedPathData(points);
    for (const p of this.paths) p.el.setAttribute('d', d);
  }

  done(): void {
    this.sel.style.visibility = '';
    clearLayer(this.svg, 'wire');
  }

  restore(): void {
    this.done();
    for (const p of this.paths) {
      if (p.d === null) p.el.removeAttribute('d');
      else p.el.setAttribute('d', p.d);
    }
  }
}

/** The line with the sides it is drawn with pinned where none is set. */
const pinned = (line: EdgeLine): EdgeLine => ({ ...line, exit: line.exit ?? line.drawnExit, enter: line.enter ?? line.drawnEnter });

/** Whether `p` lies on the drawn line (within 4 screen px). */
export const onLine = (points: readonly Point[], p: Point, unit: number): boolean =>
  segmentsOf(points).some(({ a, b }) => segmentDistance(p, a, b) <= REDUNDANT_PX * unit);

/**
 * Drags bend `k` of `start`. An ortho bend pulled out of a segment (`added`) keeps the sides the edge is drawn with, as
 * a segment slide does, and is dropped when let go on the line it came from.
 */
function bendDrag(svg: SVGSVGElement, line: EdgeLine, start: Point[], k: number, added = false): PartDrag {
  const pin = added && line.style === 'ortho';
  const shown = pin ? pinned(line) : line;
  const preview = new Preview(svg, line);
  let via: Point[] | undefined;
  return {
    move(p) {
      via = start.map((q, i) => (i === k ? p : q));
      preview.show(throughVia(shown, via), p);
    },
    finish() {
      preview.done();
      const p = via?.[k];
      const prev = start[k - 1] ?? line.points[0];
      const next = start[k + 1] ?? line.points[line.points.length - 1];
      if (!via || !p || !prev || !next) return false;
      if (pin) return !onLine(line.points, p, svgUnit(svg)) && commitEdge(line, slidArgs(line, via ?? []));
      const out = isRedundant(prev, p, next, svgUnit(svg)) ? via.filter((_, i) => i !== k) : via;
      return commitEdge(line, { via: out });
    },
    restore: () => preview.restore(),
  };
}

function segmentDrag(svg: SVGSVGElement, line: EdgeLine, seg: number): PartDrag | undefined {
  const a = line.points[seg];
  const b = line.points[seg + 1];
  if (!a || !b) return undefined;
  const vertical = isVertical(a, b);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const preview = new Preview(svg, line);
  let delta = 0;
  return {
    move(p) {
      delta = vertical ? p.x - mid.x : p.y - mid.y;
      preview.show(slideSegment(line.points, seg, delta));
    },
    finish() {
      preview.done();
      const shift = Math.round(delta);
      return shift !== 0 && commitEdge(line, slidArgs(line, viaAfterSlide(line.via, line.points, seg, shift)));
    },
    restore: () => preview.restore(),
  };
}

function labelDrag(svg: SVGSVGElement, line: EdgeLine, label: Element): PartDrag {
  const clearOf = readContext(svg)?.edges.find(({ id }) => id === `e${placeNow(line)}`)?.clear && line.style;
  const box = boxOf(label);
  const transform = label.getAttribute('transform');
  let share: number | undefined;
  let grab: Point | undefined;
  const reset = (): void => {
    if (transform) label.setAttribute('transform', transform);
    else label.removeAttribute('transform');
  };
  return {
    move(p) {
      grab ??= { x: p.x - (box.x + box.w / 2), y: p.y - (box.y + box.h / 2) };
      share = shareOnPath(line.points, { x: p.x - grab.x, y: p.y - grab.y });
      const at = labelBoxAt(line.points, share, { width: box.w, height: box.h }, clearOf);
      const tr = `translate(${at.x - box.x} ${at.y - box.y})`;
      label.setAttribute('transform', transform ? `${transform} ${tr}` : tr);
    },
    finish() {
      const s = share;
      return s !== undefined && commitEdge(line, { labelAt: s });
    },
    restore: reset,
  };
}

const selectedEdge = (svg: SVGSVGElement): number | undefined => {
  const sel = useSelection.getState().selection;
  return sel.kind === 'edge' && traitsOf(svg).hasLines ? sel.index : undefined;
};

/** Pointerdown on a route handle or on the label of the selected edge. */
export function routePlan(svg: SVGSVGElement, target: EventTarget | null): BeginDrag | undefined {
  const index = selectedEdge(svg);
  if (index === undefined) return undefined;
  const grip = closestIn(target, GRIPS);
  const label = grip ? null : closestIn(target, 'g.oak-elabel');
  if (!grip && placeOf(label) !== index) return undefined;
  const line = lineOf(svg, index);
  if (!line) return undefined;
  if (label) return () => labelDrag(svg, line, label);
  if (!grip) return undefined;
  const n = Number(grip.getAttribute('data-n'));
  if (grip.classList.contains('rseg')) return (s) => segmentDrag(s, line, n);
  if (grip.classList.contains('rvia')) return (s) => bendDrag(s, line, line.via, n);
  const at = { x: Number(grip.getAttribute('cx')), y: Number(grip.getAttribute('cy')) };
  const via = insertVia(line.via, line.points, at);
  return (s) => bendDrag(s, line, via, via.indexOf(at), true);
}

/** Double-click on a bend handle removes that bend. */
export function routeDoubleClick(svg: SVGSVGElement, target: EventTarget | null): boolean {
  const selected = selectedEdge(svg);
  const grip = closestIn(target, '.rvia');
  const index = selected === undefined || !grip ? undefined : placeToEdit(edgeIds([selected])[0]);
  if (index === undefined || !grip) return false;
  const doc = currentDoc();
  if (!doc) return false;
  const n = Number(grip.getAttribute('data-n'));
  routeEdge(index, { via: edgeVia(doc, index).filter((_, i) => i !== n) });
  return true;
}
