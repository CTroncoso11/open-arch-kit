import { useEffect, useRef } from 'react';

/** Gives the keyboard back to what opened a dialog when it closes. */
export function useRestoreFocus(open: boolean): void {
  const before = useRef<HTMLElement | null>(null);
  const was = useRef(false);
  if (open && !was.current) {
    const active = typeof document === 'undefined' ? null : document.activeElement;
    before.current = active instanceof HTMLElement ? active : null;
  }
  useEffect(() => {
    if (was.current && !open) before.current?.focus();
    was.current = open;
  }, [open]);
}
