import { useEffect, useState } from 'react';
import { cloud, type ApiToken } from '../../api/cloud';

export const TOKENS_POLL_MS = 3000;

interface LiveTokens {
  known: readonly ApiToken[];
  /** Made since the first look: the agent the user connects now. One that starts shows up as used. */
  fresh: readonly ApiToken[];
}

/** The personal tokens of the user, read again and again while `on`. */
export function useLiveTokens(on: boolean): LiveTokens {
  const [first, setFirst] = useState<ReadonlySet<string> | undefined>(undefined);
  const [known, setKnown] = useState<readonly ApiToken[]>([]);
  useEffect(() => {
    if (!on) return;
    let live = true;
    let asking = false;
    const ask = async (): Promise<void> => {
      if (asking) return;
      asking = true;
      try {
        const next = await cloud.tokens();
        if (!live) return;
        setFirst((ids) => ids ?? new Set(next.map(({ id }) => id)));
        setKnown(next);
      } catch {
        /* the next turn asks again */
      } finally {
        asking = false;
      }
    };
    void ask();
    const timer = setInterval(() => void ask(), TOKENS_POLL_MS);
    /** The user comes back from the terminal: the timers of a hidden page run late. */
    const back = (): void => void (document.hidden || ask());
    document.addEventListener('visibilitychange', back);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [on]);
  return { known, fresh: first ? known.filter(({ id }) => !first.has(id)) : [] };
}
