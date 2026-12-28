import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { useLayout } from '../../../store/ui';
import { PanelActions, PanelStrip } from '../../shell/panels/PanelHeader';
import { IconChip } from './panel-parts';
import { askSteps, useInPlace, type StepsPlay } from './step-play';
import { StepRibbon } from './StepRibbon';
import { useTimeline } from './timeline-store';

function InPlace({ play, onEnd }: { play: StepsPlay; onEnd?: (() => void) | undefined }) {
  useInPlace(play, onEnd);
  return null;
}

interface StepsHeadProps {
  play: StepsPlay;
  /** The name of the button that plays. */
  label: string;
  locked: boolean;
  /** Without steps there is nothing to play: the button asks for them. */
  needsSteps: boolean;
  onEnd?: () => void;
}

/** What the header of the panel has for the steps on screen: the button that plays them and, on a phone, their ribbon. */
export function StepsHead({ play, label, locked, needsSteps, onEnd }: StepsHeadProps) {
  const { mobile } = useLayout();
  const isPlaying = useTimeline((s) => s.playing) && play.isInPlace;
  const count = play.spec.steps?.length ?? 0;
  const isEmpty = needsSteps && count === 0;
  return (
    <>
      {!(isEmpty && locked) && (
        <PanelActions>
          {isPlaying ? (
            <IconChip glyph="pause" tone="ember" label={animationTexts().timeline.pause} onClick={() => useTimeline.getState().pause()} />
          ) : (
            <IconChip glyph="play" tone="ember" label={label} onClick={isEmpty ? askSteps : () => play.play()} />
          )}
        </PanelActions>
      )}
      {mobile && count > 0 && play.preset !== 'pulse' && (
        <PanelStrip>
          <StepRibbon play={play} locked={locked} />
        </PanelStrip>
      )}
      {play.isInPlace && <InPlace play={play} onEnd={onEnd} />}
    </>
  );
}
