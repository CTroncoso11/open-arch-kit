import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePlayer } from '../canvas/player/store';
import { playLinesOf, playTarget, useRunningLines, type PlayTarget } from './play';
import { useSettled } from './useSettled';

const LOOK_MS = 150;
/** The last instant stays a moment before the drawing comes back. */
const LAST_MS = 600;
/** Some presses on the button of a number play once. */
const AGAIN_MS = 350;
const NO_TARGETS: ReadonlyMap<number, PlayTarget> = new Map();

export interface CodePlay {
  /** What the button of each line plays. */
  targets: ReadonlyMap<number, PlayTarget>;
  running: ReadonlySet<number>;
  /** The line whose button started what plays now. */
  playing: number | undefined;
  toggle: (line: number, target: PlayTarget) => void;
  /** Plays it in a moment, once when it is asked many times. */
  playSoon: (line: number, target: PlayTarget) => void;
}

/** Playing from the code is for a look: at the end, the drawing is back to go on writing. */
export function useCodePlay(text: string, page: string | undefined, isOak: boolean): CodePlay {
  const settled = useSettled(text);
  const targets = useMemo(() => (isOak ? playLinesOf(settled, page) : NO_TARGETS), [isOak, settled, page]);
  const running = useRunningLines(settled, page);
  const [playing, setPlaying] = useState<number>();
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);

  const start = useCallback((line: number, target: PlayTarget): void => {
    playTarget(target);
    setPlaying(line);
  }, []);
  const toggle = (line: number, target: PlayTarget): void => {
    if (playing === line) usePlayer.getState().close();
    else start(line, target);
  };
  const playSoon = useCallback(
    (line: number, target: PlayTarget): void => {
      clearTimeout(soon.current);
      soon.current = setTimeout(() => start(line, target), AGAIN_MS);
    },
    [start],
  );
  useEffect(() => () => clearTimeout(soon.current), []);

  useEffect(() => {
    if (playing === undefined) return;
    let last: ReturnType<typeof setTimeout> | undefined;
    const look = setInterval(() => {
      const { preset, playback } = usePlayer.getState();
      // Closed, or stopped by the person, who has it now.
      if (preset === undefined || (playback && !playback.playing && !playback.ended)) return setPlaying(undefined);
      if (playback?.ended) last ??= setTimeout(() => usePlayer.getState().close(), LAST_MS);
    }, LOOK_MS);
    return () => {
      clearInterval(look);
      clearTimeout(last);
    };
  }, [playing]);

  return { targets, running, playing, toggle, playSoon };
}
