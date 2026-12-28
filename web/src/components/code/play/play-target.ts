import { currentDoc } from '../../../store/doc';
import { presetOf } from '../../canvas/player/round';
import { animateOf } from '../../canvas/player/step-elements';
import { usePlayer } from '../../canvas/player/store';
import { useTimeline } from '../../canvas/player/timeline-store';
import type { PlayTarget } from './target';

/** Plays it on the canvas, from its start, also when it plays already. */
export function playTarget(target: PlayTarget): void {
  const { play, tryOut, playMotion } = usePlayer.getState();
  useTimeline.getState().leave();
  switch (target.kind) {
    case 'animation':
    case 'step': {
      const doc = currentDoc();
      return play(presetOf(animateOf(doc?.animate), doc?.type), target.kind === 'step' ? target.index : undefined);
    }
    case 'case':
      return tryOut({ caseId: target.id, ...(target.from === undefined ? {} : { from: target.from }) });
    case 'tap':
      return tryOut({ tap: target.on });
    case 'motion':
      return playMotion(target.name);
  }
}
