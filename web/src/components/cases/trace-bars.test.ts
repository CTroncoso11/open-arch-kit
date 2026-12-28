import { describe, expect, it } from 'vitest';
import { spansOf } from 'oak-format/engine/model/data/trace.js';
import { LATENCY_MAX_MS } from 'oak-format/engine/model/data/trace-rules.js';
import type { Trace } from 'oak-format/engine/model/data/types.js';
import { barsOf, hurriedMs, marginOf, pulledMs, widthMs } from './trace-bars';

const TIMES: Readonly<Record<string, number>> = { 'cli api': 40, 'api stock': 65, 'api pago': 120, 'api mail': 90 };
const latency = (from: string, to: string): number | undefined => TIMES[`${from} ${to}`];
const TRACE: Trace = { title: 'Pedido', limitMs: 250, calls: [{ from: 'cli', to: 'api', calls: [{ from: 'api', to: 'stock', calls: [{ from: 'api', to: 'pago' }, { from: 'api', to: 'mail' }] }] }] };

describe('the bars of a trace', () => {
  it('each call starts when the one that it waits for ends, and the last end is the total of the engine', () => {
    const { rows, totalMs, missing } = barsOf(TRACE, latency);
    expect(rows.map(({ key, startMs, ms, decides }) => [key, startMs, ms, decides])).toEqual([
      ['0', 0, 40, true],
      ['0.0', 40, 65, true],
      ['0.0.0', 105, 120, true],
      ['0.0.1', 105, 90, false],
    ]);
    expect(totalMs).toBe(225);
    expect(totalMs).toBe(spansOf(TRACE, latency).totalMs);
    expect(Math.max(...rows.map(({ startMs, ms }) => startMs + ms))).toBe(totalMs);
    expect(missing).toBe(0);
  });

  it('a connection without a time takes nothing and is counted', () => {
    const { totalMs, missing } = barsOf(TRACE, (from, to) => (to === 'pago' ? undefined : latency(from, to)));
    expect([totalMs, missing]).toEqual([195, 1]);
  });

  it('says what is left and what is over', () => {
    expect(marginOf(185, 250)).toBe(65);
    expect(marginOf(275, 250)).toBe(-25);
    expect(marginOf(275, undefined)).toBeUndefined();
  });

  it('always has room after the last bar', () => {
    expect(widthMs(0)).toBe(100);
    expect(widthMs(200)).toBeGreaterThan(200);
    expect(widthMs(100, 250)).toBeCloseTo(270);
  });

  it('pulls a bar by steps of 5 ms, inside what a connection takes', () => {
    expect(pulledMs(40, 11)).toBe(50);
    expect(pulledMs(42, 0)).toBe(40);
    expect(pulledMs(40, -90)).toBe(0);
    expect(pulledMs(0, LATENCY_MAX_MS * 2)).toBe(LATENCY_MAX_MS);
  });

  it('a long press goes faster and stays on round numbers', () => {
    expect(hurriedMs(40, 45, 0)).toBe(45);
    expect(hurriedMs(115, 120, 20)).toBe(125);
    expect(hurriedMs(125, 120, 20)).toBe(100);
    expect(hurriedMs(250, 255, 40)).toBe(300);
    expect(hurriedMs(50, 45, 40)).toBe(0);
  });
});
