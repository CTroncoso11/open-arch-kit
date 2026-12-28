import { useEffect, useState } from 'react';
import type { Stage, StageState } from 'oak-format/engine/player/stage.js';
import { statusOf, verdictOf } from 'oak-format/engine/player/words.js';
import { VerdictIcon } from './CaseBar';

/** Whether something plays now: its end is seen by the clock, and nobody says it. */
function usePlaying(playback: StageState['playback']): boolean {
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    let frame = 0;
    const look = (): void => {
      setPlaying(playback?.playing === true);
      if (playback) frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [playback]);
  return playing;
}

/** One line that says what goes on, also for who does not see it. */
export function StageStatus({ stage, state }: { stage: Stage; state: StageState }) {
  const isPlaying = usePlaying(state.playback);
  const { showing, results, isAll } = state;
  const chosen = showing.kind === 'case' ? stage.cases.find(({ id }) => id === showing.id) : undefined;
  const verdict = chosen && !isPlaying && !isAll ? verdictOf(chosen, results.get(chosen.id)) : undefined;
  return (
    <p role="status" className="m-0 flex min-h-5 min-w-0 flex-1 items-center gap-1.5 text-xs text-navy">
      {verdict && <VerdictIcon isGood={verdict.isGood} />}
      {statusOf(state, stage.cases, stage.hasTaps)}
    </p>
  );
}
