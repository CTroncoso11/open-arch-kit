import { useEffect } from 'react';
import { useUi } from '../../store/ui';

const isField = (el: EventTarget | null): boolean => el instanceof HTMLElement && (el.isContentEditable || el.closest('input, textarea, select, .cm-editor') !== null);

/** The «?» key (outside text fields) opens the shortcut sheet. */
export function useHelpKey(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || isField(e.target)) return;
      e.preventDefault();
      useUi.getState().setShortcutsOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
