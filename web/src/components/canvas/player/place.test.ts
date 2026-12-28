import { describe, expect, it } from 'vitest';
import { placeIn, zoomedAt } from './place';

const FRAME = { x: 10, y: 20, w: 200, h: 100 };
const ROOM = { x: 0, y: 50, w: 800, h: 400 };

describe('placeIn', () => {
  it('leaves the drawing where the canvas has it when it fits', () => {
    const canvas = { x: 100, y: 80, s: 1.5 };
    expect(placeIn(FRAME, ROOM, canvas)).toEqual(canvas);
  });

  it('moves it in without changing its size when something covers it', () => {
    expect(placeIn(FRAME, ROOM, { x: 700, y: 0, s: 1 })).toEqual({ x: 590, y: 30, s: 1 });
  });

  it('makes it smaller only when it does not fit', () => {
    const { x, y, s } = placeIn(FRAME, ROOM, { x: -500, y: -500, s: 8 });
    expect(s).toBe(4);
    expect([x + FRAME.x * s, y + FRAME.y * s]).toEqual([0, 50]);
  });

  it('puts it in the middle, at its size, without a drawing on the canvas', () => {
    expect(placeIn(FRAME, ROOM, undefined)).toEqual({ x: 290, y: 180, s: 1 });
  });
});

it('zooms around a point, between limits', () => {
  expect(zoomedAt({ x: 100, y: 100, s: 1 }, 2, 100, 0)).toEqual({ x: 100, y: 200, s: 2 });
  expect(zoomedAt({ x: 0, y: 0, s: 1 }, 100, 0, 0).s).toBe(4);
});
