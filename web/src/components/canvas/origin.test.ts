import { describe, expect, it } from 'vitest';
import { keepOrigin, keepScale } from './origin';

describe('origin math', () => {
  it('keepScale undoes a change in user-unit size and ignores rounding noise', () => {
    expect(keepScale({ x: 0, y: 0, s: 2 }, { x: 0, y: 0, s: 1 })).toBe(2);
    expect(keepScale({ x: 0, y: 0, s: 0.5 }, { x: 0, y: 0, s: 1 })).toBe(0.5);
    expect(keepScale({ x: 0, y: 0, s: 1 }, { x: 0, y: 0, s: 1 + 1e-9 })).toBe(1);
  });

  it('keepOrigin pans back to the previous screen position of (0,0)', () => {
    expect(keepOrigin({ x: 100, y: 50, s: 1 }, { x: 80, y: 70, s: 1 })).toEqual({ x: 20, y: -20 });
    expect(keepOrigin({ x: 5, y: 5, s: 1 }, { x: 5, y: 5, s: 1 })).toEqual({ x: 0, y: 0 });
  });
});
