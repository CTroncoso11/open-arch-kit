import type { SendAction } from 'oak-format/engine/model/scene/data.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import type { CallRow } from './trace-bars';
import type { Connection } from './trace-tree';

/* A trace as the only step of a scene: one packet for each call, in proportion to the times. It is made to be seen, and never written. */

export const PLAY_PACKET = 'llamada-de-la-medicion';
const EMBER = '#ed5119';
const PLAY_MIN_MS = 3000;
const PLAY_MAX_MS = 6000;
/** What each call in a row adds, so a long way is not a race. */
const EACH_MS = 1100;
/** Less than this is not seen as a movement. */
const SEEN_MS = 140;

export interface TracePlay {
  actions: SendAction[];
  lastsMs: number;
}

const levelsOf = (rows: readonly CallRow[]): number => Math.max(0, ...rows.map(({ path }) => path.length));

/** `wayOf` gives the connection that a call goes by; a call without one, or without a time, sends nothing. */
export function tracePlay(rows: readonly CallRow[], totalMs: number, wayOf: (from: string, to: string) => Connection | undefined): TracePlay {
  const lastsMs = Math.min(PLAY_MAX_MS, Math.max(PLAY_MIN_MS, levelsOf(rows) * EACH_MS));
  const share = totalMs > 0 ? lastsMs / totalMs : 0;
  const actions = rows.flatMap(({ call, startMs, ms }): SendAction[] => {
    const way = ms > 0 ? wayOf(call.from, call.to) : undefined;
    if (!way) return [];
    const overMs = Math.max(SEEN_MS, Math.round(ms * share));
    return [{ do: 'send', packet: PLAY_PACKET, path: [way.from, way.to], delayMs: Math.min(lastsMs - overMs, Math.round(startMs * share)), overMs, ease: 'linear' }];
  });
  return { actions, lastsMs };
}

/** The diagram with the trace as its animation. */
export const withTracePlay = (diagram: JsonObject, { actions, lastsMs }: TracePlay): JsonObject => ({
  ...diagram,
  packets: { ...(isObject(diagram.packets) ? diagram.packets : {}), [PLAY_PACKET]: { color: EMBER, size: 16 } },
  animate: { preset: 'scene', loop: false, steps: [{ holdMs: lastsMs, actions: actions.map((action) => ({ ...action })) }] },
});
