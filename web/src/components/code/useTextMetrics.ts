import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { textMetrics, type TextMetrics } from './caret';

/** Before the first measure, and where there is nothing to measure. */
const GUESS: TextMetrics = { x: 10, y: 12, ch: 9, line: 26 };

/** The letters are not the same size on a phone and on a desktop, nor before and after their font comes: they are measured. */
export function useTextMetrics(): { mirror: RefObject<HTMLDivElement | null>; metrics: TextMetrics } {
  const mirror = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState(GUESS);
  useLayoutEffect(() => {
    const measure = (): void => {
      if (!mirror.current) return;
      const next = textMetrics(mirror.current);
      if (next.line > 0) setMetrics((old) => (old.x === next.x && old.y === next.y && old.ch === next.ch && old.line === next.line ? old : next));
    };
    measure();
    void document.fonts?.ready.then(measure);
    const pointer = window.matchMedia?.('(pointer: coarse)');
    pointer?.addEventListener('change', measure);
    return () => pointer?.removeEventListener('change', measure);
  }, []);
  return { mirror, metrics };
}
