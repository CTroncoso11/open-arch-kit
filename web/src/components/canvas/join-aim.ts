import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import { ROW_CLASS } from 'oak-format/engine/render/boxes.js';
import { BOXY_SHAPES } from 'oak-format/engine/model/kinds.js';
import type { Side } from '../../../../src/model/edit/route.ts';
import type { Point } from 'oak-format/engine/model/model.js';
import { findEdge } from 'oak-format/engine/model/ops.js';
import { tieBetween } from 'oak-format/engine/model/ties.js';
import { routeDrawing } from 'oak-format/engine/render/corner-loops.js';
import { routeFromContext, type RouteContext } from 'oak-format/engine/render/route.js';
import type { Turns } from 'oak-format/engine/render/turn.js';
import { useCanvas } from '../../store/canvas';
import { currentDoc, currentResolved } from '../../store/doc';
import { shape, svgUnit } from './dom';
import { traitsOf } from './kinds';
import { bodyOf, turnFor } from './drawn-turn';
import { nearestSide } from './edge-handles';
import { readContext } from './live-route';
import { linePath, newLineLook } from './new-line';
import { clearLayer, drawTarget, drawWire } from './overlay';
import { isArrow, joinGroup, shapeEl, shapeGroups } from './shape-dom';
import { gapTo, inTurned, rectOf, seen, sidePoints, turnedLayer, turnedOf, type Turned } from './turn';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { SIDES } from '../../../../src/model/edit/route.ts';
import { middle } from 'oak-format/engine/model/edit/placement.js';

/** Where a connection being drawn would end. */
export interface Aim {
  id: string;
  box: Turned;
  /** The side picked by pointing at one of its dots; none: the router picks it. */
  side: Side | undefined;
  /** The two are joined already. */
  taken: boolean;
}

/** How far outside an element a connection still catches it, and how near a dot picks its side, in screen px. */
const CATCH_PX = 18;
const DOT_PX = 16;
/** Past this many elements the dots of all of them are noise: only the one aimed at shows them. */
const MAX_SHOWN = 60;
/** Past this many connections only those of the two ends are laid again to find the new one's place. */
const MAX_EDGES = 150;

interface Joinable {
  id: string;
  /** The box that has it, when it is a row. */
  owner?: string;
  box: Turned;
  free: boolean;
}

function joinables(svg: SVGSVGElement): Joinable[] {
  const of = (g: Element, free: boolean): Joinable => {
    const id = g.getAttribute('data-id') ?? '';
    return { id, ...(g.classList.contains(ROW_CLASS) ? { owner: boxOfRow(id) } : {}), box: bodyOf(g), free };
  };
  const nodes = [...svg.querySelectorAll('g.oak-node[data-id]')].map((g) => of(g, false));
  return [...nodes, ...shapeGroups(svg).filter((g) => !isArrow(g)).map((g) => of(g, true))];
}

const area = (b: Turned): number => b.w * b.h;

/** The element under a point of the drawing, whatever is painted over it: the smallest one there. */
export function elementUnder(svg: SVGSVGElement, p: Point): string | undefined {
  return joinables(svg)
    .filter((j) => inTurned(p, j.box))
    .sort((a, b) => area(a.box) - area(b.box))[0]?.id;
}

/** What a connection from `from` can go to: not itself nor one of its rows. */
const goalsFrom = (svg: SVGSVGElement, from: string, freeFrom: boolean): Joinable[] =>
  joinables(svg).filter((j) => j.id !== from && j.owner !== from && (freeFrom || j.free || traitsOf(svg).hasLines));

function isTaken(from: string, to: string, free: boolean): boolean {
  const doc = currentDoc();
  if (!doc) return false;
  return free ? tieBetween(doc, from, to) !== undefined : findEdge(doc, from, to) >= 0;
}

/** What a connection from `from` would end on with the pointer at `p`: the element there, or the nearest one within reach. */
export function aimAt(svg: SVGSVGElement, from: string, p: Point): Aim | undefined {
  const u = svgUnit(svg);
  const freeFrom = shapeEl(svg, from) !== undefined;
  const all = goalsFrom(svg, from, freeFrom);
  const hit =
    all.filter((j) => inTurned(p, j.box)).sort((a, b) => area(a.box) - area(b.box))[0] ??
    all.filter((j) => gapTo(j.box, p) <= CATCH_PX * u).sort((a, b) => gapTo(a.box, p) - gapTo(b.box, p))[0];
  if (!hit) return undefined;
  const points = sidePoints(hit.box);
  const reach = Math.min(DOT_PX * u, Math.max(hit.box.w, hit.box.h) / 3);
  const near = SIDES.map((side) => ({ side, gap: Math.hypot(points[side].x - p.x, points[side].y - p.y) })).sort((a, b) => a.gap - b.gap)[0];
  const side = !inTurned(p, hit.box) ? nearestSide(hit.box, p) : near && near.gap <= reach ? near.side : undefined;
  return { id: hit.id, box: hit.box, side, taken: isTaken(from, hit.id, freeFrom || hit.free) };
}

const EMPTY: RouteContext = { edges: [], leaves: {}, obstacles: [], centered: [] };

let last: { svg: SVGSVGElement; key: string; points: Point[] | undefined } | undefined;

/** The line the new connection will have, laid with the router and the inputs of the server: what is shown is what comes out. */
export function joinRoute(svg: SVGSVGElement, from: string, to: string, side: Side | undefined): Point[] | undefined {
  const key = `${from} ${to} ${side ?? ''}`;
  if (last?.svg === svg && last.key === key) return last.points;
  const ends = [from, to].map((id) => ({ id, free: shapeEl(svg, id), g: joinGroup(svg, id) }));
  const free = ends.some((e) => e.free);
  const read = readContext(svg, free ? 'oak-arrows' : 'oak-route') ?? EMPTY;
  const nodes = Object.fromEntries(Object.entries(useCanvas.getState().nodeBoxes).map(([id, b]) => [id, rectOf(b)]));
  const leaves = { ...nodes, ...read.leaves };
  const turns: Turns = { ...readContext(svg)?.turns, ...read.turns };
  const doc = currentResolved();
  for (const { id, g } of ends) {
    if (!g) continue;
    const box = turnedOf(g);
    leaves[id] = rectOf(box);
    const turn = box.turn && doc ? turnFor(doc, id, box, box.turn) : undefined;
    if (turn) turns[id] = turn;
  }
  const odd = ends.filter((e) => e.free && !BOXY_SHAPES.has(e.free.getAttribute('data-kind') ?? '')).map((e) => e.id);
  const near = read.edges.length <= MAX_EDGES ? read.edges : read.edges.filter((e) => [e.from, e.to].some((id) => id === from || id === to));
  // The id it will have: the router breaks ties between lines that share a side by it.
  const own = free ? 'flecha' : `e${read.edges.length}`;
  const { route } = newLineLook(free);
  const next: RouteContext = {
    ...read,
    leaves,
    turns,
    centered: [...new Set([...read.centered, ...odd])],
    edges: [...near, { id: own, from, to, ...(free || (route && route !== 'ortho') ? { route } : {}), ...(side ? { enter: side } : {}) }],
  };
  // The free arrows are few. The last look at all the lines of a drawing is felt, so the drop does it.
  const laid = free ? routeDrawing(next, null, svg.hasAttribute('data-format')) : routeFromContext(next);
  const points = laid.get(own)?.points;
  last = { svg, key, points };
  return points;
}

/** Shows where a connection from `from` may end: the four dots of every other element. */
export function showJoinable(svg: SVGSVGElement, from: string): void {
  const l = clearLayer(svg, 'handles');
  const freeFrom = shapeEl(svg, from) !== undefined;
  const all = goalsFrom(svg, from, freeFrom);
  if (all.length > MAX_SHOWN) return;
  for (const { box } of all) for (const p of Object.values(sidePoints(box))) shape(l, 'circle', { cx: p.x, cy: p.y, class: 'join-dot' });
}

const HEAD_PX = 9;

function head(parent: Element, points: readonly Point[], u: number): void {
  const to = points[points.length - 1];
  const prev = points[points.length - 2];
  if (!to || !prev) return;
  const len = Math.hypot(to.x - prev.x, to.y - prev.y);
  if (len < 0.5) return;
  const [ux, uy] = [(to.x - prev.x) / len, (to.y - prev.y) / len];
  const h = Math.min(HEAD_PX * u, len);
  const [bx, by] = [to.x - ux * h, to.y - uy * h];
  shape(parent, 'path', { d: `M${to.x} ${to.y}L${bx - uy * h * 0.45} ${by + ux * h * 0.45}L${bx + uy * h * 0.45} ${by - ux * h * 0.45}Z`, class: 'aim-head' });
}

/** The element aimed at, lit up with its four dots, and the exact line that will join them; a loose line while nothing is under the pointer. */
export function drawAim(svg: SVGSVGElement, from: string, p0: Point, p: Point, aim: Aim | undefined): void {
  drawTarget(svg, undefined);
  if (!aim) return drawWire(svg, p0, p);
  const u = svgUnit(svg);
  const { box } = aim;
  const drop = clearLayer(svg, 'drop');
  const pad = 5 * u;
  shape(turnedLayer(drop, box), 'rect', { x: box.x - pad, y: box.y - pad, width: box.w + 2 * pad, height: box.h + 2 * pad, rx: 6 * u, class: aim.taken ? 'aim-box aim-no' : 'aim-box' });
  const wire = clearLayer(svg, 'wire');
  if (aim.taken) {
    const tag = shape(drop, 'text', { x: middle(box).x, y: seen(box).y - 12 * u, class: 'aim-tag' });
    tag.textContent = canvasTexts().join.alreadyJoined;
    return;
  }
  const points = joinRoute(svg, from, aim.id, aim.side);
  const end = points?.[points.length - 1];
  if (points && end) {
    shape(wire, 'path', { d: linePath(points, shapeEl(svg, from) !== undefined || shapeEl(svg, aim.id) !== undefined), class: 'aim-line' });
    head(wire, points, u);
  }
  const lands = aim.side ?? (end ? nearestSide(box, end) : undefined);
  for (const [side, at] of Object.entries(sidePoints(box))) shape(drop, 'circle', { cx: at.x, cy: at.y, class: side === lands ? 'aim-dot aim-on' : 'aim-dot' });
}
