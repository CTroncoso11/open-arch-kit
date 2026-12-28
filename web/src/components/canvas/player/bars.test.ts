import { describe, expect, it } from 'vitest';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { barOf, endingAt, isSameTiming, movedTo, retimed, ruler, snapped, type Defined } from './bars';

const MOTIONS: Defined = { motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }] } } };
const set: Action = { do: 'set', on: 'a', look: { opacity: 0.5 }, delayMs: 100, overMs: 400 };
const play: Action = { do: 'play', motion: 'latido', on: 'a', times: 3 };

describe('the bars of the timeline', () => {
  it('puts the delay before the body, also when a total time makes all longer', () => {
    expect(barOf(set, { startMs: 1000, endMs: 1500 }, {})).toEqual({ startMs: 1000, bodyMs: 1100, endMs: 1500, scale: 1 });
    expect(barOf(set, { startMs: 1000, endMs: 2000 }, {})).toEqual({ startMs: 1000, bodyMs: 1200, endMs: 2000, scale: 2 });
    expect(barOf({ do: 'play', motion: 'zz', on: 'a' }, { startMs: 5, endMs: 5 }, {}).scale).toBe(1);
  });

  it('moving a bar changes its delay, and never before its start', () => {
    const bar = barOf(set, { startMs: 1000, endMs: 2000 }, {});
    expect(movedTo(bar, 1600)).toEqual({ delayMs: 300 });
    expect(movedTo(bar, 1000)).toEqual({ delayMs: null });
    expect(movedTo(bar, 0)).toEqual({ delayMs: null });
  });

  it('stretching a bar changes its over; each repetition takes its part', () => {
    expect(endingAt(set, barOf(set, { startMs: 0, endMs: 500 }, {}), 700, {})).toEqual({ overMs: 600 });
    expect(endingAt(set, barOf(set, { startMs: 0, endMs: 500 }, {}), 350, {})).toEqual({ overMs: null });
    expect(endingAt(set, barOf(set, { startMs: 0, endMs: 500 }, {}), -90, {})).toEqual({ overMs: 0 });
    expect(endingAt(play, barOf(play, { startMs: 0, endMs: 1800 }, MOTIONS), 2400, MOTIONS)).toEqual({ overMs: 800 });
    expect(endingAt(play, barOf(play, { startMs: 0, endMs: 1800 }, MOTIONS), 0, MOTIONS)).toEqual({ overMs: 100 });
    const send: Action = { do: 'send', packet: 'p', path: ['a', 'b'] };
    expect(endingAt(send, barOf(send, { startMs: 0, endMs: 900 }, {}), 0, {})).toEqual({ overMs: 50 });
  });

  it('counts a transition of the file, and a run by its effect', () => {
    const own: Defined = {
      ...MOTIONS,
      transitions: { drop: { durationMs: 900, frames: [{ at: 0, y: -60 }] } },
      effects: { alert: { actions: [{ do: 'play', motion: 'latido', on: 'target', times: 2, then: [{ do: 'show', on: ['target'], with: 'drop' }] }] } },
    };
    const show: Action = { do: 'show', on: ['a'], with: 'drop' };
    expect(barOf(show, { startMs: 0, endMs: 900 }, own).scale).toBe(1);
    expect(endingAt(show, barOf(show, { startMs: 0, endMs: 900 }, own), 900, own)).toEqual({ overMs: null });
    const run: Action = { do: 'run', effect: 'alert', on: 'a', delayMs: 300 };
    const bar = barOf(run, { startMs: 0, endMs: 2400 }, own);
    expect(bar).toEqual({ startMs: 0, bodyMs: 300, endMs: 2400, scale: 1 });
    expect(movedTo(bar, 500)).toEqual({ delayMs: 500 });
    expect(endingAt(run, bar, 3000, own)).toEqual({});
  });

  it('writes the usual value as nothing and knows when nothing changed', () => {
    expect(retimed(set, { delayMs: null, overMs: 90 })).toEqual({ do: 'set', on: 'a', look: { opacity: 0.5 }, overMs: 90 });
    expect(isSameTiming(set, { delayMs: 100 })).toBe(true);
    expect(isSameTiming(play, { overMs: null })).toBe(true);
    expect(isSameTiming(set, { delayMs: null })).toBe(false);
  });

  it('sticks to the nearest magnet in reach, else to the grid', () => {
    expect(snapped(1012, [900, 1000, 1020], 20)).toBe(1020);
    expect(snapped(1062, [1000], 20)).toBe(1050);
    expect(snapped(1062, [], 0, 10)).toBe(1060);
  });

  it('marks the ruler without labels that touch', () => {
    expect(ruler(4100, 0.1)).toEqual([0, 500, 1000, 1500, 2000, 2500, 3000, 3500, 4000]);
    expect(ruler(60_000, 0.01)).toEqual([0, 5000, 10_000, 15_000, 20_000, 25_000, 30_000, 35_000, 40_000, 45_000, 50_000, 55_000, 60_000]);
  });
});
