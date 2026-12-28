import { describe, expect, it } from 'vitest';
import { FRAMES_MAX } from 'oak-format/engine/model/limits.js';
import { FRAME_KEYS } from 'oak-format/engine/model/look/animated.js';
import type { MotionFrame } from 'oak-format/engine/model/scene/data.js';
import { motionProblems } from 'oak-format/engine/model/scene/rules.js';
import { addFrame, moveFrame, removeFrame, setInFrame, stepFrame, usedKeys, valueAt } from './frames';

const PULSE: readonly MotionFrame[] = [
  { at: 0, scale: 1, fill: '#ffffff' },
  { at: 50, scale: 1.2, ease: 'out' },
  { at: 100, scale: 1, fill: '#ff0000' },
];
const places = (frames: readonly MotionFrame[] | undefined): number[] | undefined => frames?.map(({ at }) => at);
const isRight = (frames: readonly MotionFrame[]): boolean => motionProblems('x', { durationMs: 600, frames }).length === 0;

describe('the points of an animation', () => {
  it('knows which properties change, in the usual order', () => {
    expect(usedKeys(PULSE)).toEqual(['scale', 'fill']);
    expect(usedKeys([{ at: 0 }])).toEqual([]);
  });

  it('says what a property is worth between two points', () => {
    expect(valueAt(PULSE, 'scale', 25)).toBe(1.1);
    expect(valueAt(PULSE, 'scale', 50)).toBe(1.2);
    expect(valueAt(PULSE, 'fill', 40)).toBe('#ffffff');
    expect(valueAt([{ at: 20, x: 8 }], 'x', 90)).toBe(8);
  });

  it('starts every property from a value that the file accepts', () => {
    for (const key of FRAME_KEYS) expect(motionProblems('x', { durationMs: 600, frames: [{ at: 0, [key]: valueAt([], key, 0) }] }), key).toEqual([]);
  });

  it('changes and takes out one field of one point', () => {
    expect(setInFrame(PULSE, 1, 'scale', 2)[1]).toEqual({ at: 50, scale: 2, ease: 'out' });
    expect(setInFrame(PULSE, 1, 'ease', undefined)[1]).toEqual({ at: 50, scale: 1.2 });
    expect(setInFrame(PULSE, 1, 'scale', undefined)[1]).toEqual({ at: 50, ease: 'out' });
    expect(PULSE[1]).toEqual({ at: 50, scale: 1.2, ease: 'out' });
  });

  it('moves a point past the others, and never onto one', () => {
    const moved = moveFrame(PULSE, 0, 70);
    expect(places(moved?.frames)).toEqual([50, 70, 100]);
    expect(moved?.index).toBe(1);
    expect(moveFrame(PULSE, 0, 50)).toBeUndefined();
    expect(places(moveFrame(PULSE, 1, 900)?.frames)).toBeUndefined();
    expect(places(moveFrame(PULSE.slice(0, 2), 1, 900)?.frames)).toEqual([0, 100]);
    expect(moveFrame(PULSE, 1, Number.NaN)).toBeUndefined();
  });

  it('steps over the places that are taken', () => {
    const close = [{ at: 10 }, { at: 11 }, { at: 12 }];
    expect(places(stepFrame(close, 0, 1)?.frames)).toEqual([11, 12, 13]);
    expect(stepFrame(close, 0, 1)?.index).toBe(2);
    expect(stepFrame([{ at: 0 }], 0, -1)).toBeUndefined();
  });

  it('adds a point after another one with what the piece looks like there', () => {
    const added = addFrame(PULSE, 0);
    expect(added?.index).toBe(1);
    expect(added?.frames[1]).toEqual({ at: 25, scale: 1.1, fill: '#ffffff' });
    expect(isRight(added?.frames ?? [])).toBe(true);
    expect(places(addFrame([{ at: 30 }], 0)?.frames)).toEqual([30, 100]);
    expect(places(addFrame(PULSE, 2)?.frames)).toEqual([0, 50, 75, 100]);
    expect(places(addFrame([{ at: 100 }], 0)?.frames)).toEqual([50, 100]);
    expect(places(addFrame([{ at: 10 }, { at: 11 }], 0)?.frames)).toEqual([10, 10.5, 11]);
  });

  it('does not add more points than a file takes, nor takes out the last one', () => {
    const full = Array.from({ length: FRAMES_MAX }, (_, i) => ({ at: i }));
    expect(addFrame(full, 0)).toBeUndefined();
    expect(removeFrame([{ at: 0 }], 0)).toBeUndefined();
    expect(removeFrame(PULSE, 2)).toMatchObject({ index: 1 });
    expect(places(removeFrame(PULSE, 1)?.frames)).toEqual([0, 100]);
  });
});
