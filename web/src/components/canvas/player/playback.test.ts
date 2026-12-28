import { describe, expect, it } from 'vitest';
import { Playback, stepAt } from './playback';

/** An animation as a browser moves it: `pass` is the time that goes by. */
class FakeAnimation {
  currentTime: number | null = 0;
  running = true;
  /** How long it lasts when it has an end: the browser takes a finished one back to its start when it is told to play. */
  readonly end: number | undefined;
  constructor(end?: number) {
    this.end = end;
  }
  play(): void {
    this.running = true;
    if (this.end !== undefined && (this.currentTime ?? 0) >= this.end) this.currentTime = 0;
  }
  pause(): void {
    this.running = false;
  }
  pass(ms: number): void {
    if (this.running) this.currentTime = (this.currentTime ?? 0) + ms;
  }
}

const STEPS = [{ startMs: 0, holdMs: 1000 }, { startMs: 1000, holdMs: 2000 }];
const open = (loop = true, ends: readonly (number | undefined)[] = [undefined, undefined]) => {
  const animations = ends.map((end) => new FakeAnimation(end));
  const playback = new Playback({ getAnimations: () => animations }, { totalMs: 3000, loop, steps: STEPS });
  const pass = (ms: number): void => animations.forEach((a) => a.pass(ms));
  return { playback, animations, pass };
};

describe('Playback', () => {
  it('moves every animation to one time and leaves them as they were, playing or still', () => {
    const { playback, animations, pass } = open();
    playback.seek(1200);
    expect(animations.map((a) => [a.currentTime, a.running])).toEqual([[1200, true], [1200, true]]);
    playback.pause();
    pass(500);
    playback.seek(400);
    expect(animations.map((a) => [a.currentTime, a.running])).toEqual([[400, false], [400, false]]);
    expect(playback.now).toBe(400);
    playback.play();
    pass(100);
    expect(playback.now).toBe(500);
  });

  it('counts the time inside the round when it repeats, and never leaves it', () => {
    const { playback, pass } = open();
    pass(7000);
    expect(playback.now).toBe(1000);
    playback.pause();
    playback.seek(99_999);
    expect(playback.now).toBe(2999);
    playback.seek(-5);
    expect(playback.now).toBe(0);
  });

  it('stops at the end of a round that plays once, and starts again from there', () => {
    const { playback, animations, pass } = open(false, [3000, 3000]);
    pass(3500);
    expect(playback.tick()).toBe(3000);
    expect(playback.playing).toBe(false);
    playback.play();
    expect(playback.now).toBe(0);
    expect(animations.every((a) => a.running)).toBe(true);
  });

  it('keeps an animation that ended before the others at its end when it plays again', () => {
    const { playback, animations } = open(false, [3000, 500]);
    playback.pause();
    playback.seek(1500);
    playback.play();
    expect(animations.map((a) => a.currentTime)).toEqual([1500, 1500]);
  });

  it.each([
    [0, 0, 1000],
    [1, 1000, 3000],
  ])('plays only step %i, also the last one of a round that repeats', (step, startMs, endMs) => {
    const { playback, pass } = open();
    playback.only(step);
    expect(playback.now).toBe(startMs);
    pass(endMs - startMs - 10);
    playback.tick();
    expect(playback.playing).toBe(true);
    pass(50);
    playback.tick();
    expect(playback.playing).toBe(false);
    expect(playback.now).toBe(endMs - 1);
  });

  it('ends a round that plays one time as its files do, when the last packet is not seen any more', () => {
    const { playback, animations, pass } = open(false, [4000, 4000]);
    const times = (): (number | null)[] => animations.map((a) => a.currentTime);
    pass(3500);
    expect([playback.tick(), playback.playing, times()]).toEqual([3000, false, [3001, 3001]]);
    playback.seek(3000);
    expect([playback.now, times()]).toEqual([3000, [3001, 3001]]);
    playback.only(1);
    pass(2010);
    expect([playback.tick(), playback.playing, times()]).toEqual([3000, false, [3001, 3001]]);
    playback.only(0);
    pass(1010);
    expect([playback.tick(), times()]).toEqual([999, [999, 999]]);
    playback.seek(2999.5);
    expect(times()).toEqual([2999.5, 2999.5]);
  });

  it('goes on past the step once it is told to play or to go somewhere else', () => {
    const { playback, pass } = open();
    playback.only(0);
    playback.seek(500);
    pass(2000);
    playback.tick();
    expect(playback.playing).toBe(true);
  });

  it('takes back an animation that ended and left the page', () => {
    const [stays, leaves] = [new FakeAnimation(), new FakeAnimation()];
    let there = [stays, leaves];
    const playback = new Playback({ getAnimations: () => there }, { totalMs: 3000, loop: true, steps: STEPS });
    there = [stays];
    playback.seek(700);
    expect(leaves.currentTime).toBe(700);
  });

  it('has nothing to play in a still drawing', () => {
    const { playback } = open(true, []);
    expect(playback.moves).toBe(false);
    playback.seek(500);
    playback.play();
    expect(playback.now).toBe(0);
  });
});

describe('stepAt', () => {
  it('says which step is seen at a time', () => {
    expect([0, 999, 1000, 2999, 3000].map((at) => stepAt(STEPS, at))).toEqual([0, 0, 1, 1, 1]);
    expect(stepAt([], 10)).toBeUndefined();
  });
});
