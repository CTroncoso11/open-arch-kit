import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { ruler, type Defined } from './bars';
import type { Round } from './round';
import { tripsOf } from './step-times';

/* The steps in a row: each one is as wide as its time, but never too narrow for a finger. */

export const PX_PER_MS = 0.08;
export const LEAST_PX = 36;

export interface Segment {
  startMs: number;
  holdMs: number;
  x: number;
  widthPx: number;
  /** How much of its width its packet takes to arrive; 0 when nothing travels. */
  travelPx: number;
}

export function segmentsOf(round: Pick<Round, 'steps'>, steps: readonly AnimateStep[], defined: Defined): Segment[] {
  let x = 0;
  return round.steps.map((shown, i) => {
    const { startMs, holdMs, actions: times = [] } = shown;
    const widthPx = Math.max(LEAST_PX, holdMs * PX_PER_MS);
    const own = steps[i];
    const trips = own ? tripsOf(own, defined).map((trip) => own.actions?.indexOf(trip)) : [];
    const arriveMs = Math.max(startMs, ...times.filter(({ path: [at], path }) => path.length === 1 && trips.includes(at)).map(({ endMs }) => endMs));
    const segment = { startMs, holdMs, x, widthPx, travelPx: holdMs > 0 ? ((arriveMs - startMs) / holdMs) * widthPx : 0 };
    x += widthPx;
    return segment;
  });
}

/** The gap to the next segment, and what lies around the number and the time. */
const AROUND_PX = 25;
const DIGIT_PX = 8.5;
const LETTER_PX = 7.3;

/** The time as it fits whole beside the number of a segment: with its unit, else without it, else not at all. */
export function timeIn(widthPx: number, n: number, time: string): string | undefined {
  const roomPx = widthPx - AROUND_PX - String(n).length * DIGIT_PX;
  return [`${time} s`, time].find(({ length }) => length * LETTER_PX <= roomPx);
}

/** Which step is seen at an instant; the last one until the end. */
export const segmentAt = (segments: readonly Pick<Segment, 'startMs'>[], ms: number): number => segments.findLastIndex(({ startMs }) => ms >= startMs);

/** Where an instant falls: time goes faster in the steps that were made wider. */
export function xAt(segments: readonly Segment[], ms: number): number {
  const at = segments[segmentAt(segments, ms)];
  return at ? at.x + (at.holdMs > 0 ? Math.min(1, (ms - at.startMs) / at.holdMs) : 0) * at.widthPx : 0;
}

export const marksOf = (segments: readonly Segment[], totalMs: number): { ms: number; x: number }[] => ruler(totalMs, PX_PER_MS).map((ms) => ({ ms, x: xAt(segments, ms) }));
