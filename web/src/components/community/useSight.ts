import { useCallback, useEffect, useState, type RefCallback } from 'react';
import { motionIsFull, useUi } from '../../store/ui';

export interface Sight<T extends Element> {
  /** A callback ref: the element may show up after the first render. */
  ref: RefCallback<T>;
  /** Was inside the screen at least once: what is drawn once stays drawn. */
  seen: boolean;
  /** Inside the screen and the person asked for full motion. */
  playing: boolean;
}

/** Whether a card is in sight: its preview draws only once seen, and moves only while in sight and with full motion. */
export function useSight<T extends Element>(): Sight<T> {
  const [element, setElement] = useState<T | null>(null);
  const fallback = typeof IntersectionObserver === 'undefined';
  const [inSight, setInSight] = useState(fallback);
  const [seen, setSeen] = useState(fallback);
  const full = motionIsFull(useUi((s) => s.motion));
  const ref = useCallback((node: T | null) => setElement(node), []);
  useEffect(() => {
    if (!element || typeof IntersectionObserver === 'undefined') return;
    const sight = new IntersectionObserver((entries) => {
      const visible = entries.at(-1)?.isIntersecting === true;
      setInSight(visible);
      if (visible) setSeen(true);
    });
    sight.observe(element);
    return () => sight.disconnect();
  }, [element]);
  return { ref, seen, playing: inSight && full };
}
