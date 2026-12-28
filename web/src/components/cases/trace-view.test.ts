import { describe, expect, it } from 'vitest';
import { boxOf } from './trace-view';

describe('the part of the drawing of a trace', () => {
  const boxes = { a: { x: 100, y: 100, w: 80, h: 40 }, b: { x: 300, y: 200, w: 80, h: 40 }, far: { x: 900, y: 900, w: 80, h: 40 } };

  it('has its boxes and a margin, without the others', () => {
    expect(boxOf(['a', 'b', 'gone'], boxes)).toEqual({ x: 76, y: 76, w: 328, h: 188 });
  });

  it('is nothing when none of them is drawn', () => {
    expect(boxOf(['gone'], boxes)).toBeUndefined();
    expect(boxOf([], boxes)).toBeUndefined();
  });
});
