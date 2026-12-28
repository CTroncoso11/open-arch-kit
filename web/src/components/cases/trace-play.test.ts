import { describe, expect, it } from 'vitest';
import type { Trace } from 'oak-format/engine/model/data/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { stepsProblems } from 'oak-format/engine/model/scene/rules.js';
import { barsOf } from './trace-bars';
import { PLAY_PACKET, tracePlay, withTracePlay, type TracePlay } from './trace-play';
import { connectionOf, connectionsIn, latencyIn } from './trace-tree';

const DOC: JsonObject = {
  type: 'architecture',
  packets: { pedido: { label: 'Pedido' } },
  edges: [
    { from: 'cli', to: 'api', latencyMs: 50 },
    { from: 'api', to: 'pago', latencyMs: 150 },
    { from: 'api', to: 'mail', latencyMs: 75 },
    { from: 'api', to: 'log' },
  ],
};
const TRACE: Trace = { title: 'Pedido', calls: [{ from: 'cli', to: 'api', calls: [{ from: 'api', to: 'pago' }, { from: 'api', to: 'mail' }, { from: 'api', to: 'log' }] }] };

function playOf(trace: Trace): TracePlay {
  const connections = connectionsIn(DOC);
  const { rows, totalMs } = barsOf(trace, latencyIn(DOC, connections));
  return tracePlay(rows, totalMs, (from, to) => connectionOf(connections, from, to));
}

describe('a trace that plays', () => {
  it('sends one packet for each call with a time, in proportion', () => {
    const { actions, lastsMs } = playOf(TRACE);
    expect(lastsMs).toBeGreaterThanOrEqual(3000);
    expect(lastsMs).toBeLessThanOrEqual(6000);
    expect(actions.map(({ path }) => path)).toEqual([['cli', 'api'], ['api', 'pago'], ['api', 'mail']]);
    const at = actions.map(({ delayMs = 0, overMs = 0 }) => [delayMs / lastsMs, (delayMs + overMs) / lastsMs]);
    expect(at).toEqual([[0, 0.25], [0.25, 1], [0.25, 0.625]].map((pair) => pair.map((n) => expect.closeTo(n, 2))));
  });

  it('a very short call is still seen, and nothing goes past the end', () => {
    const { actions, lastsMs } = tracePlay(barsOf({ title: 'x', calls: [{ from: 'a', to: 'b', calls: [{ from: 'b', to: 'c' }] }] }, (from) => (from === 'a' ? 1000 : 1)).rows, 1001, (from, to) => ({ index: 0, from, to }));
    const [, short] = actions;
    expect(short?.overMs).toBeGreaterThan(100);
    expect((short?.delayMs ?? 0) + (short?.overMs ?? 0)).toBeLessThanOrEqual(lastsMs);
  });

  it('is the only step of the drawing that plays, and the diagram stays as it was', () => {
    const before = structuredClone(DOC);
    const { packets, animate } = withTracePlay(DOC, playOf(TRACE));
    expect(DOC).toEqual(before);
    expect(Object.keys(Object(packets))).toEqual(['pedido', PLAY_PACKET]);
    const { steps, loop } = Object(animate);
    expect(loop).toBe(false);
    expect(steps).toHaveLength(1);
    expect(stepsProblems(steps)).toEqual([]);
  });

  it('has nothing to play without times', () => {
    expect(playOf({ title: 'x', calls: [{ from: 'api', to: 'log' }] }).actions).toEqual([]);
  });
});
