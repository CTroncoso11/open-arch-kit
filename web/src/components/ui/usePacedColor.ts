import { useEffect, useMemo, useRef, useState } from 'react';
import { throttle } from '../../hooks/throttle';

/** The picker of the system says every colour that the pointer crosses: the diagram takes one this often. */
export const COLOR_EVERY_MS = 120;

export interface PacedColor {
  /** The colour under the pointer while the diagram does not have it yet. */
  held: string | undefined;
  put: (hex: string) => void;
}

/** Paces what gives a colour while it moves: the first colour goes at once, the ones in between are dropped and the last one always arrives. */
export function usePacedColor(send: (hex: string) => void): PacedColor {
  const [held, setHeld] = useState<string>();
  const pending = useRef<(() => void) | undefined>(undefined);
  const pace = useMemo(() => {
    const flush = (): void => {
      const run = pending.current;
      pending.current = undefined;
      setHeld(undefined);
      run?.();
    };
    return { flush, tick: throttle(flush, COLOR_EVERY_MS) };
  }, []);

  useEffect(
    () => () => {
      pace.tick.cancel();
      pace.flush();
    },
    [pace],
  );

  return {
    held,
    put: (raw) => {
      const hex = raw.toLowerCase();
      // With the element that the picker was opened for, which may not be the selected one when its turn comes.
      pending.current = () => send(hex);
      setHeld(hex);
      pace.tick();
    },
  };
}
