import type { Point } from 'oak-format/engine/model/model.js';

/** The 2D part of a DOMMatrix / SVGMatrix (what getScreenCTM returns): screen = M · diagram. */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export const diagramToScreen = (m: Affine, p: Point): Point => ({ x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f });

/** Inverse of diagramToScreen; undefined for a degenerate (zero-scale) matrix. */
export function screenToDiagram(m: Affine, x: number, y: number): Point | undefined {
  const det = m.a * m.d - m.b * m.c;
  if (det === 0 || !Number.isFinite(det)) return undefined;
  const dx = x - m.e;
  const dy = y - m.f;
  return { x: (m.d * dx - m.c * dy) / det, y: (m.a * dy - m.b * dx) / det };
}
