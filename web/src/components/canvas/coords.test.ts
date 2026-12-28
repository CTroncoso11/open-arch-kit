import { describe, expect, it } from 'vitest';
import { diagramToScreen, screenToDiagram, type Affine } from './coords';

const view = (k: number, x: number, y: number): Affine => ({ a: k, b: 0, c: 0, d: k, e: x, f: y });

describe('diagram ↔ screen', () => {
  it('maps a diagram point to the screen at any zoom and pan, and back', () => {
    for (const m of [view(1, 0, 0), view(2, 30, -40), view(0.25, -120, 75.5)]) {
      const p = { x: 140, y: 62 };
      const s = diagramToScreen(m, p);
      expect(s).toEqual({ x: m.a * 140 + m.e, y: m.d * 62 + m.f });
      const back = screenToDiagram(m, s.x, s.y);
      expect(back?.x).toBeCloseTo(p.x, 9);
      expect(back?.y).toBeCloseTo(p.y, 9);
    }
  });

  it('inverts a matrix with rotation or skew too', () => {
    const m: Affine = { a: 0, b: 2, c: -2, d: 0, e: 10, f: 5 };
    const s = diagramToScreen(m, { x: 3, y: 4 });
    const back = screenToDiagram(m, s.x, s.y);
    expect(back?.x).toBeCloseTo(3, 9);
    expect(back?.y).toBeCloseTo(4, 9);
  });

  it('has no diagram point for a zero-scale matrix', () => {
    expect(screenToDiagram(view(0, 0, 0), 1, 1)).toBeUndefined();
  });
});
