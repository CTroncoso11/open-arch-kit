// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { momentAt } from './usePreview';

const TIMELINE = { totalMs: 3000, loop: false, steps: [{ startMs: 0, holdMs: 1000 }, { startMs: 1000, holdMs: 2000 }] };

describe('where the preview is', () => {
  it('goes with the clock, stays a moment at the end and is over', () => {
    expect(momentAt(TIMELINE, 1500, true)).toEqual({ atMs: 1500, step: 1, isOver: false });
    expect(momentAt(TIMELINE, 3500, true)).toEqual({ atMs: 3000, step: 1, isOver: false });
    expect(momentAt(TIMELINE, 9000, true).isOver).toBe(true);
  });

  it('jumps from the end of a step to the next one with less motion', () => {
    expect(momentAt(TIMELINE, 0, false)).toEqual({ atMs: 999, step: 0, isOver: false });
    expect(momentAt(TIMELINE, 1700, false).atMs).toBe(999);
    expect(momentAt(TIMELINE, 1900, false)).toEqual({ atMs: 2999, step: 1, isOver: false });
    expect(momentAt(TIMELINE, 3700, false).isOver).toBe(true);
  });
});
