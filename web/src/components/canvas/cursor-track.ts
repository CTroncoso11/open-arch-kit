import type { Point } from 'oak-format/engine/model/model.js';

/** A place of a pointer at a moment of its author's clock; `rest`: it stopped there. */
export interface TrackSample extends Point {
  t: number;
  rest: boolean;
}

export interface TrackPoint extends Point {
  /** Nothing moves until the next sample. */
  still: boolean;
}

/** The usual time between two samples of a pointer that moves. */
const STEP_MS = 30;
const MIN_DELAY_MS = 20;
const MAX_DELAY_MS = 400;
/** A pause between samples longer than this was a pointer at rest, or a connection that stalled: it starts again from there. */
const PAUSE_MS = 500;
/** An older clock than this is a new one, not a sample out of order. */
const NEW_CLOCK_MS = 5000;
/** When the next sample is late the pointer goes on this long, slower and slower: farther would overshoot the turns of a hand. */
export const COAST_MS = 80;
const BLEND_MS = 60;
/** The playback runs at most this much slower to make room for late samples, and faster to give it back. */
const SLOWER = 0.25;
const FASTER = 0.1;
/** Per millisecond: how fast the quickest trip seen is forgotten, in case the route got longer. */
const DRIFT = 0.01;
const EASE_DOWN = 0.05;
const MAX_SAMPLES = 64;
const DONE = 0.05;
/** Playing this much later than needed (a stall is over) is worth a jump forward, softened like any correction. */
const CATCH_UP_MS = 150;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Speed at a sample between two stretches of speeds `a` and `b`: never so much that the curve leaves the samples. */
function tangent(a: number, b: number): number {
  if (a * b <= 0) return 0;
  const mean = (a + b) / 2;
  return Math.sign(mean) * Math.min(Math.abs(mean), 3 * Math.min(Math.abs(a), Math.abs(b)));
}

function hermite(p0: number, p1: number, m0: number, m1: number, dt: number, s: number): number {
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * dt * m0 + (3 * s2 - 2 * s3) * p1 + (s3 - s2) * dt * m1;
}

/**
 * Another person's pointer, played back a moment late (as games do with the other players): the samples come at uneven
 * times, so it follows the author's clock and draws the curve through them. The delay is the shortest that the
 * connection allows, measured all the time. When a sample does not come in time the pointer coasts a little.
 */
export class CursorTrack {
  private samples: TrackSample[] = [];
  /** Clock of this tab minus the author's, for the quickest trip. */
  private base = 0;
  private want = STEP_MS;
  /** Clock of this tab minus the moment of the author that is on screen. */
  private behind = 0;
  private receivedAt = 0;
  private drawnAt: number | undefined;
  /** What the last correction left between the pointer on screen and the curve; it fades. */
  private error: Point = { x: 0, y: 0 };

  /** How late it plays, in milliseconds. */
  get delay(): number {
    return this.want;
  }

  /** How long until the last place known is on screen; what came with it (a drag) has to wait the same. */
  pending(now: number): number {
    const last = this.samples.at(-1);
    return last ? clamp(last.t + this.behind - now, 0, MAX_DELAY_MS) : 0;
  }

  get last(): Point | undefined {
    return this.samples.at(-1);
  }

  push(sample: TrackSample, now: number): void {
    const last = this.samples.at(-1);
    const back = last ? last.t - sample.t : -1;
    if (back >= 0 && back < NEW_CLOCK_MS) return;
    // A new clock, or a pointer lost on its way (out of the view, out of the network): it appears where it is now.
    if (last && (back >= 0 || (!last.rest && -back > PAUSE_MS))) {
      this.samples = [];
      this.drawnAt = undefined;
      this.error = { x: 0, y: 0 };
      this.want = STEP_MS;
      return this.push(sample, now);
    }
    const trip = now - sample.t;
    if (!last) {
      this.samples = [sample];
      this.base = trip;
      this.behind = trip + this.want;
      this.receivedAt = now;
      return;
    }
    const before = this.drawnAt === undefined ? undefined : this.curve(now - this.behind);
    this.base = Math.min(trip, this.base + (now - this.receivedAt) * DRIFT);
    this.base = Math.max(this.base, trip - MAX_DELAY_MS);
    this.receivedAt = now;
    const paused = last.rest;
    const need = clamp(trip - this.base + (paused || sample.rest ? STEP_MS : sample.t - last.t), MIN_DELAY_MS, MAX_DELAY_MS);
    this.want = need > this.want ? need : this.want + (need - this.want) * EASE_DOWN;
    const still = now - this.behind >= last.t + (last.rest ? 0 : COAST_MS);
    if (paused && sample.t - last.t > STEP_MS) this.samples.push({ ...last, t: sample.t - STEP_MS, rest: true });
    this.samples.push(sample);
    const target = this.base + this.want;
    // Coasting went as far as the author did in half that time: it goes on from there, not from the last place known.
    if (still) this.behind = target - (last.rest ? 0 : COAST_MS / 2);
    else if (this.behind > target + CATCH_UP_MS) this.behind = target;
    this.trim(now - this.behind);
    if (!before) return;
    const after = this.curve(now - this.behind);
    this.error = { x: this.error.x + before.x - after.x, y: this.error.y + before.y - after.y };
  }

  at(now: number): TrackPoint | undefined {
    if (this.samples.length === 0) return undefined;
    const dt = Math.max(0, now - (this.drawnAt ?? now));
    this.drawnAt = now;
    this.behind += clamp(this.base + this.want - this.behind, -dt * FASTER, dt * SLOWER);
    const fade = Math.exp(-dt / BLEND_MS);
    this.error = { x: this.error.x * fade, y: this.error.y * fade };
    if (Math.hypot(this.error.x, this.error.y) < DONE) this.error = { x: 0, y: 0 };
    const p = this.curve(now - this.behind);
    return { x: p.x + this.error.x, y: p.y + this.error.y, still: p.still && this.error.x === 0 && this.error.y === 0 };
  }

  /** Keeps two samples behind the one on screen, for the speed there. */
  private trim(head: number): void {
    let first = 0;
    while (first + 3 < this.samples.length && (this.samples[first + 2]?.t ?? Infinity) <= head) first++;
    this.samples = this.samples.slice(Math.max(first, this.samples.length - MAX_SAMPLES));
  }

  private curve(head: number): TrackPoint {
    const { samples } = this;
    let i = samples.length - 1;
    while (i > 0 && (samples[i]?.t ?? 0) > head) i--;
    const a = samples[i];
    if (!a) return { x: 0, y: 0, still: true };
    const b = samples[i + 1];
    if (head <= a.t) return { x: a.x, y: a.y, still: !b && a.rest };
    const speed = this.speed(i);
    if (b) {
      const dt = b.t - a.t;
      const s = (head - a.t) / dt;
      const next = this.speed(i + 1);
      return { x: hermite(a.x, b.x, speed.x, next.x, dt, s), y: hermite(a.y, b.y, speed.y, next.y, dt, s), still: false };
    }
    const over = Math.min(head - a.t, COAST_MS);
    const run = over - (over * over) / (2 * COAST_MS);
    return { x: a.x + speed.x * run, y: a.y + speed.y * run, still: a.rest || over === COAST_MS };
  }

  private speed(i: number): Point {
    const p = this.samples[i];
    if (!p || p.rest) return { x: 0, y: 0 };
    const into = this.slope(i - 1);
    const out = this.slope(i);
    if (into && out) return { x: tangent(into.x, out.x), y: tangent(into.y, out.y) };
    return into ?? out ?? { x: 0, y: 0 };
  }

  private slope(i: number): Point | undefined {
    const a = this.samples[i];
    const b = this.samples[i + 1];
    return a && b && { x: (b.x - a.x) / (b.t - a.t), y: (b.y - a.y) / (b.t - a.t) };
  }
}
