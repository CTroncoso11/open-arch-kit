import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** Sent on the panel window by the canvas: presses inside its iframe never reach this document. */
export const CANVAS_PRESS = 'oak-canvas-press';

export function announceCanvasPress(win: Window | null | undefined): void {
  win?.dispatchEvent(new Event(CANVAS_PRESS));
}

/** While `open`, calls `close` on a press outside `root`, including a press on the canvas. */
export function useDismissOnPress(open: boolean, root: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    const away = (e: Event): void => {
      if (e.type === CANVAS_PRESS || (e.target instanceof Node && !root.current?.contains(e.target))) close();
    };
    document.addEventListener('pointerdown', away);
    window.addEventListener(CANVAS_PRESS, away);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener(CANVAS_PRESS, away);
    };
  }, [open, root, close]);
}

export interface Popover<T extends HTMLElement> {
  open: boolean;
  setOpen: (open: boolean | ((open: boolean) => boolean)) => void;
  /** The element that holds the trigger and the popup: a press outside it, or Escape, closes the popup. */
  root: RefObject<T | null>;
}

/** Open state of a small menu that closes on a press outside or on Escape (which then does nothing else). */
export function usePopover<T extends HTMLElement = HTMLDivElement>(): Popover<T> {
  const [open, setOpen] = useState(false);
  const root = useRef<T>(null);
  const close = useCallback(() => setOpen(false), []);

  useDismissOnPress(open, root, close);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);

  return { open, setOpen, root };
}
