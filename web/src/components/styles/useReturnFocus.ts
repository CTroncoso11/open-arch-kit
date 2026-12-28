import { useEffect, useRef, type RefObject } from 'react';

/** For the button that opens a form in its place: it gets the keyboard back when the form goes away. */
export function useReturnFocus(open: boolean): RefObject<HTMLButtonElement | null> {
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) button.current?.focus();
    was.current = open;
  }, [open]);
  return button;
}
