import type { Side } from '../../../../src/model/edit/route.ts';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { normalizeAngle, rotatePoint } from 'oak-format/engine/geometry-rotation.js';
import { turnedRoom } from 'oak-format/engine/model/edit/placement.js';
import type { Box as Rect } from 'oak-format/engine/render/geometry.js';
import { landing } from 'oak-format/engine/render/turn.js';
import { boxOf, inBox, shape } from './dom';
import { middle } from '../../../../src/model/edit/resize.ts';

/** The box of an element before its turn, and the degrees it is turned around its centre (none: upright). */
export interface Turned extends Box {
  turn?: number;
  /** What its lines touch when that is not the box, in shares of it. */
  outline?: Point[][];
}

export const rectOf = (b: Box): Rect => ({ x: b.x, y: b.y, width: b.w, height: b.h });

export const turnOf = (el: Element): number => normalizeAngle(Number(el.getAttribute('data-rotate')) || 0);

/** The layers that an animation puts around what a piece draws. */
const OVER_DRESS = ['oak-ground', 'oak-own'];

/** The layer that takes a piece to where its look says; its group keeps the place where it was laid out. */
export function dressOf(el: Element): Element | undefined {
  const layer = [...el.children].find(({ classList }) => classList.contains('oak-dress') || OVER_DRESS.some((name) => classList.contains(name)));
  return !layer || layer.classList.contains('oak-dress') ? layer : dressOf(layer);
}

/** How the look of a piece takes it from its place, around its middle. */
interface Placing {
  dx: number;
  dy: number;
  scale: number;
  turn: number;
}

const MOVE = /translate\((\S+) (\S+)\)/g;

function placingOf(el: Element): Placing {
  const moves = dressOf(el)?.getAttribute('transform') ?? '';
  const number = (name: string): number | undefined => {
    const found = new RegExp(`${name}\\((\\S+)\\)`).exec(moves)?.[1];
    return found === undefined ? undefined : Number(found);
  };
  // One move goes to its new middle and the other comes from the old one: their sum is the way between them.
  const [dx, dy] = [...moves.matchAll(MOVE)].reduce<[number, number]>(([x, y], [, mx, my]) => [x + Number(mx), y + Number(my)], [0, 0]);
  return { dx, dy, scale: number('scale') ?? 1, turn: number('rotate') ?? 0 };
}

function placed(b: Box, { dx, dy, scale }: Placing): Box {
  const [w, h] = [b.w * scale, b.h * scale];
  return { x: b.x + dx - (w - b.w) / 2, y: b.y + dy - (h - b.h) / 2, w, h };
}

/** Between the place of an element in the file and where its look shows it. */
export function placeIn(el: Element): { toStored: (p: Point) => Point; toSeen: (b: Box) => Box } {
  const placing = placingOf(el);
  const { x, y } = middle(boxOf(el));
  const { dx, dy, scale } = placing;
  return { toStored: (p) => ({ x: (p.x - dx - x) / scale + x, y: (p.y - dy - y) / scale + y }), toSeen: (b) => placed(b, placing) };
}

/** The box of an element where it is seen. What is saved in the file comes from `boxOf`. */
export function turnedOf(el: Element): Turned {
  const placing = placingOf(el);
  const box = placed(boxOf(el), placing);
  const turn = turnOf(el) || normalizeAngle(placing.turn);
  return turn === 0 ? box : { ...box, turn };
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
