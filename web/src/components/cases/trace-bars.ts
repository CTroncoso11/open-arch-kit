import { uiLang } from 'oak-format/engine/i18n/lang.js';
import { spansOf } from 'oak-format/engine/model/data/trace.js';
import { LATENCY_MAX_MS } from 'oak-format/engine/model/data/trace-rules.js';
import type { Trace } from 'oak-format/engine/model/data/types.js';
import { walkCalls, type PlacedCall } from './trace-tree';

/* The bars of a trace: each call starts when the one that it waits for has arrived. The numbers are those of the engine. */

export interface CallRow extends PlacedCall {
  key: string;
  startMs: number;
  ms: number;
  /** It makes the total: the answer is not sooner unless this one is. */
  decides: boolean;
}

export interface Bars {
  rows: CallRow[];
  totalMs: number;
  /** How many connections have no time yet. */
  missing: number;
}

export const keyOf = (path: readonly number[]): string => path.join('.');

export function barsOf(trace: Trace, latency: (from: string, to: string) => number | undefined): Bars {
  const { spans, totalMs, missing } = spansOf(trace, latency);
  const ends = new Map<string, number>();
  const rows = walkCalls(trace.calls).map(({ call, path }, i): CallRow => {
    const { own: ms = 0, decides = false } = spans[i] ?? {};
    const key = keyOf(path);
    const startMs = ends.get(keyOf(path.slice(0, -1))) ?? 0;
    ends.set(key, startMs + ms);
    return { call, path, key, startMs, ms, decides };
  });
  return { rows, totalMs, missing: missing.length };
}

export const inMs = (ms: number): string => (Math.round(ms * 100) / 100).toLocaleString(uiLang());

/** What is left until the limit; less than 0 over it. */
export const marginOf = (totalMs: number, limitMs: number | undefined): number | undefined => (limitMs === undefined ? undefined : limitMs - totalMs);

/** The time that the whole width shows, with room to pull the last bar longer. */
export const widthMs = (totalMs: number, limitMs = 0): number => Math.max(totalMs * 1.18, limitMs * 1.08) || 100;

export const STEP_MS = 5;
const inRange = (ms: number): number => Math.min(LATENCY_MAX_MS, Math.max(0, ms));
export const pulledMs = (fromMs: number, byMs: number): number => inRange(Math.round((fromMs + byMs) / STEP_MS) * STEP_MS);

/** A long press goes faster the longer it lasts, so a second is not two hundred steps away. */
export function hurriedMs(now: number, next: number, turn: number): number {
  const step = turn < 12 ? STEP_MS : turn < 30 ? 25 : 100;
  const side = Math.sign(next - now);
  return step === STEP_MS ? next : inRange((side > 0 ? Math.floor(now / step) + 1 : Math.ceil(now / step) - 1) * step);
}
