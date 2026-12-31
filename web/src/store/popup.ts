import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { create } from 'zustand';
import { useDismissOnPress } from '../components/ui/usePopover';

/** What opens over the canvas from a button of the editor. One at a time: opening one closes the other. */
type PopupId = 'pages' | 'menu' | 'account' | 'export' | 'add' | 'panels' | 'order' | 'fill' | 'search' | 'send';

interface PopupState {
  open: PopupId | undefined;
  show: (id: PopupId | undefined) => void;
  toggle: (id: PopupId) => void;
}

export const usePopups = create<PopupState>()((set) => ({
  open: undefined,
  show: (open) => set({ open }),
  toggle: (id) => set((s) => ({ open: s.open === id ? undefined : id })),
}));

/** What had the keyboard when something opened; for a row of a menu, which goes away, the button of that menu. */
export function openerNow(): HTMLElement | null {
  const active = document.activeElement;
  const trigger = active?.closest('[role="menu"]')?.parentElement?.querySelector<HTMLElement>('[aria-haspopup]');
  return trigger ?? (active instanceof HTMLElement ? active : null);
}

export interface Popup<T extends HTMLElement> {
  open: boolean;
  close: () => void;
  toggle: () => void;
  /** Holds the trigger and the popup: a press outside it, or Escape, closes the popup. */
  root: RefObject<T | null>;
}

export function usePopup<T extends HTMLElement = HTMLDivElement>(id: PopupId): Popup<T> {
  const open = usePopups((s) => s.open === id);
  const root = useRef<T>(null);
  const close = useCallback(() => {
    if (usePopups.getState().open === id) usePopups.getState().show(undefined);
  }, [id]);
  const toggle = useCallback(() => usePopups.getState().toggle(id), [id]);
  useDismissOnPress(open, root, close);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      close();
      root.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, close]);
  return { open, close, toggle, root };
}
