import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { Box } from 'oak-format/engine/model/model.js';
import type { MotionPreset } from 'oak-format/engine/motion/types.js';
import { scenariosIn } from 'oak-format/engine/scene/index.js';
import { useFreeCanvas } from '../free-canvas';
import { frameOf } from '../page-frame';
import { PlayerError, PlayerWait } from './PlayerNotes';
import { PlayPaper } from './PlayPaper';
import { StageCard } from './StageCard';
import { stillCamera } from './still-camera';
import { usePlayer, type FirstPlay } from './store';
import { useStage } from './useStage';
import type { Touchable } from './useTouchable';

/** The room between the card and the drawing. */
const GAP = 12;

interface StageViewProps {
  touchable: Touchable;
  /** What plays at first; without it, the drawing waits still. */
  opens: MotionPreset | undefined;
  from: number | undefined;
  /** The cases that play by themselves when it opens. */
  first: FirstPlay | undefined;
}

/** The drawing where a person touches the pieces and chooses the cases and the instant. */
export function StageView({ touchable, opens, from, first }: StageViewProps) {
  const { heat, doc } = touchable;
  const [moment, setMoment] = useState<number>();
  const [covered, setCovered] = useState(0);
  const [frame, setFrame] = useState<Box>();
  const isFree = useFreeCanvas();
  const { host, stage, state, error, loading } = useStage(touchable, { opens, from, first }, moment);
  const { setPlayback, setLoading } = usePlayer.getState();
  const playback = state?.playback;
  const timeline = state?.timeline;
  const showing = state?.showing;
  const isOwn = showing?.kind === 'own';
  const cases = useMemo(() => scenariosIn(doc), [doc]);

  useEffect(() => setLoading(loading), [loading, setLoading]);
  useEffect(() => {
    setPlayback(playback, timeline && { timeline, isOwn, hasSpeed: false, ...(showing ? { showing } : {}) });
    return () => setPlayback(undefined);
  }, [playback, timeline, isOwn, showing, setPlayback]);

  useEffect(() => {
    const root = host.current?.shadowRoot;
    if (stage && root) stillCamera(root);
  }, [stage, host]);
  const drawn = useCallback(() => host.current?.shadowRoot?.querySelector<SVGSVGElement>('svg') ?? undefined, [host]);
  useLayoutEffect(() => {
    const svg = stage && drawn();
    const next = svg && frameOf(svg);
    if (next) setFrame((old) => (old && old.x === next.x && old.y === next.y && old.w === next.w && old.h === next.h ? old : next));
  }, [stage, state, drawn]);

  return (
    <>
      <PlayPaper frame={frame} isReady={stage !== undefined} covered={covered > 0 ? covered + GAP : 0} drawn={drawn}>
        <div role="group" aria-label={playTexts().stage.label} aria-busy={loading} className="absolute inset-0">
          <div ref={host} className={`bg-transparent ${isFree ? '[--paper:#fdfbf8]' : ''}`} />
        </div>
      </PlayPaper>
      {loading && <PlayerWait />}
      {error && <PlayerError text={error} />}
      {!error && <StageCard stage={stage} state={state} cases={cases} heat={heat} moment={moment ?? (heat ? heat.moments.length - 1 : 0)} onMoment={setMoment} onHeight={setCovered} />}
    </>
  );
}
