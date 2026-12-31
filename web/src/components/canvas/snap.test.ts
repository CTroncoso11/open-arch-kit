// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { snapMove, type Straights } from './snap';

const box = { x: 0, y: 0, w: 100, h: 50 };
const straight: Straights = { x: [], y: [{ by: 21, own: { x: 100, y: 10 }, other: { x: 300, y: 31 } }] };
let svg: SVGSVGElement;

beforeEach(() => {
  document.body.innerHTML = '<svg viewBox="0 0 500 200"></svg>';
  const found = document.querySelector('svg');
  if (!found) throw new Error('no svg');
  // jsdom does not measure: one unit is one pixel.
  svg = Object.assign(found, { getScreenCTM: () => null });
});

describe('snapMove', () => {
  it('goes to where a line is straight before the grid and the other boxes, and shows it', () => {
    const others = [{ x: 300, y: 18, w: 100, h: 90 }];
    expect(snapMove(svg, box, others, 0, 18, false, box, straight)).toEqual({ x: 0, y: 21 });
    expect(svg.querySelectorAll('.guide')).toHaveLength(1);
    expect(svg.querySelector('.guide')?.getAttribute('y1')).toBe('31');
  });

  it('goes to the grid when no line is almost straight', () => {
    expect(snapMove(svg, box, [], 0, 42, false, box, straight)).toEqual({ x: 0, y: 40 });
  });

  it('goes where the hand wants when it is free', () => {
    expect(snapMove(svg, box, [], 3, 19, true, box, straight)).toEqual({ x: 3, y: 19 });
  });
});
