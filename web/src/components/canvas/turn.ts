import type { Side } from '../../../../src/model/edit/route.ts';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { normalizeAngle, rotatePoint } from 'oak-format/engine/geometry-rotation.js';
import { turnedRoom } from 'oak-format/engine/model/edit/placement.js';
import type { Box as Rect } from 'oak-format/engine/render/geometry.js';
import { landing } from 'oak-format/engine/render/turn.js';
import { boxOf, inBox, shape } from './dom';

/** The box of an element before its turn, and the degrees it is turned around its centre (none: upright). */
export interface Turned extends Box {
  turn?: number;
  /** What its lines touch when that is not the box, in shares of it. */
  outline?: Point[][];
}

export const middle = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
export const rectOf = (b: Box): Rect => ({ x: b.x, y: b.y, width: b.w, height: b.h });

export const turnOf = (el: Element): number => normalizeAngle(Number(el.getAttribute('data-rotate')) || 0);

export function turnedOf(el: Element): Turned {
  const turn = turnOf(el);
  return turn === 0 ? boxOf(el) : { ...boxOf(el), turn };
}

/** The upright box a turned one takes on the page. */
export function seen({ x, y, w, h, turn }: Turned): Box {
  const box = { x, y, w, h };
  return turn ? turnedRoom(box, turn) : box;
}

export const seenBox = (el: Element): Box => seen(turnedOf(el));

/** A point of the page along the turned axes of `b`, where `b` is upright; `toPage` is the way back. */
export const toLocal = (p: Point, b: Turned): Point => (b.turn ? rotatePoint(p, middle(b), -b.turn) : p);
export const toPage = (p: Point, b: Turned): Point => (b.turn ? rotatePoint(p, middle(b), b.turn) : p);

export const inTurned = (p: Point, b: Turned): boolean => inBox(toLocal(p, b), b);

/** Distance from a point to the body; 0 inside it. */
export function gapTo(b: Turned, p: Point): number {
  const q = toLocal(p, b);
  return Math.hypot(Math.max(b.x - q.x, 0, q.x - b.x - b.w), Math.max(b.y - q.y, 0, q.y - b.y - b.h));
}

/** The middle of each side; on a turned body, where the router lands a line that comes from that side. */
export function sidePoints(b: Turned): Record<Side, Point> {
  const box = seen(b);
  const { x, y } = middle(b);
  const at = { top: { x, y: box.y }, right: { x: box.x + box.w, y }, bottom: { x, y: box.y + box.h }, left: { x: box.x, y } };
  if (!b.turn) return at;
  const r = rectOf(b);
  const turn = { angle: b.turn, outline: b.outline };
  return {
    top: landing(at.top, { x: 0, y: 1 }, r, turn),
    right: landing(at.right, { x: -1, y: 0 }, r, turn),
    bottom: landing(at.bottom, { x: 0, y: -1 }, r, turn),
    left: landing(at.left, { x: 1, y: 0 }, r, turn),
  };
}

export const rotation = (b: Box, degrees: number): string => {
  const { x, y } = middle(b);
  return `rotate(${degrees} ${x} ${y})`;
};

/** Where to draw what follows the turned axes of `b`, in the coordinates of its upright box: `parent` itself when it is not turned. */
export function turnedLayer(parent: Element, b: Turned): Element {
  if (!b.turn) return parent;
  return shape(parent, 'g', { transform: rotation(b, b.turn), 'data-rotate': b.turn, 'data-x': b.x, 'data-y': b.y, 'data-w': b.w, 'data-h': b.h });
}
