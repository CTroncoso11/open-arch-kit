import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { FINE_MS, LONGEST_MS, lengthOf, lengthOfAll, lengthOfStep, overOf, usualOver, type Defined } from './bars';

/* The two times of a step that a person changes: how long its packet travels, and how long it stays after that. */

/** The times go up and down by this, and no step without actions is shorter. */
export const TURN_MS = 100;

export type Send = Extract<Action, { do: 'send' }>;

const isTrip = (first: Send, action: Action, defined: Defined): action is Send =>
  action.do === 'send' && (action.delayMs ?? 0) === (first.delayMs ?? 0) && overOf(action, defined) === overOf(first, defined);

/** The packets that bring a step: its first `send`, and those that leave and arrive with it. */
export function tripsOf({ actions = [] }: AnimateStep, defined: Defined): Send[] {
  const first = actions.find((action): action is Send => action.do === 'send');
  return first ? actions.filter((action): action is Send => isTrip(first, action, defined)) : [];
}

export interface StepSplit {
  /** 0 when nothing travels. */
  travelMs: number;
  /** When the packet is there: after its `delay` and all its repetitions. */
  arriveMs: number;
  pauseMs: number;
  /** The other actions of the step need this long after the packet arrives. */
  leastPauseMs: number;
}

export function splitOf(step: AnimateStep, defined: Defined): StepSplit {
  const { actions = [] } = step;
  const trips = tripsOf(step, defined);
  const arriveMs = Math.max(0, ...trips.map((trip) => lengthOf(trip, defined)));
  return {
    travelMs: trips[0] ? overOf(trips[0], defined) : 0,
    arriveMs,
    pauseMs: lengthOfStep(step, defined) - arriveMs,
    leastPauseMs: actions.length === 0 ? TURN_MS : lengthOfAll(actions, defined) - arriveMs,
  };
}

/** What `hold` a step needs to last `ms`: `null` when it is what it takes by itself, and never less than its actions. */
export function heldFor(step: AnimateStep, ms: number, defined: Defined): number | null {
  const holdMs = Math.min(LONGEST_MS, Math.max(FINE_MS, Math.round(ms)));
  const usual = lengthOfStep({ ...step, holdMs: undefined }, defined);
  return holdMs === usual || ((step.actions ?? []).length > 0 && holdMs < usual) ? null : holdMs;
}

/** What is written in a step to change its times. */
export type StepTimes = { holdMs: number | null; actions?: Action[] };

export function retimedStep(step: AnimateStep, { holdMs, actions }: StepTimes): AnimateStep {
  const { holdMs: _before, ...rest } = step;
  return { ...rest, ...(holdMs === null ? {} : { holdMs }), ...(actions ? { actions } : {}) };
}

export function withPause(step: AnimateStep, pauseMs: number, defined: Defined): StepTimes {
  const { arriveMs, leastPauseMs } = splitOf(step, defined);
  return { holdMs: heldFor(step, arriveMs + Math.max(leastPauseMs, pauseMs), defined) };
}

/** The step with other actions, and as much pause as it had. */
function keepingPause(step: AnimateStep, actions: Action[], defined: Defined): StepTimes {
  return { ...withPause({ ...step, actions }, splitOf(step, defined).pauseMs, defined), actions };
}

/** A trip of 0 takes the packet out, and what waited for it starts with the step. */
export function withTravel(step: AnimateStep, travelMs: number, defined: Defined): StepTimes {
  const trips = new Set<Action>(tripsOf(step, defined));
  const actions = (step.actions ?? []).flatMap((action): Action[] => {
    if (!trips.has(action)) return [action];
    if (travelMs <= 0) return action.then ?? [];
    const { overMs: _before, ...rest } = action;
    return [travelMs === usualOver(action, defined) ? rest : { ...rest, overMs: travelMs }];
  });
  return keepingPause(step, actions, defined);
}

/** The step with packets that bring it, before what it already does. */
export const withTrips = (step: AnimateStep, trips: readonly Action[], defined: Defined): StepTimes => keepingPause(step, [...trips, ...(step.actions ?? [])], defined);

/** Whether the step is still something without its packet: an empty one cannot be written. */
export function standsAlone(step: AnimateStep, defined: Defined): boolean {
  const trips = tripsOf(step, defined);
  return (step.ids ?? []).length > 0 || Boolean(step.label) || (step.actions ?? []).length > trips.length || trips.some(({ then = [] }) => then.length > 0);
}

/** What every other step needs to last like the one of `at`. A step where nothing travels only takes its pause. */
export function evened(steps: readonly AnimateStep[], at: number, defined: Defined): { at: number; times: StepTimes }[] {
  const model = steps[at];
  if (!model) return [];
  const { travelMs, pauseMs } = splitOf(model, defined);
  return steps.flatMap((step, i) => {
    if (i === at) return [];
    const { travelMs: own } = splitOf(step, defined);
    const travel = travelMs > 0 && own > 0 && own !== travelMs ? withTravel(step, travelMs, defined) : undefined;
    const times = { ...travel, ...withPause(travel ? retimedStep(step, travel) : step, pauseMs, defined) };
    return !travel && (times.holdMs ?? undefined) === step.holdMs ? [] : [{ at: i, times }];
  });
}
