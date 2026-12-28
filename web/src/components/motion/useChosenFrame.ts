import { useState } from 'react';
import { pairItems, sameJson } from '../../../../src/model/list-pairs.ts';
import type { Frames } from './frames';

interface Chosen {
  index: number;
  /** The points that `index` counts in. */
  frames: Frames;
  /** How many times the chosen point was deleted by something else. */
  lost: number;
}

/** The point that is being edited: it is the same one when others add, move or delete points around it. */
export function useChosenFrame(frames: Frames): Omit<Chosen, 'frames'> & { choose: (index: number, frames?: Frames) => void } {
  const [chosen, setChosen] = useState<Chosen>({ index: 0, frames, lost: 0 });
  let { index, lost } = chosen;
  if (!sameJson(chosen.frames, frames)) {
    const to = pairItems(chosen.frames, frames).to[index] ?? -1;
    if (to < 0) lost++;
    index = to < 0 ? Math.min(index, frames.length - 1) : to;
    setChosen({ index, frames, lost });
  }
  return { index, lost, choose: (next, among = frames) => setChosen({ index: next, frames: among, lost }) };
}
