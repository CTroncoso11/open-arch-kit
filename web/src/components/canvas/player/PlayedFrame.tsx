import { useCallback, useEffect, useRef, useState } from 'react';
import type { Box } from 'oak-format/engine/model/model.js';
import type { MotionPreset } from '../../../api/client';
import { canvasTexts } from '../../../../../src/i18n/canvas.ts';
import { useFreeCanvas } from '../free-canvas';
import { frameOf } from '../page-frame';
import type { Playback } from './playback';
import { PlaybackFrame } from './PlaybackFrame';
import { PlayerError, PlayerWait } from './PlayerNotes';
import { PlayPaper } from './PlayPaper';
import { MOTION_LABELS } from './presets';
import { stillCamera } from './still-camera';
import { usePlayer } from './store';
import { usePlayedSvg } from './usePlayedSvg';

/** The paper of the free canvas, for what the drawing writes over its lines. */
const FREE_PAPER = '#fdfbf8';

/** The animation of a drawing that nobody can touch, in a page of its own. */
export function PlayedFrame({ preset, from, run, motion }: { preset: MotionPreset; from: number | undefined; run: number; motion?: string | undefined }) {
  const { url, timeline, error, loading } = usePlayedSvg(preset, run, { alone: motion });
  const speed = usePlayer((s) => s.speed);
  const { setPlayback, setLoading } = usePlayer.getState();
  const isFree = useFreeCanvas();
  const page = useRef<Document>(null);
  const [seen, setSeen] = useState<{ of: string; frame: Box | undefined }>();
  const key = `${url ?? ''}|${from ?? ''}`;

  useEffect(() => () => setPlayback(undefined), [url, setPlayback]);
  useEffect(() => setLoading(loading), [loading, setLoading]);

  const drawn = useCallback(() => page.current?.querySelector<SVGSVGElement>('svg') ?? undefined, []);
  const onShown = (shown: Document | null): void => {
    page.current = shown;
    const svg = drawn();
    if (svg) stillCamera(svg);
    // A drawing with its own page writes over that one.
    if (isFree && svg?.style.getPropertyValue('--paper') === '') svg.style.setProperty('--paper', FREE_PAPER);
    setSeen({ of: key, frame: svg && frameOf(svg) });
  };
  const onReady = (playback: Playback): void => {
    if (timeline) setPlayback(playback, { timeline, isOwn: motion === undefined, hasSpeed: true });
  };

  return (
    <>
      <PlayPaper frame={seen?.frame} isReady={url !== undefined && seen?.of === key} drawn={drawn}>
        <div aria-busy={loading} className="absolute inset-0">
          {url && <PlaybackFrame key={key} url={url} title={canvasTexts().player.frame(MOTION_LABELS[preset])} timeline={timeline} from={from} speed={speed} onShown={onShown} onReady={onReady} />}
        </div>
      </PlayPaper>
      {loading && <PlayerWait />}
      {error && <PlayerError text={error} />}
    </>
  );
}
