import { useEffect, useState } from 'react';
import { usePreview } from '../../../store/preview';
import { editedPlace, type EditedPlace } from '../../canvas/player/edited-case';
import { presetOf } from '../../canvas/player/round';
import { animateOf } from '../../canvas/player/step-elements';
import { usePlayer } from '../../canvas/player/store';
import { useTimeline } from '../../canvas/player/timeline-store';
import { lineIn, shownDiagram } from './read-text';
import { lineSpans, linesAt, NO_LINES, sameLines, type PlayedSteps } from './running';

/** What plays now and where it is; the time is undefined while it is still. */
interface Running {
  lines: (ms: number) => ReadonlySet<number>;
  now: () => number | undefined;
}

type Player = Pick<ReturnType<typeof usePlayer.getState>, 'playback' | 'played' | 'motion' | 'preset'>;

function placeOf({ played }: Player): EditedPlace | undefined {
  const showing = played?.showing;
  return showing?.kind === 'case' || showing?.kind === 'tap' ? { kind: showing.kind, id: showing.id } : undefined;
}

function inPlayer(text: string, page: string | undefined, player: Player): Running | undefined {
  const { playback, played, motion, preset } = player;
  const shown = shownDiagram(text, page);
  if (!playback || !played || !preset || !shown) return undefined;
  const now = (): number | undefined => (playback.playing ? playback.now : undefined);
  if (motion !== undefined) {
    const line = lineIn(text, shown.motionPath(motion));
    const lines = line === undefined ? NO_LINES : new Set([line]);
    return { now, lines: () => lines };
  }
  const place = placeOf(player);
  const spans = lineSpans(shown, { place, preset: place ? 'scene' : preset, timeline: played.timeline }, usePreview.getState().html);
  return { now, lines: (ms) => linesAt(spans, ms) };
}

/** The steps that play in the drawing that is being edited, with the cursor of their timeline. */
function inPlace(text: string, page: string | undefined): Running | undefined {
  const shown = shownDiagram(text, page);
  if (!shown) return undefined;
  const place = editedPlace();
  const steps: PlayedSteps = { place, preset: place ? 'scene' : presetOf(animateOf(shown.diagram.animate), shown.diagram.type) };
  const spans = lineSpans(shown, steps, usePreview.getState().html);
  return { now: () => useTimeline.getState().atMs, lines: (ms) => linesAt(spans, ms) };
}

/** The lines of the step and of the actions that play now, from 1. It looks at each frame, and only a change of lines is told. */
export function useRunningLines(text: string, page?: string): ReadonlySet<number> {
  const [lines, setLines] = useState(NO_LINES);
  const playback = usePlayer((s) => s.playback);
  const played = usePlayer((s) => s.played);
  const motion = usePlayer((s) => s.motion);
  const preset = usePlayer((s) => s.preset);
  const isInPlace = useTimeline((s) => s.playing);

  useEffect(() => {
    const running = playback ? inPlayer(text, page, { playback, played, motion, preset }) : isInPlace ? inPlace(text, page) : undefined;
    if (!running) return;
    let frame = 0;
    let told: ReadonlySet<number> | undefined;
    const look = (): void => {
      const ms = running.now();
      const next = ms === undefined ? NO_LINES : running.lines(ms);
      if (!told || !sameLines(told, next)) {
        told = next;
        setLines((old) => (sameLines(old, next) ? old : next));
      }
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [text, page, playback, played, motion, preset, isInPlace]);

  const isOn = playback !== undefined || isInPlace;
  useEffect(() => {
    if (!isOn) setLines(NO_LINES);
  }, [isOn]);
  return lines;
}
