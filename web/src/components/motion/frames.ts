import { FRAMES_MAX } from 'oak-format/engine/model/limits.js';
import { FRAME_KEYS, type FrameKey } from 'oak-format/engine/model/look/animated.js';
import type { MotionFrame } from 'oak-format/engine/model/scene/data.js';
import { PALETTE, tint } from 'oak-format/engine/specs/color.js';

/* Every edit of the points of an animation. They are in order and never two in the same place. */

export type Frames = readonly MotionFrame[];
export type FrameValue = NonNullable<MotionFrame[FrameKey]>;
/** The points after an edit, and where the edited one is. */
export interface Placed {
  frames: MotionFrame[];
  index: number;
}

/** What a property starts from when no point has it: the piece as it is, or a colour that is easy to see. */
const START: Readonly<Record<FrameKey, FrameValue>> = {
  scale: 1,
  scaleX: 1,
  scaleY: 1,
  rotate: 0,
  x: 0,
  y: 0,
  opacity: 1,
  weight: 2,
  shadowColor: PALETTE.amber,
  shadowX: 0,
  shadowY: 4,
  shadowBlur: 8,
  shadowOpacity: 0.4,
  radius: 8,
  blur: 0,
  glow: 0,
  fill: tint(PALETTE.amber, 0.78),
  stroke: PALETTE.amber,
  textColor: PALETTE.red,
  color: PALETTE.red,
};

const tidy = (n: number): number => Number(n.toFixed(2));

/** The properties that some point changes, in their usual order. */
export const usedKeys = (frames: Frames): FrameKey[] => FRAME_KEYS.filter((key) => frames.some((frame) => frame[key] !== undefined));

/** What a property is worth in a place: what its points say, or in the middle of the two around it. */
export function valueAt(frames: Frames, key: FrameKey, at: number): FrameValue {
  const known = frames.filter((frame) => frame[key] !== undefined);
  const before = known.findLast((frame) => frame.at <= at);
  const after = known.find((frame) => frame.at >= at);
  const from = before?.[key];
  const to = after?.[key];
  if (!before || !after || before === after || typeof from !== 'number' || typeof to !== 'number') return from ?? to ?? START[key];
  return tidy(from + ((to - from) * (at - before.at)) / (after.at - before.at));
}

const changed = (frames: Frames, i: number, change: (frame: MotionFrame) => MotionFrame): MotionFrame[] => frames.map((frame, j) => (j === i ? change(frame) : frame));

/** Changes one field of a point; without a value, takes it out. */
export const setInFrame = <K extends FrameKey | 'ease'>(frames: Frames, i: number, key: K, value: MotionFrame[K]): MotionFrame[] =>
  changed(frames, i, (frame) => {
    const { [key]: _old, ...rest } = frame;
    return value === undefined ? { ...rest, at: frame.at } : { ...frame, [key]: value };
  });

function placed(frames: Frames, frame: MotionFrame): Placed {
  const next = [...frames, frame].sort((a, b) => a.at - b.at);
  return { frames: next, index: next.indexOf(frame) };
}

/** Takes a point to another place, past the others if it has to; undefined when there is one there or it does not move. */
export function moveFrame(frames: Frames, i: number, to: number): Placed | undefined {
  const frame = frames[i];
  const at = Math.min(100, Math.max(0, tidy(to)));
  if (!frame || !Number.isFinite(to) || frames.some((other) => other.at === at)) return undefined;
  return placed(frames.filter((other) => other !== frame), { ...frame, at });
}

/** One step to a side, over the places that are taken. */
export function stepFrame(frames: Frames, i: number, by: number): Placed | undefined {
  const from = frames[i]?.at;
  if (from === undefined) return undefined;
  for (let at = from + by; at >= 0 && at <= 100; at += by) {
    const moved = moveFrame(frames, i, at);
    if (moved) return moved;
  }
  return undefined;
}

/** A place for a new point near another one: before the next one, or at the end. */
function freePlace(frames: Frames, i: number): number | undefined {
  const at = frames[i]?.at ?? 0;
  const next = frames[i + 1]?.at;
  if (next === undefined && at < 100) return 100;
  const from = next === undefined ? (frames[i - 1]?.at ?? 0) : at;
  const to = next ?? at;
  return [Math.round((from + to) / 2), tidy((from + to) / 2)].find((place) => place > from && place < to);
}

/** Adds a point after another one, with what the piece looks like there; undefined when there is no room. */
export function addFrame(frames: Frames, i: number): Placed | undefined {
  const at = frames.length < FRAMES_MAX ? freePlace(frames, i) : undefined;
  if (at === undefined) return undefined;
  return placed(frames, usedKeys(frames).reduce<MotionFrame>((frame, key) => ({ ...frame, [key]: valueAt(frames, key, at) }), { at }));
}

/** An animation keeps at least one point. */
export const removeFrame = (frames: Frames, i: number): Placed | undefined => (frames.length < 2 ? undefined : { frames: frames.filter((_, j) => j !== i), index: Math.min(i, frames.length - 2) });
