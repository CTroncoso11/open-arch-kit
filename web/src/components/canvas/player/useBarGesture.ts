import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { AnimateSpec } from 'oak-format/engine/motion/types.js';
import { useHeldPointer } from '../../ui/useHeldPointer';
import { frameOnce } from '../frame-once';
import { actionAt, withAction, withStep, type ActionPlace } from './action-tree';
import { barOf, endingAt, FINE_MS, isSameTiming, lengthOfStep, movedTo, retimed, snapped, type Defined, type Timing } from './bars';
import { editAnimation, updateAction } from './edit-action';
import { roundOf, timesOf, type Round, type RoundSource } from './round';
import { followAction, followStep, type Followed } from './step-ids';
import { heldFor, TURN_MS } from './step-times';
import { msAt } from './TimeCursor';
import { sayGone, useTimeline } from './timeline-store';
import { samePath } from '../../../../../src/model/scene/action-path.ts';

/** What a gesture holds: a bar, its right edge, or the end of a step. */
type Grip = { on: 'body' | 'end'; place: ActionPlace } | { on: 'step'; step: number };

interface Gesture {
  grip: Grip;
  followed: Followed;
  pointerId: number;
  track: Element;
  startMs: number;
  /** The scale stays as it was until the end: a longer round would move the drawing under the pointer. */
  spanMs: number;
  timing?: Timing;
  holdMs?: number | null;
}

/** The gesture on what it holds, wherever others left that; undefined when it is gone. */
function where(gesture: Gesture): Gesture | undefined {
  const { grip, followed } = gesture;
  if (grip.on === 'step') {
    const step = followed.step();
    return step === undefined ? undefined : { ...gesture, grip: { on: 'step', step } };
  }
  const place = followed.action();
  return place && { ...gesture, grip: { on: grip.on, place } };
}

interface Scene {
  spec: AnimateSpec;
  source: RoundSource | undefined;
  round: Round;
  spanMs: number;
  defined: Defined;
  /** The steps last a whole number of these, and nothing attracts their end. */
  turnMs?: number;
}

export interface BarGesture {
  /** The steps and the round as they are while something is held. */
  spec: AnimateSpec;
  round: Round;
  spanMs: number;
  held: Grip | undefined;
  grip: (grip: Grip) => { onPointerDown: (e: PointerEvent<HTMLElement>) => void };
}

const REACH_PX = 6;

/** The edges that attract a bar: those of the other bars, of the steps, and the cursor. */
function magnetsOf(round: Round, grip: Grip): number[] {
  const cursor = useTimeline.getState().atMs;
  const own = (step: number, path: readonly number[]): boolean => grip.on !== 'step' && grip.place.step === step && samePath(path.slice(0, grip.place.path.length), grip.place.path);
  return [
    ...round.steps.flatMap((step, i) => [step.startMs, ...(step.actions ?? []).filter(({ path }) => !own(i, path)).flatMap(({ startMs, endMs }) => [startMs, endMs])]),
    ...(cursor === undefined ? [] : [cursor]),
  ];
}

/** What a step needs to last `ms` of the screen; nothing written when it is what its actions take. */
function holdFor({ spec, round, defined }: Pick<Scene, 'spec' | 'round' | 'defined'>, step: number, ms: number): number | null {
  const own = spec.steps?.[step];
  const shown = round.steps[step]?.holdMs ?? 0;
  if (!own) return null;
  const scale = shown > 0 ? shown / Math.max(1, lengthOfStep(own, defined)) : 1;
  return heldFor(own, ms / scale, defined);
}

/** Makes a step longer or shorter with the arrows of the keyboard. */
export function stretchStep(scene: Pick<Scene, 'spec' | 'round' | 'defined'>, step: number, e: KeyboardEvent): void {
  const side = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  const shown = scene.round.steps[step];
  if (side === 0 || !shown) return;
  e.preventDefault();
  e.stopPropagation();
  const holdMs = holdFor(scene, step, shown.holdMs + side * TURN_MS);
  if ((holdMs ?? undefined) !== scene.spec.steps?.[step]?.holdMs) editAnimation({ action: 'update_step', at: step, holdMs }, 'coalesce');
}

const changed = (spec: AnimateSpec, { grip, timing, holdMs }: Gesture): AnimateSpec =>
  grip.on === 'step'
    ? withStep(spec, grip.step, (step) => ({ ...step, holdMs: holdMs ?? undefined }))
    : withStep(spec, grip.place.step, (step) => ({ ...step, actions: withAction(step.actions ?? [], grip.place.path, (action) => retimed(action, timing ?? {})) }));

/** Moves and stretches the bars: they are seen as they will be, and written once when the pointer goes up. */
export function useBarGesture(scene: Scene): BarGesture {
  const { spec, source, round, defined, turnMs } = scene;
  const [pressed, setPressed] = useState<Gesture>();
  const held = pressed && where(pressed);

  const follow = (gesture: Gesture, e: globalThis.PointerEvent): Gesture => {
    const { grip, spanMs } = gesture;
    const track = gesture.track.isConnected ? gesture.track : (document.querySelector('[data-track]') ?? gesture.track);
    const byMs = msAt(track, e.clientX, spanMs) - gesture.startMs;
    const { snap } = useTimeline.getState();
    const free = !snap || e.altKey;
    const reachMs = (REACH_PX / Math.max(1, track.getBoundingClientRect().width)) * spanMs;
    const at = (ms: number): number => (free ? snapped(ms, [], 0, FINE_MS) : snapped(ms, magnetsOf(round, grip), reachMs));
    if (grip.on === 'step') {
      const step = round.steps[grip.step];
      if (!step) return gesture;
      const ms = turnMs === undefined ? at(step.startMs + step.holdMs + byMs) - step.startMs : Math.max(turnMs, snapped(step.holdMs + byMs, [], 0, turnMs));
      return { ...gesture, holdMs: holdFor({ spec, round, defined }, grip.step, ms) };
    }
    const action = actionAt(spec.steps?.[grip.place.step]?.actions, grip.place.path);
    const time = timesOf(round.steps[grip.place.step]).get(grip.place.path.join('.'));
    if (!action || !time) return gesture;
    const bar = barOf(action, time, defined);
    return { ...gesture, timing: grip.on === 'body' ? movedTo(bar, at(bar.bodyMs + byMs)) : endingAt(action, bar, at(bar.endMs + byMs), defined) };
  };

  const write = (gesture: Gesture): void => {
    const { grip, timing, holdMs } = gesture;
    if (grip.on === 'step') {
      if (holdMs !== undefined && (holdMs ?? undefined) !== spec.steps?.[grip.step]?.holdMs) editAnimation({ action: 'update_step', at: grip.step, holdMs });
      return;
    }
    const action = actionAt(spec.steps?.[grip.place.step]?.actions, grip.place.path);
    if (action && timing && !isSameTiming(action, timing)) updateAction(grip.place, { ...timing });
  };

  /** The last place of the pointer, seen at the next display frame: to see it, the whole round is counted. */
  const waiting = useRef<globalThis.PointerEvent>(undefined);
  const show = useRef<() => void>(undefined);
  useEffect(() => {
    show.current = () => {
      const last = waiting.current;
      waiting.current = undefined;
      if (held && last) setPressed(follow(held, last));
    };
  });
  const [frame] = useState(() => frameOnce(() => show.current?.()));
  useEffect(() => () => frame.cancel(), [frame]);
  const leave = (): void => {
    frame.cancel();
    waiting.current = undefined;
    setPressed(undefined);
  };
  useHeldPointer(pressed !== undefined, {
    move: (e) => {
      if (held?.pointerId !== e.pointerId) return;
      waiting.current = e;
      frame.request();
    },
    drop: () => {
      const last = waiting.current;
      leave();
      if (held) write(last ? follow(held, last) : held);
      else sayGone();
    },
    cancel: leave,
  });

  const moving = held && source && (held.timing !== undefined || held.holdMs !== undefined);
  return {
    spec: moving ? changed(spec, held) : spec,
    round: moving ? roundOf(source, spec, (animate) => changed(animate, held)) : round,
    spanMs: held?.spanMs ?? scene.spanMs,
    held: held?.grip,
    grip: (grip) => ({
      onPointerDown: (e) => {
        const track = e.currentTarget.closest('[data-track]');
        if (e.button !== 0 || !track) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setPressed({ grip, followed: grip.on === 'step' ? followStep(grip.step) : followAction(grip.place), pointerId: e.pointerId, track, startMs: msAt(track, e.clientX, scene.spanMs), spanMs: scene.spanMs });
      },
    }),
  };
}
