// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { dotGrid, paintDots } from './dot-grid';

describe('dotGrid', () => {
  it('keeps the gap of the drawing at its real size', () => {
    expect(dotGrid({ x: 30, y: -5, s: 1 })).toEqual({ gap: 16, x: 30, y: -5 });
  });

  it('grows with the zoom and thins out when the dots would touch', () => {
    expect(dotGrid({ x: 0, y: 0, s: 2 }).gap).toBe(32);
    expect(dotGrid({ x: 0, y: 0, s: 0.5 }).gap).toBe(16);
    expect(dotGrid({ x: 0, y: 0, s: 0.1 }).gap).toBeCloseTo(12.8);
  });
});

describe('paintDots', () => {
  it('puts a dot on the origin of the drawing', () => {
    const stage = document.createElement('div');
    paintDots(stage, { x: 40, y: 24, s: 1 });
    expect(stage.className).toBe('oak-dots');
    expect(stage.style.backgroundSize).toBe('16px 16px');
    expect(stage.style.backgroundPosition).toBe('32px 16px');
  });

  it('draws none without a drawing', () => {
    const stage = document.createElement('div');
    paintDots(stage, { x: 0, y: 0, s: 1 });
    paintDots(stage, undefined);
    expect(stage.className).toBe('');
  });
});
