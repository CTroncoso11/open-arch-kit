import { MOTION_MIN_MS, SCENE_MAX_MS } from 'oak-format/engine/model/limits.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { actionMs, actionsMs, overMsOf, stepMs } from 'oak-format/engine/scene/timing.js';
import type { SceneActionTime } from 'oak-format/engine/scene/types.js';

/* The bars of the timeline: from the time that a person sees to the `delay` and the `over` of an action, and back. */

/** What gives its length to an action that does not say it. */
export type Defined = Pick<Definitions, 'motions' | 'transitions' | 'effects'>;

/** An action to count its time: a `run` lasts what its effect lasts, and nothing in the action says it. */
function counted(action: Action, defined: Defined): Action {
  const then = action.then && { then: action.then.map((next) => counted(next, defined)) };
  if (action.do !== 'run') return { ...action, ...then };
  const { effects = {}, motions, transitions } = defined;
  const actions = Object.hasOwn(effects, action.effect) ? effects[action.effect]?.actions : undefined;
  return { do: 'set', on: action.on, overMs: actionsMs(actions, motions, transitions), ...(action.delayMs === undefined ? {} : { delayMs: action.delayMs }), ...then };
}

export const lengthOf = (action: Action, defined: Defined): number => actionMs(counted(action, defined), defined.motions, defined.transitions);
export const lengthOfAll = (actions: readonly Action[], defined: Defined): number => actionsMs(actions.map((action) => counted(action, defined)), defined.motions, defined.transitions);
export const lengthOfStep = (step: AnimateStep, defined: Defined): number => stepMs(step.actions ? { ...step, actions: step.actions.map((action) => counted(action, defined)) } : step, defined.motions, defined.transitions);
export const overOf = (action: Action, defined: Defined): number => overMsOf(counted(action, defined), defined.motions, defined.transitions);

/** Times go in hundredths of a second, and with the magnet in twentieths. */
export const FINE_MS = 10;
export const GRID_MS = 50;
export const LONGEST_MS = SCENE_MAX_MS;

export interface Bar {
  startMs: number;
  /** Where its `delay` ends and it begins to do something. */
  bodyMs: number;
  endMs: number;
  /** Milliseconds on screen for each one of the file: a total time makes all of it longer or shorter. */
  scale: number;
}

export function barOf(action: Action, { startMs, endMs }: Pick<SceneActionTime, 'startMs' | 'endMs'>, defined: Defined): Bar {
  const own = lengthOf(action, defined);
  const scale = own > 0 && endMs > startMs ? (endMs - startMs) / own : 1;
  return { startMs, bodyMs: startMs + (action.delayMs ?? 0) * scale, endMs, scale };
}

export type TimingKey = 'delayMs' | 'overMs';
/** `null` leaves the usual value, which is never written. */
export type Timing = Partial<Record<TimingKey, number | null>>;

export const usualOver = (action: Action, defined: Defined): number => overOf({ ...action, overMs: undefined }, defined);
/** The shortest `over` of each kind: a trip needs some time to be seen, and what only changes can do it at once. */
const shortest = (action: Action): number => (action.do === 'send' ? GRID_MS : action.do === 'play' ? MOTION_MIN_MS : 0);
const within = (ms: number, min: number): number => Math.min(LONGEST_MS, Math.max(min, Math.round(ms)));

/** What an action needs for its bar to begin at `bodyMs`. */
export function movedTo(bar: Bar, bodyMs: number): Timing {
  const delayMs = within((bodyMs - bar.startMs) / bar.scale, 0);
  return { delayMs: delayMs === 0 ? null : delayMs };
}

/** What an action needs for its bar to end at `endMs`: every repetition takes its part. */
export function endingAt(action: Action, bar: Bar, endMs: number, defined: Defined): Timing {
  // A change at once has no length to pull, and that of an effect is in the effect.
  if (action.do === 'run' || (action.do === 'camera' && action.cut)) return {};
  const times = action.do === 'play' ? (action.times ?? 1) : 1;
  const overMs = within(overOf(action, defined) + (endMs - bar.endMs) / bar.scale / times, shortest(action));
  return { overMs: overMs === usualOver(action, defined) ? null : overMs };
}

/** The action with other times, as it is before it is written. */
export function retimed(action: Action, timing: Timing): Action {
  const out: Action = { ...action };
  for (const key of ['delayMs', 'overMs'] as const) {
    const value = timing[key];
    if (value === null) delete out[key];
    else if (value !== undefined) out[key] = value;
  }
  return out;
}

/** Whether a gesture ends where it began. */
export const isSameTiming = (action: Action, timing: Timing): boolean => (['delayMs', 'overMs'] as const).every((key) => timing[key] === undefined || (timing[key] ?? undefined) === (action[key] ?? undefined));

/** The nearest magnet within reach, else the nearest line of the grid. */
export function snapped(ms: number, magnets: readonly number[], reachMs: number, grid = GRID_MS): number {
  const near = magnets.reduce<number | undefined>((best, at) => (Math.abs(at - ms) <= reachMs && (best === undefined || Math.abs(at - ms) < Math.abs(best - ms)) ? at : best), undefined);
  return near ?? Math.round(ms / grid) * grid;
}

/** Marks of the ruler: the first step of time whose labels do not touch. */
const STEPS_MS = [100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000];
const LABEL_PX = 44;

export function ruler(totalMs: number, pxPerMs: number): number[] {
  const every = STEPS_MS.find((ms) => ms * pxPerMs >= LABEL_PX) ?? 60_000;
  return Array.from({ length: Math.floor(totalMs / every) + 1 }, (_, i) => i * every);
}

export const inSeconds = (ms: number): string => String(Math.round(ms / 10) / 100);
/** With two decimals always, so a clock that runs does not move: `1,20`. */
export const readClock = (ms: number): string => (ms / 1000).toLocaleString(uiLang(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** The same as a person of this language reads it: `1,2`. */
export const readSeconds = (ms: number): string => (Math.round(ms / 10) / 100).toLocaleString(uiLang());
