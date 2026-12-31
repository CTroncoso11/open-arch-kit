import { closestOnSegment } from 'oak-format/engine/render/route-manual.js';
import type { Point } from 'oak-format/engine/model/model.js';
import type { Side } from '../../../../src/model/edit/route.ts';
import { codecFor } from '../../spec/codec';
import { diagramLocked, useDoc } from '../../store/doc';
import { closestIn, isElement, shape, svgUnit } from './dom';
import { traitsOf } from './kinds';
import { traceOutline } from './trace';
import { inTurned, toLocal, turnedLayer, turnedOf, type Turned } from './turn';

/** An end of a free arrow. */
export type ArrowEnd = 'start' | 'end';

/** True when the open view can be edited on the canvas (editable format, full access, not comparing). */
export function isCanvasEditable(): boolean {
  const state = useDoc.getState();
  return codecFor(state.file).editable && !diagramLocked(state);
}

const HANDLE_NAMES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'start', 'end'] as const;
type ShapeHandle = (typeof HANDLE_NAMES)[number];

const ARROW_HIT_PX = 6;

export interface Ends {
  a: Point;
  b: Point;
}

export const shapeGroups = (svg: SVGSVGElement): SVGGElement[] => [...svg.querySelectorAll<SVGGElement>('g.oak-shape[data-id]')];

export const shapeEl = (svg: SVGSVGElement, id: string): SVGGElement | undefined => shapeGroups(svg).find((g) => g.getAttribute('data-id') === id);

export const isArrow = (el: Element): boolean => el.getAttribute('data-kind') === 'arrow';

export function endsOf(el: Element): Ends | undefined {
  const v = (el.getAttribute('data-ends') ?? '').split(',').map(Number);
  const [x, y, x2, y2] = v;
  if (v.length !== 4 || x === undefined || y === undefined || x2 === undefined || y2 === undefined || v.some((n) => !Number.isFinite(n))) return undefined;
  return { a: { x, y }, b: { x: x2, y: y2 } };
}

const segmentDistance = (p: Point, { a, b }: Ends): number => closestOnSegment(a, b, p).dist;

/** Corner points of the line an arrow draws; its two ends when the path cannot be read. */
function linePoints(g: Element): Point[] {
  const d = g.querySelector('path.sh-body')?.getAttribute('d') ?? '';
  const v = [...d.matchAll(/-?[\d.]+/g)].map((m) => Number(m[0]));
  const points: Point[] = [];
  for (let i = 0; i + 1 < v.length; i += 2) points.push({ x: v[i] ?? 0, y: v[i + 1] ?? 0 });
  const ends = endsOf(g);
  return points.length > 1 ? points : ends ? [ends.a, ends.b] : [];
}

/** Topmost shape under `p`: inside the box of outlines and texts, near the line of arrows. */
export function shapeAt(svg: SVGSVGElement, p: Point): SVGGElement | undefined {
  const tol = ARROW_HIT_PX * svgUnit(svg);
  return shapeGroups(svg)
    .reverse()
    .find((g) => {
      if (!isArrow(g)) return inTurned(p, turnedOf(g));
      const line = linePoints(g);
      return line.slice(1).some((b, i) => segmentDistance(p, { a: line[i] ?? b, b }) <= tol);
    });
}

/** An arrow with both ends on elements: it goes where they go, it is not moved by itself. */
export const isTiedArrow = (el: Element): boolean => isArrow(el) && el.hasAttribute('data-from') && el.hasAttribute('data-to');

/** The drawn group of an element that can be joined with others: a node (part drawings by its `data-id`) or a free shape. */
export function joinGroup(svg: SVGSVGElement, id: string): SVGGElement | undefined {
  const free = shapeEl(svg, id);
  if (free) return isArrow(free) ? undefined : free;
  return svg.querySelector<SVGGElement>(`g.oak-node[data-id="${CSS.escape(id)}"]`) ?? undefined;
}

/** The element a connection would start from or end on at `p`. */
export function joinAt(svg: SVGSVGElement, target: EventTarget | null, p: Point | undefined): string | undefined {
  const on = closestIn(target, '.hdl, g.oak-node[data-id]')?.getAttribute('data-id');
  if (on) return on;
  const free = p && shapeGroups(svg).filter((g) => !isArrow(g) && inTurned(p, turnedOf(g))).pop();
  return free?.getAttribute('data-id') ?? undefined;
}

/** Whether the canvas offers joining from this element: every free shape, and the nodes of the diagrams with connections. */
export const joinsFrom = (svg: SVGSVGElement, id: string): boolean => traitsOf(svg).hasLines || shapeEl(svg, id) !== undefined;

/** Below this size on screen, the eight handles would hide the shape: only the bottom-right corner stays. */
const SMALL_PX = 40;
const CORNER_RADIUS_PX = 3.5;
const SIDE_LENGTH_PX = 14;
const SIDE_THICKNESS_PX = 5;
const SIDE_RADIUS_PX = 2.5;
/** From the middle of a side to a port, the least that leaves room for the grip. */
const PORT_ROOM_PX = 18;
const GRIP_HIT_PAD_PX = 4;

const HANDLES: readonly (readonly [ShapeHandle, number, number])[] = [
  ['nw', 0, 0],
  ['n', 0.5, 0],
  ['ne', 1, 0],
  ['e', 1, 0.5],
  ['se', 1, 1],
  ['s', 0.5, 1],
  ['sw', 0, 1],
  ['w', 0, 0.5],
];

const isSideHandle = (name: ShapeHandle): boolean => name === 'n' || name === 'e' || name === 's' || name === 'w';

interface GripKey {
  attr: 'data-id' | 'data-path';
  value: string;
}

type Look = { style?: string };

const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'] as const;
/** Clockwise from the top, 45 degrees apart. */
const AROUND: readonly ShapeHandle[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];

/** The cursor of a grip points along the way it really stretches; an upright one has it in the style sheet. */
function lookOf(name: ShapeHandle, turn: number): Look {
  if (turn === 0) return {};
  const cursor = CURSORS[(AROUND.indexOf(name) + Math.round(turn / 45)) % CURSORS.length];
  return cursor === undefined ? {} : { style: `cursor:${cursor}` };
}

function grip(parent: Element, key: GripKey, name: string, x: number, y: number, r: number, look: Look = {}): void {
  shape(parent, 'circle', { class: 'rsz', [key.attr]: key.value, 'data-handle': name, cx: x, cy: y, r, ...look });
}

function sideGrip(parent: Element, key: GripKey, name: ShapeHandle, cx: number, cy: number, u: number, look: Look): void {
  const long = SIDE_LENGTH_PX * u;
  const short = SIDE_THICKNESS_PX * u;
  const horizontal = name === 'n' || name === 's';
  const w = horizontal ? long : short;
  const h = horizontal ? short : long;
  shape(parent, 'rect', {
    class: 'rsz',
    [key.attr]: key.value,
    'data-handle': name,
    x: cx - w / 2,
    y: cy - h / 2,
    width: w,
    height: h,
    rx: SIDE_RADIUS_PX * u,
    ...look,
  });
}

/** A place on a side of a box, from 0 to 1. */
export interface OnSide {
  side: Side;
  along: number;
}

const SIDE_OF: Readonly<Partial<Record<string, Side>>> = { n: 'top', e: 'right', s: 'bottom', w: 'left' };

/**
 * Eight resize grips on `box`, turned with it (only the bottom-right one when the box is small on screen). A port of
 * the box wins over the grip in the middle of its side: from it starts a connection.
 */
export function drawResizeGrips(parent: Element, key: GripKey, box: Turned, u: number, ports: readonly OnSide[] = []): void {
  const on = turnedLayer(parent, box);
  const small = box.w / u < SMALL_PX || box.h / u < SMALL_PX;
  for (const [name, fx, fy] of small ? HANDLES.filter(([n]) => n === 'se') : HANDLES) {
    const cx = box.x + box.w * fx;
    const cy = box.y + box.h * fy;
    const across = name === 'n' || name === 's' ? box.w : box.h;
    if (ports.some(({ side, along }) => side === SIDE_OF[name] && Math.abs(along - 0.5) * across < PORT_ROOM_PX * u)) continue;
    const look = lookOf(name, box.turn ?? 0);
    if (isSideHandle(name)) sideGrip(on, key, name, cx, cy, u, look);
    else grip(on, key, name, cx, cy, CORNER_RADIUS_PX * u, look);
  }
}

function inGrip(el: Element, at: Point, pad: number): boolean {
  const frame = el.closest('[data-rotate]');
  const p = frame ? toLocal(at, turnedOf(frame)) : at;
  const num = (attr: string): number | undefined => {
    const raw = el.getAttribute(attr);
    if (raw === null) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  if (el.localName === 'circle') {
    const cx = num('cx');
    const cy = num('cy');
    const r = num('r');
    if (cx === undefined || cy === undefined || r === undefined) return false;
    return Math.hypot(p.x - cx, p.y - cy) <= r + pad;
  }
  if (el.localName === 'rect') {
    const x = num('x');
    const y = num('y');
    const w = num('width');
    const h = num('height');
    if (x === undefined || y === undefined || w === undefined || h === undefined) return false;
    return p.x >= x - pad && p.x <= x + w + pad && p.y >= y - pad && p.y <= y + h + pad;
  }
  return false;
}

/** The resize grip at `p`: the target itself, or the grip drawn under another overlay element there. */
export function resizeGripAt(svg: SVGSVGElement, p: Point, target: EventTarget | null): Element | null {
  const direct = isElement(target) ? target.closest('.rsz') : null;
  if (direct) return direct;
  const pad = GRIP_HIT_PAD_PX * svgUnit(svg);
  for (const el of svg.querySelectorAll('.rsz')) if (inGrip(el, p, pad)) return el;
  return null;
}

/** True when the node identified by `id` currently shows resize grips. */
export function hasResizeGrip(svg: SVGSVGElement, id: string): boolean {
  return [...svg.querySelectorAll('.rsz')].some((el) => el.getAttribute('data-id') === id || el.getAttribute('data-path') === id);
}

/** Outlines the selected shapes; a single one also gets its resize handles (arrows: both ends). */
export function drawShapeSelection(svg: SVGSVGElement, layer: SVGGElement, ids: readonly string[], u: number): void {
  const els = ids.flatMap((id) => shapeEl(svg, id) ?? []);
  for (const el of els) if (!isArrow(el)) traceOutline(layer, svg, el, 'sel');
  const only = els.length === 1 ? els[0] : undefined;
  const id = only?.getAttribute('data-id');
  if (!only || !id || !isCanvasEditable()) return;
  const key: GripKey = { attr: 'data-id', value: id };
  const ends = isArrow(only) ? endsOf(only) : undefined;
  if (ends) {
    const r = CORNER_RADIUS_PX * u;
    grip(layer, key, 'start', ends.a.x, ends.a.y, r);
    grip(layer, key, 'end', ends.b.x, ends.b.y, r);
    return;
  }
  drawResizeGrips(layer, key, turnedOf(only), u);
}
