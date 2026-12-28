import { useEffect, useRef, useState } from 'react';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { stepAt } from 'oak-format/engine/player/playback.js';
import { errorText } from '../../api/errors';
import { drawing } from '../../drawing/index';
import { shownPage } from '../../export/actions';
import type { SourceText } from '../../export/variant';
import { useCanvas } from '../../store/canvas';
import { motionIsFull, useUi } from '../../store/ui';
import { mountScene } from '../canvas/player/scene-stage';
import { activeCanvas } from '../canvas/registry';
import { CANVAS_PRESS } from '../ui/usePopover';

/** A slider that moves asks for many drawings: only the last one is made. */
const WAIT_MS = 180;
/** The end stays a moment, and then the drawing that can be edited comes back. */
const REST_MS = 1400;
/** With less motion each step is seen as it ends, for as long as it takes to read it. */
const READ_MS = 1800;

interface Shown {
  svg: string;
  timeline: PlayedTimeline;
}

export interface Preview {
  state: 'still' | 'loading' | 'playing';
  /** The step that is on the canvas. */
  step: number | undefined;
  error: string | undefined;
  stop: () => void;
}

/** Where a round is after `ms`, and where it ends. With less motion it goes from the end of a step to the next one. */
export function momentAt({ steps, totalMs }: PlayedTimeline, ms: number, full: boolean): { atMs: number; step: number | undefined; isOver: boolean } {
  if (full) return { atMs: Math.min(ms, totalMs), step: stepAt(steps, ms), isOver: ms >= totalMs + REST_MS };
  const step = Math.min(Math.floor(ms / READ_MS), steps.length - 1);
  const seen = steps[step];
  return { atMs: seen ? Math.min(seen.startMs + seen.holdMs, totalMs) - 1 : totalMs, step: seen && step, isOver: ms >= Math.max(1, steps.length) * READ_MS };
}

/** Plays `source` on the canvas, over the drawing, each time that `run` goes up. The file does not change. */
export function usePreview(source: SourceText | undefined, run: number): Preview {
  const [shown, setShown] = useState<Shown>();
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<number>();
  const [error, setError] = useState<string>();
  const full = motionIsFull(useUi((s) => s.motion));
  const drawn = useCanvas((s) => s.nodeBoxes);
  const seenRun = useRef(run);
  const latest = useRef(source);
  latest.current = source;
  const asked = useRef<AbortController>(undefined);

  const stop = useRef((): void => {
    asked.current?.abort();
    setLoading(false);
    setShown(undefined);
  }).current;

  useEffect(() => {
    if (run === seenRun.current) return;
    seenRun.current = run;
    stop();
    setError(undefined);
    if (!latest.current) return;
    const abort = new AbortController();
    asked.current = abort;
    setLoading(true);
    const page = shownPage();
    setTimeout(() => {
      const now = latest.current;
      if (abort.signal.aborted || !now) return;
      drawing
        .sheet({ ...now, ...(page === undefined ? {} : { page }), format: 'svg-animated', options: { motion: 'scene' } }, abort.signal)
        .then(
          ({ svg, timeline }) => !abort.signal.aborted && setShown(timeline && { svg, timeline }),
          (err: unknown) => !abort.signal.aborted && setError(errorText(err)),
        )
        .finally(() => !abort.signal.aborted && setLoading(false));
    }, WAIT_MS);
  }, [run, stop]);
  useEffect(() => () => asked.current?.abort(), []);

  useEffect(() => {
    const canvas = activeCanvas()?.svg();
    if (!shown || !canvas) return;
    const scene = mountScene(canvas, shown.svg);
    let started: number | undefined;
    let frame = 0;
    const tick = (now: number): void => {
      started ??= now;
      const moment = momentAt(shown.timeline, now - started, full);
      if (moment.isOver) return setShown(undefined);
      scene?.seek(moment.atMs);
      setStep(moment.step);
      frame = requestAnimationFrame(tick);
    };
    scene?.seek(0);
    frame = requestAnimationFrame(tick);
    window.addEventListener(CANVAS_PRESS, stop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(CANVAS_PRESS, stop);
      scene?.remove();
      setStep(undefined);
    };
  }, [shown, drawn, full, stop]);

  return { state: loading ? 'loading' : shown ? 'playing' : 'still', step, error, stop };
}
