import { useEffect, useRef, useState, type RefObject } from 'react';
import { motionIsFull, useUi } from '../store/ui';

/** Whether a sample moves: while it can be seen, and never with reduced motion. */
export function useInSight<T extends Element>(): { ref: RefObject<T | null>; playing: boolean } {
  const ref = useRef<T>(null);
  const [isSeen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  const full = motionIsFull(useUi((s) => s.motion));
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const sight = new IntersectionObserver((entries) => setSeen(entries.at(-1)?.isIntersecting === true));
    sight.observe(el);
    return () => sight.disconnect();
  }, []);
  return { ref, playing: isSeen && full };
}
