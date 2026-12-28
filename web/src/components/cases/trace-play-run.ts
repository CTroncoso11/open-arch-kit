import { useEffect } from 'react';
import { create } from 'zustand';
import { errorText } from '../../api/errors';
import { drawing } from '../../drawing/index';
import { shownPage } from '../../export/actions';
import { fileWith } from '../../export/variant';
import { useCanvas } from '../../store/canvas';
import { currentFileDoc, useDoc } from '../../store/doc';
import { motionIsFull, useUi } from '../../store/ui';
import { mountScene, type SceneStage } from '../canvas/player/scene-stage';
import { lowSheet } from '../canvas/player/step-play';
import { usePlayer } from '../canvas/player/store';
import { useTimeline } from '../canvas/player/timeline-store';
import { activeCanvas } from '../canvas/registry';
import { CANVAS_PRESS } from '../ui/usePopover';
import { withTracePlay, type TracePlay } from './trace-play';

/* The trace that plays on the canvas: its clock, which the counter and the cursor of the panel follow. */

interface TraceRun {
  isOn: boolean;
  /** The instant of the trace, in its own milliseconds; undefined while it is still. */
  atMs: number | undefined;
}

const STILL: TraceRun = { isOn: false, atMs: undefined };
export const useTraceRun = create<TraceRun>()(() => STILL);
export const stopTrace = (): void => useTraceRun.setState(STILL);

/** Plays it; with reduced motion only `onEnd` is told, which says how it ends. */
export function startTrace(onEnd: () => void): void {
  useTimeline.getState().leave();
  usePlayer.getState().close();
  if (motionIsFull(useUi.getState().motion)) useTraceRun.setState({ isOn: true, atMs: 0 });
  else onEnd();
}

interface Played {
  play: TracePlay;
  totalMs: number;
  onEnd: () => void;
}

async function drawPlay(play: TracePlay, signal: AbortSignal): Promise<string | undefined> {
  const { file, page } = useDoc.getState();
  const content = currentFileDoc();
  if (!file || !content) return undefined;
  const shown = shownPage();
  const source = fileWith(file, content, page, (diagram) => withTracePlay(diagram, play));
  return (await drawing.sheet({ ...source, ...(shown === undefined ? {} : { page: shown }), format: 'svg-animated', options: { motion: 'scene' } }, signal)).svg;
}

/** Plays on the canvas, in place, what the panel asks for. A press on the canvas, Escape and any change stop it. */
export function useTracePlayer({ play, totalMs, onEnd }: Played): void {
  const isOn = useTraceRun((s) => s.isOn);
  useEffect(() => stopTrace, []);
  useEffect(() => {
    if (!isOn) return;
    const abort = new AbortController();
    const raise = lowSheet();
    let stage: SceneStage | undefined;
    let frame = 0;
    let atMs = 0;

    const run = (svg: string): void => {
      const mount = (): void => {
        stage?.remove();
        const canvas = activeCanvas()?.svg();
        stage = canvas && mountScene(canvas, svg);
        stage?.seek(atMs);
      };
      mount();
      const stopFollowing = useCanvas.subscribe((s, prev) => s.nodeBoxes !== prev.nodeBoxes && mount());
      abort.signal.addEventListener('abort', stopFollowing);
      let started: number | undefined;
      const tick = (now: number): void => {
        started ??= now;
        atMs = Math.min(play.lastsMs, now - started);
        stage?.seek(atMs);
        useTraceRun.setState({ atMs: (atMs / play.lastsMs) * totalMs });
        if (atMs < play.lastsMs) frame = requestAnimationFrame(tick);
        else {
          stopTrace();
          onEnd();
        }
      };
      frame = requestAnimationFrame(tick);
    };
    drawPlay(play, abort.signal).then(
      (svg) => !abort.signal.aborted && (svg === undefined ? stopTrace() : run(svg)),
      (err: unknown) => {
        if (abort.signal.aborted) return;
        stopTrace();
        useUi.getState().notify(errorText(err), 'bad');
      },
    );

    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      stopTrace();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener(CANVAS_PRESS, stopTrace);
    const stops = [
      useDoc.subscribe((s, prev) => (s.text !== prev.text || s.page !== prev.page) && stopTrace()),
      useTimeline.subscribe((s) => (s.atMs !== undefined || s.pick !== undefined) && stopTrace()),
      usePlayer.subscribe((s) => s.preset !== undefined && stopTrace()),
    ];
    return () => {
      abort.abort();
      cancelAnimationFrame(frame);
      stage?.remove();
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener(CANVAS_PRESS, stopTrace);
      for (const stop of stops) stop();
      raise();
    };
  }, [isOn]);
}
