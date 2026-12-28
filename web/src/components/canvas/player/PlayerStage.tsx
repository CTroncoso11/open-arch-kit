import { useEffect } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { islesTexts } from '../../../../../src/i18n/isles.ts';
import type { MotionPreset } from '../../../api/client';
import { useDoc } from '../../../store/doc';
import { useTools } from '../../../store/tools';
import { PlayedFrame } from './PlayedFrame';
import { usePlayerKeys } from './player-keys';
import { StageView } from './StageView';
import { usePlayer } from './store';
import { useTimeline } from './timeline-store';
import { useTouchable } from './useTouchable';

/** To draw, to look for something or to choose a piece for a step the person needs the canvas. */
function useLeaveForCanvas(): void {
  useEffect(() => {
    const { close } = usePlayer.getState();
    const stops = [
      useTools.subscribe((s, prev) => {
        if ((s.tool !== prev.tool && s.tool !== 'select') || (s.findOpen && !prev.findOpen)) close();
      }),
      useTimeline.subscribe((s, prev) => {
        if (s.pick !== undefined && prev.pick === undefined) close();
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, []);
}

/** What plays, in place: the drawing starts to move where the canvas has it. The dock has its controls. */
export function PlayerStage() {
  const preset = usePlayer((s) => s.preset);
  return preset && <Playing preset={preset} />;
}

function Playing({ preset }: { preset: MotionPreset }) {
  const from = usePlayer((s) => s.from);
  const isTrying = usePlayer((s) => s.isTrying);
  const first = usePlayer((s) => s.first);
  const motion = usePlayer((s) => s.motion);
  const run = usePlayer((s) => s.run);
  const page = useDoc((s) => s.page);
  const touchable = useTouchable();
  usePlayerKeys();
  useLeaveForCanvas();

  return (
    <section
      data-player="stage"
      aria-label={islesTexts().zones.player}
      aria-description={from === undefined ? undefined : animationTexts().panel.playingFrom(from + 1)}
      className="absolute inset-0 z-30 overflow-hidden"
    >
      {touchable && motion === undefined ? (
        <StageView key={`${isTrying ? 'try' : preset}|${from ?? ''}|${run}|${page ?? ''}`} touchable={touchable} opens={isTrying ? undefined : preset} from={from} first={first} />
      ) : (
        <PlayedFrame key={page ?? ''} preset={preset} from={from} run={run} motion={motion} />
      )}
    </section>
  );
}
