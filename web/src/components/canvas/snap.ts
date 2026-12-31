import type { Box, Point } from 'oak-format/engine/model/model.js';
import { shape, svgUnit } from './dom';
import { clearLayer } from './overlay';

export const GRID = 8;
const SNAP_PX = 6;
const GUIDE_OVERHANG = 12;

export const snap = (v: number): number => Math.round(v / GRID) * GRID;

/** A line between a box that moves and one that stays: it is straight when the first one goes `by` along the axis. */
interface Straight {
  by: number;
  own: Point;
  other: Point;
}
export type Straights = Readonly<Record<'x' | 'y', Straight[]>>;

/** Nearer than this, a line that is not straight has a step that looks like a mistake. */
const STEP = GRID;

const nearest = (lines: readonly Straight[], d: number, tol: number): Straight | undefined =>
  lines.filter(({ by }) => Math.abs(by - d) <= tol).sort((a, b) => Math.abs(a.by - d) - Math.abs(b.by - d))[0];

function alignTo(vals: number[], others: readonly Box[], axis: 'x' | 'y', tol: number): { d: number; at: number; o: Box } | undefined {
  let best: { d: number; at: number; o: Box } | undefined;
  for (const o of others) {
    const ov = axis === 'x' ? [o.x, o.x + o.w / 2, o.x + o.w] : [o.y, o.y + o.h / 2, o.y + o.h];
    for (const v of vals) {
      for (const w of ov) {
        const d = w - v;
        if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: w, o };
      }
    }
  }
  return best;
}

/**
 * Snaps the dragged box to where one of its lines is straight, or else to the 8px grid, or to the edges/centres of `others` within SNAP_PX screen pixels (with guides).
 * `stored`: the box the document keeps, when turned elements make it differ from the one on the page; the grid is for it.
 */
export function snapMove(svg: SVGSVGElement, b: Box, others: readonly Box[], dx: number, dy: number, free: boolean, stored = b, lines: Straights = { x: [], y: [] }): Point {
  // Read before the first change: after one, the browser lays the page out again to answer.
  const tol = free ? 0 : SNAP_PX * svgUnit(svg);
  const guides = clearLayer(svg, 'guides');
  if (free) return { x: dx, y: dy };
  const straight = { x: nearest(lines.x, dx, Math.max(tol, STEP)), y: nearest(lines.y, dy, Math.max(tol, STEP)) };
  let x = b.x + dx;
  let y = b.y + dy;
  const ax = straight.x ? undefined : alignTo([x, x + b.w / 2, x + b.w], others, 'x', tol);
  const ay = straight.y ? undefined : alignTo([y, y + b.h / 2, y + b.h], others, 'y', tol);
  x = straight.x ? b.x + straight.x.by : ax ? x + ax.d : b.x - stored.x + snap(stored.x + dx);
  y = straight.y ? b.y + straight.y.by : ay ? y + ay.d : b.y - stored.y + snap(stored.y + dy);
  if (straight.x) {
    const { other, own } = straight.x;
    shape(guides, 'line', { x1: other.x, x2: other.x, y1: own.y + y - b.y, y2: other.y, class: 'guide' });
  }
  if (straight.y) {
    const { other, own } = straight.y;
    shape(guides, 'line', { y1: other.y, y2: other.y, x1: own.x + x - b.x, x2: other.x, class: 'guide' });
  }
  if (ax) {
    shape(guides, 'line', {
      x1: ax.at,
      x2: ax.at,
      y1: Math.min(y, ax.o.y) - GUIDE_OVERHANG,
      y2: Math.max(y + b.h, ax.o.y + ax.o.h) + GUIDE_OVERHANG,
      class: 'guide',
    });
  }
  if (ay) {
    shape(guides, 'line', {
      y1: ay.at,
      y2: ay.at,
      x1: Math.min(x, ay.o.x) - GUIDE_OVERHANG,
      x2: Math.max(x + b.w, ay.o.x + ay.o.w) + GUIDE_OVERHANG,
      class: 'guide',
    });
  }
  return { x: x - b.x, y: y - b.y };
}
