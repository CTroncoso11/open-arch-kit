import { useLayoutEffect, useRef, type RefObject } from 'react';
import { patchLines } from './patch-lines';

/** An element whose lines are written by hand, only the ones that changed. */
export function usePatchedLines<T extends HTMLElement>(lines: readonly string[]): RefObject<T | null> {
  const host = useRef<T>(null);
  const shown = useRef<readonly string[]>([]);
  useLayoutEffect(() => {
    if (host.current) patchLines(host.current, shown.current, lines);
    shown.current = lines;
  }, [lines]);
  return host;
}
