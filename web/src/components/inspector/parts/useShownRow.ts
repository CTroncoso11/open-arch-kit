import { useEffect, useRef, type RefObject } from 'react';

/** Brings into view the row of what is selected on the canvas: the one with `data-on`. */
export function useShownRow(path: string): RefObject<HTMLDivElement | null> {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (path !== '') list.current?.querySelector('[data-on]')?.scrollIntoView({ block: 'nearest' });
  }, [path]);
  return list;
}
