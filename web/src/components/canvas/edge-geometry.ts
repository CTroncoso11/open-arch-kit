import { pointAlong } from 'oak-format/engine/render/route-manual.js';
import type { Segment } from 'oak-format/engine/model/edit/placement.js';
import type { Point } from 'oak-format/engine/model/model.js';
import { partSvgKind } from './dom';
import { placeEdges, placeOf } from './drawn-edges';

const TOKENS = /[MLHVQCZmlhvqcz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g;
const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, Q: 4, C: 6, Z: 0 };

/** Vertices of an SVG path (M, L, H, V, Q, C, Z; absolute or relative); curve control points are kept as vertices. */
export function pathPoints(d: string): Point[] {
  const out: Point[] = [];
  let cmd = 'M';
  let cur: Point = { x: 0, y: 0 };
  let start: Point = cur;
  let args: number[] = [];
  const flush = (): void => {
    for (;;) {
      const upper = cmd.toUpperCase();
      const rel = cmd !== upper;
      const n = ARITY[upper] ?? 0;
      if (n === 0 || args.length < n) return;
      const a = args.splice(0, n);
      const base = rel ? cur : { x: 0, y: 0 };
      const pts: Point[] =
        upper === 'H'
          ? [{ x: (a[0] ?? 0) + base.x, y: cur.y }]
          : upper === 'V'
            ? [{ x: cur.x, y: (a[0] ?? 0) + base.y }]
            : Array.from({ length: n / 2 }, (_, i) => ({ x: (a[2 * i] ?? 0) + base.x, y: (a[2 * i + 1] ?? 0) + base.y }));
      out.push(...pts);
      cur = pts[pts.length - 1] ?? cur;
      if (upper === 'M') {
        start = cur;
        cmd = rel ? 'l' : 'L';
      }
    }
  };
  for (const tok of d.match(TOKENS) ?? []) {
    if (/[a-z]/i.test(tok)) {
      flush();
      cmd = tok;
      args = [];
      if (tok.toUpperCase() === 'Z') {
        out.push(start);
        cur = start;
      }
    } else args.push(Number(tok));
  }
  flush();
  return out;
}

export const segmentsOf = (points: readonly Point[]): Segment[] =>
  points.slice(1).flatMap((b, i) => {
    const a = points[i];
    return a ? [{ a, b }] : [];
  });

function edgePath(svg: SVGSVGElement, index: number): Element | null {
  const g = svg.querySelector(`g.oak-edge[data-index="${index}"]`);
  return g?.querySelector('path.oak-hit') ?? g?.querySelector('path') ?? null;
}

/** The places of the connections that are drawn; the lines of a part drawing are not connections that can be chosen. */
export function drawnEdges(svg: SVGSVGElement): number[] {
  if (partSvgKind(svg)) return [];
  placeEdges(svg);
  return [...svg.querySelectorAll('g.oak-edge')].flatMap((g) => placeOf(g) ?? []);
}

/** The line of a connection as it is seen. */
export const edgeLine = (svg: SVGSVGElement, index: number): SVGPathElement | null => svg.querySelector<SVGPathElement>(`g.oak-edge[data-index="${index}"] path:not(.oak-hit)`);

export function edgePoints(svg: SVGSVGElement, index: number): Point[] {
  return pathPoints(edgePath(svg, index)?.getAttribute('d') ?? '');
}

/** Every drawn edge as straight segments (for keeping new nodes off the lines). */
export function edgeSegments(svg: SVGSVGElement): Segment[] {
  return [...svg.querySelectorAll('g.oak-edge')].flatMap((g) => {
    const path = g.querySelector('path.oak-hit') ?? g.querySelector('path');
    return segmentsOf(pathPoints(path?.getAttribute('d') ?? ''));
  });
}

/** Point halfway along a polyline. */
export const midpoint = (points: readonly Point[]): Point | undefined => (points.length > 0 ? pointAlong(points, 0.5) : undefined);
