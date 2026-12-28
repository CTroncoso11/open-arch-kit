import { describe, expect, it } from 'vitest';
import { AGENT_GESTURE_FRAMES, framesFor } from './gesture-agent.js';
import { GestureFrameSchema } from './gesture.js';
import type { Box } from 'oak-format/engine/render/boxes.js';

const box = (x: number, y: number): Box => ({ x, y, w: 10, h: 10 });

describe('framesFor', () => {
  const before = { a: box(0, 0), b: box(5, 5), c: box(1, 1) };
  const after = { a: box(60, 30), b: box(5, 5), c: box(1, 1) };

  it('shifts the moved nodes a bit more every frame and commits on the last one', () => {
    const frames = framesFor(before, after, ['a', 'b'], { page: 'p', seq: 10 });
    expect(frames).toHaveLength(AGENT_GESTURE_FRAMES);
    expect(frames.map((f) => f.seq)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(frames.map((f) => f.end)).toEqual([undefined, undefined, undefined, undefined, undefined, 'commit']);
    expect(frames[0]).toMatchObject({ page: 'p', kind: 'drag', sets: [{ attr: 'transform', value: 'translate(10 5)', add: true, at: [['id', 'oak-node', 'a']] }] });
    expect(frames.at(-1)?.sets[0]?.value).toBe('translate(60 30)');
    for (const f of frames) expect(GestureFrameSchema.safeParse(f).success).toBe(true);
  });

  it('ignores nodes that did not move, are missing or repeat', () => {
    expect(framesFor(before, after, ['b', 'zz'])).toEqual([]);
    expect(framesFor(before, after, ['a', 'a'])[0]?.sets).toHaveLength(1);
  });
});
