import type { Box, Point } from 'oak-format/engine/model/model.js';
import { shape, svgUnit } from './dom';
import { clearLayer } from './overlay';

export const GRID = 8;
const SNAP_PX = 6;
const GUIDE_OVERHANG = 12;

export const snap = (v: number): number => Math.round(v / GRID) * GRID;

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
 * Snaps the dragged box to the 8px grid, or to the edges/centres of `others` within SNAP_PX screen pixels (with guides).
 * `stored`: the box the document keeps, when turned elements make it differ from the one on the page; the grid is for it.
 */
export function snapMove(svg: SVGSVGElement, b: Box, others: readonly Box[], dx: number, dy: number, free: boolean, stored = b): Point {
  const guides = clearLayer(svg, 'guides');
  if (free) return { x: dx, y: dy };
  const tol = SNAP_PX * svgUnit(svg);
  let x = b.x + dx;
  let y = b.y + dy;
  const ax = alignTo([x, x + b.w / 2, x + b.w], others, 'x', tol);
  const ay = alignTo([y, y + b.h / 2, y + b.h], others, 'y', tol);
  x = ax ? x + ax.d : b.x - stored.x + snap(stored.x + dx);
  y = ay ? y + ay.d : b.y - stored.y + snap(stored.y + dy);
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
