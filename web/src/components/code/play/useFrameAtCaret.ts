import { useEffect, useMemo, useRef, useState } from 'react';
import { definitionsIn } from 'oak-format/engine/model/look/definitions.js';
import { codePlayTexts } from '../../../../../src/i18n/code-play.ts';
import { drawing } from '../../../drawing/index';
import { shownPage } from '../../../export/actions';
import { useCanvas } from '../../../store/canvas';
import { currentResolved, useDoc } from '../../../store/doc';
import { motionSource } from '../../canvas/player/motion-alone';
import { mountScene, type SceneStage } from '../../canvas/player/scene-stage';
import { usePlayer } from '../../canvas/player/store';
import { useTimeline } from '../../canvas/player/timeline-store';
import { activeCanvas } from '../../canvas/registry';
import { useTraceRun } from '../../cases/trace-play-run';
import { CANVAS_PRESS } from '../../ui/usePopover';
import { lineAt, lineStarts, lineTextAt } from '../text-lines';
import { playedMotions } from './play-lines';
import { lineIn, shownDiagram } from './read-text';

/** A slider that moves asks for many drawings: only the last one is made. */
const WAIT_MS = 60;

/** The point `at 50%` of the line of the caret, of an animation that something uses. */
function pointAt(text: string, offset: number, page: string | undefined): { motion: string; at: number } | undefined {
  const shown = /^\s*at\s/.test(lineTextAt(text, offset).line) ? shownDiagram(text, page) : undefined;
  if (!shown) return undefined;
  const line = lineAt(lineStarts(text), offset);
  const motions = definitionsIn(shown.seen).motions ?? {};
  for (const motion of playedMotions(shown)) {
    const path = shown.motionPath(motion);
    // All in one line, as `set` writes it, there is no line for each point.
    if (lineIn(text, path) === line) return undefined;
    const point = motions[motion]?.frames.find((_, i) => lineIn(text, [...path, 'frames', i]) === line);
    if (point) return { motion, at: point.at };
  }
  return undefined;
}

/** Nothing else moves the drawing or waits for a press on it. */
function useIsFree(): boolean {
  const isPlaying = usePlayer((s) => s.preset !== undefined);
  const isTimed = useTimeline((s) => s.atMs !== undefined || s.pick !== undefined);
  const isTracing = useTraceRun((s) => s.isOn);
  return !isPlaying && !isTimed && !isTracing;
}

/** Who presses the canvas wants to edit it: the frame waits until that person comes back to where the caret is. */
function useLeftForCanvas(on: boolean): boolean {
  const [isLeft, setLeft] = useState(false);
  useEffect(() => {
    if (!on) return;
    const home = document.activeElement;
    const leave = (): void => setLeft(true);
    const comeBack = ({ target }: Event): void => {
      if (home !== document.body && target instanceof Node && home?.contains(target)) setLeft(false);
    };
    window.addEventListener(CANVAS_PRESS, leave);
    window.addEventListener('pointerdown', comeBack, true);
    window.addEventListener('keydown', comeBack, true);
    return () => {
      setLeft(false);
      window.removeEventListener(CANVAS_PRESS, leave);
      window.removeEventListener('pointerdown', comeBack, true);
      window.removeEventListener('keydown', comeBack, true);
    };
  }, [on]);
  return isLeft;
}

interface MotionDrawing {
  motion: string;
  svg: string;
  durationMs: number;
}

/** The drawing with one turn of an animation; while a change is drawn, the one before it stays. */
function useMotionDrawing(motion: string | undefined): MotionDrawing | undefined {
  const text = useDoc((s) => s.text);
  const page = useDoc((s) => s.page);
  const [made, setMade] = useState<MotionDrawing>();
  useEffect(() => {
    if (motion === undefined) return setMade(undefined);
    const abort = new AbortController();
    const timer = setTimeout(() => {
      const source = motionSource(motion, 1);
      const seen = currentResolved();
      const durationMs = seen && definitionsIn(seen).motions?.[motion]?.durationMs;
      if (!source || durationMs === undefined) return setMade(undefined);
      const shown = shownPage();
      drawing.sheet({ ...source, ...(shown === undefined ? {} : { page: shown }), format: 'svg-animated', options: { motion: 'scene' } }, abort.signal).then(
        ({ svg }) => !abort.signal.aborted && setMade({ motion, svg, durationMs }),
        // The code says what is wrong in it.
        () => !abort.signal.aborted && setMade(undefined),
      );
    }, WAIT_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [motion, text, page]);
  return made?.motion === motion ? made : undefined;
}

/** With the caret on a point of an animation, the canvas shows that instant, still. Gives what it is, or undefined when the canvas is as always. */
export function useFrameAtCaret(text: string, offset: number | undefined): string | undefined {
  const page = useDoc((s) => s.page);
  const point = useMemo(() => (offset === undefined ? undefined : pointAt(text, offset, page)), [text, offset, page]);
  const isFree = useIsFree();
  const isLeft = useLeftForCanvas(point !== undefined);
  const made = useMotionDrawing(isFree && !isLeft ? point?.motion : undefined);
  // Every new drawing of the canvas replaces the sheet, and what was over it.
  const drawn = useCanvas((s) => s.nodeBoxes);
  const stage = useRef<SceneStage>(undefined);
  const at = point?.at ?? 0;
  const show = useRef<() => void>(undefined);
  // At its very end the piece is back in its place.
  show.current = () => made && stage.current?.seek(Math.min((at / 100) * made.durationMs, made.durationMs - 1));

  useEffect(() => {
    const canvas = activeCanvas()?.svg();
    if (!made || !canvas) return;
    const mounted = mountScene(canvas, made.svg);
    stage.current = mounted;
    show.current?.();
    return () => {
      stage.current = undefined;
      mounted?.remove();
    };
  }, [made, drawn]);
  useEffect(() => show.current?.(), [at]);

  return point && made ? codePlayTexts().frame(`${at}%`) : undefined;
}
