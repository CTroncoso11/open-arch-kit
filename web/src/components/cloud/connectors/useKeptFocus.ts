import { useLayoutEffect, useRef, type RefObject } from 'react';

/** The focused control of the box may go away with a change of state: the focus goes to `fallback`, never to the page. */
export function useKeptFocus<T extends HTMLElement>(fallback: RefObject<HTMLElement | null>): RefObject<T | null> {
  const box = useRef<T>(null);
  // Read before the change reaches the page: afterwards the browser has already forgotten what had the focus.
  const active = document.activeElement;
  const held = box.current?.contains(active) ? active : null;
  useLayoutEffect(() => {
    if (held && !held.isConnected && (!document.activeElement || document.activeElement === document.body)) fallback.current?.focus();
  });
  return box;
}
