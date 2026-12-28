import { describe, expect, it } from 'vitest';
import { encodeSample, MESSAGE_CURSOR, pace, pointMessage, readCursorMessage, readSamples, samplesMessage, viewMessage, type CursorSample } from './cursors.js';

const sample = (over: Partial<CursorSample> = {}): CursorSample => ({ client: 4_000_000_000, state: 'move', t: 123_456, x: -12.3, y: 4567.8, ...over });

describe('cursor messages', () => {
  it('a pointer and a view come back as they were, to a tenth', () => {
    expect(readCursorMessage(pointMessage(sample({ x: 1.26 })).subarray(1))).toEqual({ kind: 'point', sample: sample({ x: 1.3 }) });
    expect(readCursorMessage(viewMessage({ x: -5, y: 0, w: 800, h: 600 }).subarray(1))).toEqual({ kind: 'view', view: { x: -5, y: 0, w: 800, h: 600 } });
  });

  it('joins samples in one message of a few bytes each', () => {
    const all = [sample(), sample({ client: 9, state: 'rest', x: 0, y: -0.4 }), sample({ state: 'gone' })];
    const message = samplesMessage(all.map(encodeSample));
    expect(message[0]).toBe(MESSAGE_CURSOR);
    expect(message.length).toBeLessThan(all.length * 16);
    expect(readSamples(message.subarray(1))).toEqual(all);
  });

  it('refuses what does not decode', () => {
    for (const bad of [[], [7], [0, 1], [1], [1, 0, 0, 1], [0, 1, 0, 5], [0, 1, 0, 5, 3], [0, 1, 9, 0, 0, 0], [1, 0, 0, 65, 0]]) expect(() => readCursorMessage(new Uint8Array(bad))).toThrow();
    expect(() => readCursorMessage(Uint8Array.from([0, 1, 0, 5, 0xbf, 0xff, 0xff, 0xff, 0xff, 0x7f, 0]))).toThrow();
  });

  it('refuses numbers padded until they overflow, which could not be written again', () => {
    const padded = [...Array.from({ length: 160 }, () => 0x80), 1];
    for (const bad of [[0, 1, 0, ...padded, 0, 0], [0, ...padded, 0, 0, 0, 0], [0, 1, 0, 5, ...padded, 0], [1, ...padded, 0, 1, 1]]) expect(() => readCursorMessage(Uint8Array.from(bad))).toThrow();
  });

  it('waits longer the more people there are, within its bounds', () => {
    expect([2, 20, 500].map((n) => pace(n, 33, 100))).toEqual([33, 60, 100]);
  });
});
