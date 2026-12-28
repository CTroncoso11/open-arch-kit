import { describe, expect, it } from 'vitest';
import { i420Of } from './yuv.js';

const solid = (rgb: readonly number[]): number[] => Array.from({ length: 8 }, () => [...rgb, 255]).flat();

describe('i420Of', () => {
  it.each([
    ['white', [255, 255, 255], [235, 128, 128]],
    ['black', [0, 0, 0], [16, 128, 128]],
    ['red', [255, 0, 0], [81, 90, 240]],
    ['blue', [0, 0, 255], [41, 240, 110]],
  ])('writes %s with the levels of television', (_name, rgb, [y, u, v]) => {
    expect([...i420Of(solid(rgb), 4, 2)]).toEqual([...Array<number | undefined>(8).fill(y), u, u, v, v]);
  });

  it('repeats the last row and column of an odd size, so every other pixel stays where it was', () => {
    const [white, black] = [[255, 255, 255, 255], [0, 0, 0, 255]];
    const odd = [...black, ...white, ...black, ...white, ...black, ...white, ...black, ...white, ...black].flat();
    const out = i420Of(odd, 3, 3);
    const [w, b] = [235, 16];
    expect([...out.subarray(0, 16)]).toEqual([b, w, b, b, w, b, w, w, b, w, b, b, b, w, b, b]);
    expect([...out.subarray(16)]).toEqual(Array<number>(8).fill(128));
  });

  it('can run in another page: it uses nothing from outside', () => {
    const copy: unknown = new Function(`return (${i420Of.toString()})`)();
    if (typeof copy !== 'function') throw new Error('not a function');
    expect(copy(solid([195, 60, 0]), 4, 2)).toEqual(i420Of(solid([195, 60, 0]), 4, 2));
  });
});
