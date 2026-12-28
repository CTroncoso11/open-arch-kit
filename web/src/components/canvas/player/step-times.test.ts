import { describe, expect, it } from 'vitest';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import type { Defined } from './bars';
import { evened, heldFor, retimedStep, splitOf, standsAlone, withPause, withTravel, withTrips } from './step-times';

const MOTIONS: Defined = { motions: { latido: { durationMs: 1200, frames: [{ at: 0, scale: 1 }] } } };
const send = (overMs?: number, more: Partial<Extract<Action, { do: 'send' }>> = {}): Action => ({ do: 'send', packet: 'pedido', path: ['a', 'b'], ...(overMs === undefined ? {} : { overMs }), ...more });
const beat: Action = { do: 'play', motion: 'latido', on: 'b' };
const step = (own: AnimateStep): AnimateStep => ({ ids: ['b'], ...own });
const split = (own: AnimateStep): number[] => {
  const { travelMs, pauseMs } = splitOf(own, MOTIONS);
  return [travelMs, pauseMs];
};
const travelled = (own: AnimateStep, ms: number): AnimateStep => retimedStep(own, withTravel(own, ms, MOTIONS));
const paused = (own: AnimateStep, ms: number): AnimateStep => retimedStep(own, withPause(own, ms, MOTIONS));

describe('the two times of a step', () => {
  it('the pause is what is left of the total when the packet arrives', () => {
    expect(split(step({ actions: [send(400)], holdMs: 1500 }))).toEqual([400, 1100]);
    expect(split(step({ actions: [send()] }))).toEqual([900, 0]);
    expect(split(step({}))).toEqual([0, 1700]);
    expect(split(step({ actions: [send(400, { delayMs: 200, count: 3, everyMs: 100 })], holdMs: 1500 }))).toEqual([400, 700]);
  });

  it('changing the trip keeps the pause', () => {
    const own = step({ actions: [send(400)], holdMs: 1500 });
    expect(travelled(own, 700)).toEqual(step({ actions: [send(700)], holdMs: 1800 }));
    expect(split(travelled(own, 100))).toEqual([100, 1100]);
    expect(travelled(step({ actions: [send(400)] }), 500)).toEqual(step({ actions: [send(500)] }));
  });

  it('the usual trip is not written', () => {
    expect(travelled(step({ actions: [send(800)] }), 900)).toEqual(step({ actions: [send()] }));
  });

  it('a trip of nothing takes the packet out, and what waited for it stays', () => {
    expect(travelled(step({ actions: [send(400, { then: [beat] }), { ...beat, on: 'a' }], holdMs: 2000 }), 0)).toEqual(step({ actions: [beat, { ...beat, on: 'a' }], holdMs: 1600 }));
    expect(travelled(step({ actions: [send(400)], holdMs: 1500 }), 0)).toEqual({ ids: ['b'], actions: [], holdMs: 1100 });
    expect(split(travelled(step({ actions: [send(400)] }), 0))).toEqual([0, 100]);
  });

  it('packets that leave and arrive together are one trip, and another one keeps its own', () => {
    const late = send(300, { delayMs: 500 });
    const own = step({ actions: [send(400), send(400, { path: ['a', 'c'] }), late], holdMs: 1000 });
    expect(travelled(own, 600).actions).toEqual([send(600), send(600, { path: ['a', 'c'] }), late]);
  });

  it('a step is never shorter than its actions', () => {
    const own = step({ actions: [send(400), beat], holdMs: 3000 });
    expect(splitOf(own, MOTIONS).leastPauseMs).toBe(800);
    expect(paused(own, 0)).toEqual(step({ actions: [send(400), beat] }));
    expect(split(paused(own, 900))).toEqual([400, 900]);
    expect(paused(step({}), 0)).toEqual(step({ holdMs: 100 }));
  });

  it('what a step takes by itself is not written', () => {
    expect(heldFor(step({}), 1700, {})).toBeNull();
    expect(heldFor(step({ label: 'x' }), 2600, {})).toBeNull();
    expect(heldFor(step({ actions: [send(400)] }), 300, {})).toBeNull();
    expect(heldFor(step({}), 99_999, {})).toBe(60_000);
  });

  it('a packet that comes to a step goes before the rest and leaves the pause', () => {
    const own = step({ actions: [beat], holdMs: 2000 });
    const next = retimedStep(own, withTrips(own, [send()], MOTIONS));
    expect(next.actions).toEqual([send(), beat]);
    expect(split(next)).toEqual([900, 2000]);
  });

  it('says whether something is left without the packet', () => {
    expect(standsAlone({ actions: [send()] }, {})).toBe(false);
    expect([step({ actions: [send()] }), { label: 'x' }, { actions: [send(), beat] }, { actions: [send(400, { then: [beat] })] }].every((own) => standsAlone(own, MOTIONS))).toBe(true);
  });

  it('makes the others last the same, and where nothing travels only the pause', () => {
    const steps = [step({}), step({ actions: [send(400)], holdMs: 1000 }), step({ actions: [send()] }), step({ actions: [send(400)], holdMs: 1000 })];
    const out = steps.map((own, i) => {
      const change = evened(steps, 1, MOTIONS).find(({ at }) => at === i);
      return change ? retimedStep(own, change.times) : own;
    });
    expect(out.map(split)).toEqual([[0, 600], [400, 600], [400, 600], [400, 600]]);
    expect(evened(steps, 1, MOTIONS).map(({ at }) => at)).toEqual([0, 2]);
  });
});
