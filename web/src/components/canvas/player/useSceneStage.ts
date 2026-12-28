import { useEffect, useRef, useState } from 'react';
import { shownMs } from 'oak-format/engine/motion-encode/loop.js';
import type { MotionPreset } from 'oak-format/engine/motion/types.js';
import { errorText } from '../../../api/errors';
import { drawing } from '../../../drawing/index';
import { shownPage } from '../../../export/actions';
import { fileWith } from '../../../export/variant';
import { useCanvas } from '../../../store/canvas';
import { currentFileDoc, useDoc } from '../../../store/doc';
import { CANVAS_PRESS } from '../../ui/usePopover';
import { activeCanvas } from '../registry';
import { useEditedPlace, withEditedSteps } from './edited-case';
import { mountScene, type SceneStage } from './scene-stage';
import { useTimeline } from './timeline-store';

/** The animated drawing of the open file, asked for only while the canvas shows an instant; the last one stays until the next one is ready. */
function useAnimated(preset: MotionPreset, on: boolean): { svg: string | undefined; error: string | undefined } {
  const file = useDoc((s) => s.file);
  const page = useDoc((s) => s.page);
  const text = useDoc((s) => s.text);
  const place = useEditedPlace();
  const [state, setState] = useState<{ svg?: string; error?: string }>({});
  useEffect(() => {
    if (!on || !file) return;
    const abort = new AbortController();
    const shown = shownPage();
    const content = place && currentFileDoc();
    const source = content ? fileWith(file, content, page, (diagram) => withEditedSteps(diagram, place)) : { file, text };
    drawing.sheet({ ...source, ...(shown === undefined ? {} : { page: shown }), format: 'svg-animated', options: { motion: preset } }, abort.signal).then(
      ({ svg }) => !abort.signal.aborted && setState({ svg }),
      (err: unknown) => !abort.signal.aborted && setState({ error: errorText(err) }),
    );
    return () => abort.abort();
  }, [on, file, page, text, preset, place]);
  useEffect(() => {
    if (!on) setState({});
  }, [on]);
  return { svg: on ? state.svg : undefined, error: on ? state.error : undefined };
}

/** Shows on the canvas the instant of the cursor. A press on the canvas goes back to the drawing that can be edited. `isReady`: its time can be seen, or never will. */
export function useSceneStage(preset: MotionPreset, totalMs: number, loop: boolean): { error: string | undefined; isReady: boolean } {
  const on = useTimeline((s) => s.atMs !== undefined);
  const { svg, error } = useAnimated(preset, on);
  // Every new drawing of the canvas replaces the whole sheet, and the stage that was in it.
  const drawn = useCanvas((s) => s.nodeBoxes);
  const stage = useRef<SceneStage>(undefined);
  const show = useRef<(atMs: number) => void>(undefined);
  show.current = (atMs) => stage.current?.seek(shownMs(atMs, totalMs, loop));

  useEffect(() => {
    const canvas = activeCanvas()?.svg();
    if (svg === undefined || !canvas) return;
    const mounted = mountScene(canvas, svg);
    stage.current = mounted;
    show.current?.(useTimeline.getState().atMs ?? 0);
    return () => {
      stage.current = undefined;
      mounted?.remove();
    };
  }, [svg, drawn]);

  useEffect(
    () =>
      useTimeline.subscribe((s, prev) => {
        if (s.atMs !== undefined && s.atMs !== prev.atMs) show.current?.(s.atMs);
      }),
    [],
  );

  useEffect(() => {
    if (!on) return;
    const leave = useTimeline.getState().leave;
    window.addEventListener(CANVAS_PRESS, leave);
    return () => window.removeEventListener(CANVAS_PRESS, leave);
  }, [on]);

  return { error, isReady: svg !== undefined || error !== undefined };
}

/** Moves the cursor with the clock while it plays: again from the start when the diagram repeats, else until the end. It waits for what it moves. */
export function usePlayhead(totalMs: number, loop: boolean, isReady = true): void {
  const playing = useTimeline((s) => s.playing);
  useEffect(() => {
    if (!playing || !isReady || totalMs <= 0) return;
    const { atMs = 0 } = useTimeline.getState();
    const from = atMs >= totalMs ? 0 : atMs;
    let started: number | undefined;
    let frame = 0;
    const tick = (now: number): void => {
      started ??= now;
      const at = from + now - started;
      if (loop || at < totalMs) {
        useTimeline.setState({ atMs: at % totalMs });
        frame = requestAnimationFrame(tick);
      } else useTimeline.setState({ atMs: totalMs, playing: false });
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, isReady, totalMs, loop]);
}
