import { expect, it } from 'vitest';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { LEAST_PX, marksOf, segmentAt, segmentsOf, timeIn, xAt } from './ribbon';
import type { RoundStep } from './round';

const shown = (startMs: number, holdMs: number, tripMs?: number): RoundStep => ({
  nodes: [],
  edges: [],
  startMs,
  holdMs,
  ...(tripMs === undefined ? {} : { actions: [{ path: [0], kind: 'send', startMs, endMs: startMs + tripMs }] }),
});
const STEPS: AnimateStep[] = [{ ids: ['a'] }, { ids: ['b'], actions: [{ do: 'send', packet: 'p', path: ['a', 'b'], overMs: 500 }], holdMs: 2000 }];
const segments = segmentsOf({ steps: [shown(0, 200), shown(200, 2000, 500)] }, STEPS, {});

it('gives each step the width of its time, and a finger fits in the shortest one', () => {
  expect(segments.map(({ x, widthPx, travelPx }) => [x, widthPx, travelPx])).toEqual([
    [0, LEAST_PX, 0],
    [36, 160, 40],
  ]);
});

it('finds the place of an instant, also in a step that was made wider', () => {
  expect([0, 100, 200, 1200, 2200, 9000].map((ms) => xAt(segments, ms))).toEqual([0, 18, 36, 116, 196, 196]);
  expect([0, 199, 200, 5000].map((ms) => segmentAt(segments, ms))).toEqual([0, 0, 1, 1]);
  expect(xAt([], 10)).toBe(0);
});

it('marks the seconds where they fall', () => {
  expect(marksOf(segments, 2200)).toEqual([
    { ms: 0, x: 0 },
    { ms: 1000, x: 100 },
    { ms: 2000, x: 180 },
  ]);
});

it('writes the time only as it fits whole, with less room for a longer number', () => {
  expect([36, 60, 72, 120].map((widthPx) => timeIn(widthPx, 1, '0,9'))).toEqual([undefined, '0,9', '0,9 s', '0,9 s']);
  expect([60, 72, 120].map((widthPx) => timeIn(widthPx, 12, '0,9'))).toEqual([undefined, '0,9', '0,9 s']);
  expect(timeIn(68, 12, '1,25')).toBeUndefined();
});
