import { describe, expect, it } from 'vitest';
import { COAST_MS, CursorTrack } from './cursor-track';

const FRAME = 1000 / 60;
/** The author's clock is far from this tab's. */
const CLOCK = 5_000_000;

interface Sent {
  t: number;
  x: number;
  rest?: boolean;
  /** How long it takes to arrive. */
  trip: number;
}

/** Plays the samples as they would arrive, in order: the socket holds back what comes after a late one. */
function play(sent: Sent[], until: number, track = new CursorTrack()): { at: number; x: number; still: boolean }[] {
  let arrives = 0;
  const queue = sent.map((s) => ({ ...s, arrives: (arrives = Math.max(arrives, s.t + s.trip)) }));
  const frames: { at: number; x: number; still: boolean }[] = [];
  for (let now = 0; now < until; now += FRAME) {
    while (queue[0] && queue[0].arrives <= now) {
      const s = queue.shift();
      if (s) track.push({ t: s.t + CLOCK, x: s.x, y: 0, rest: s.rest ?? false }, s.arrives);
    }
    const p = track.at(now);
    if (p) frames.push({ at: now, x: p.x, still: p.still });
  }
  return frames;
}

/** A repeatable uneven network. */
function noise(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
const steady = (n: number, trip: (i: number) => number, every = 33): Sent[] => Array.from({ length: n }, (_, i) => ({ t: i * every, x: i * every, trip: trip(i) }));
const steps = (frames: { x: number }[]): number[] => frames.slice(1).map((f, i) => f.x - (frames[i]?.x ?? 0));

describe('CursorTrack', () => {
  it('a steady movement (1 unit per ms) plays steady, a moment late', () => {
    const frames = play(steady(60, () => 100), 1900).filter((f) => f.at > 500);
    for (const d of steps(frames)) expect(d).toBeCloseTo(FRAME, 0);
    const lag = frames.map((f) => f.at - f.x - 100);
    expect(Math.max(...lag)).toBeLessThan(60);
    expect(Math.min(...lag)).toBeGreaterThan(20);
  });

  it('an uneven network does not show: it never goes back nor jumps', () => {
    const random = noise(7);
    const frames = play(steady(120, () => 80 + random() * 50), 3900).filter((f) => f.at > 800);
    const d = steps(frames);
    expect(Math.min(...d)).toBeGreaterThan(0);
    expect(Math.max(...d)).toBeLessThan(FRAME * 2);
  });

  it('gives the delay back when the network is good again', () => {
    const track = new CursorTrack();
    play(steady(200, (i) => (i < 30 && i % 3 === 0 ? 220 : 80)), 1100, track);
    const bad = track.delay;
    const later = new CursorTrack();
    play(steady(200, (i) => (i < 30 && i % 3 === 0 ? 220 : 80)), 6500, later);
    expect(bad).toBeGreaterThan(80);
    expect(later.delay).toBeLessThan(50);
  });

  it('stops exactly where it rested, without passing it', () => {
    const sent = [...steady(20, () => 60), { t: 660, x: 627, rest: true, trip: 60 }];
    const frames = play(sent, 1500);
    expect(Math.max(...frames.map((f) => f.x))).toBeLessThanOrEqual(627.5);
    expect(frames.at(-1)).toMatchObject({ x: 627, still: true });
  });

  it('after a rest it starts from there, not from the past, and soon', () => {
    const sent: Sent[] = [{ t: 0, x: 0, rest: true, trip: 60 }, ...Array.from({ length: 20 }, (_, i) => ({ t: 3000 + i * 33, x: (i + 1) * 33, trip: 60 }))];
    const frames = play(sent, 3700);
    expect(frames.filter((f) => f.at < 3050).every((f) => f.x === 0 && f.still === f.at < 3050)).toBe(true);
    expect(frames.find((f) => f.x > 5)?.at).toBeLessThan(3110);
    expect(Math.max(...steps(frames))).toBeLessThan(FRAME * 2.2);
  });

  it('when the next sample is late it goes on a little and stops; the correction has no jump', () => {
    const sent = [...steady(20, () => 60), { t: 1100, x: 660, trip: 60 }, { t: 1133, x: 660, rest: true, trip: 60 }];
    const frames = play(sent, 2000);
    const top = Math.max(...frames.map((f) => f.x));
    expect(top).toBeGreaterThan(627);
    expect(top).toBeLessThan(627 + COAST_MS);
    expect(Math.max(...steps(frames).map(Math.abs))).toBeLessThan(FRAME * 2);
    expect(frames.at(-1)?.x).toBeCloseTo(660, 1);
  });

  it('after a stall of a second it catches up without going back, and is soon as quick as before', () => {
    const track = new CursorTrack();
    const frames = play(steady(150, (i) => (i > 30 && i < 60 ? 60 + (60 - i) * 33 : 60)), 4900, track).filter((f) => f.at > 300);
    expect(Math.min(...steps(frames))).toBeGreaterThan(-2);
    const late = frames.filter((f) => f.at > 4000).map((f) => f.at - f.x);
    expect(Math.max(...late)).toBeLessThan(60 + 330);
  });

  it('one late sample does not send it back', () => {
    const frames = play(steady(60, (i) => (i === 30 ? 360 : 60)), 1900).filter((f) => f.at > 300);
    expect(Math.min(...steps(frames))).toBeGreaterThan(-2);
  });

  it('follows a route that got a second slower for good', () => {
    const frames = play(steady(200, (i) => (i < 40 ? 60 : 1060)), 6500).filter((f) => f.at > 4500);
    const d = steps(frames);
    expect(Math.min(...d)).toBeGreaterThan(0);
    expect(Math.max(...d)).toBeLessThan(FRAME * 2);
  });

  it('a pointer that was lost while it moved appears where it is, without crossing the drawing', () => {
    const xs = new Set(play([...steady(10, () => 60), { t: 5000, x: 9000, rest: true, trip: 60 }], 5500).filter((f) => f.at > 5000).map((f) => Math.round(f.x)));
    expect([...xs].filter((x) => x > 500 && x < 8999)).toEqual([]);
    expect(xs.has(9000)).toBe(true);
  });

  it('a turn stays within the places it went through', () => {
    const sent = Array.from({ length: 40 }, (_, i) => ({ t: i * 33, x: i % 10 < 5 ? 0 : 100, trip: 60 }));
    const xs = play(sent, 1300).map((f) => f.x);
    expect(Math.min(...xs)).toBeGreaterThan(-1);
    expect(Math.max(...xs)).toBeLessThan(101);
  });

  it('says how long until its last place shows, nothing once it is there', () => {
    const track = new CursorTrack();
    play(steady(30, () => 60), 1000, track);
    expect(track.pending(1000)).toBeGreaterThan(0);
    expect(track.pending(1000)).toBeLessThan(60);
    expect(track.pending(2000)).toBe(0);
  });

  it('ignores a sample out of order, and follows a clock that started again', () => {
    const track = new CursorTrack();
    track.push({ t: 100_000, x: 1, y: 0, rest: true }, 0);
    track.push({ t: 99_990, x: 9, y: 0, rest: true }, 5);
    expect(track.last?.x).toBe(1);
    track.push({ t: 10, x: 3, y: 0, rest: true }, 10);
    expect(track.at(20)).toMatchObject({ x: 3, still: true });
  });
});
