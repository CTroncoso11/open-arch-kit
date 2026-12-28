import { useEffect } from 'react';
import { useAssist } from '../store/assist';

export function isAssistShortcut(e: KeyboardEvent): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyJ';
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || !isAssistShortcut(e)) return;
  e.preventDefault();
  useAssist.getState().toggle();
}

/** Ctrl/Cmd+J opens and closes the assistant panel, also while typing in a field. */
export function useAssistKey(): void {
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
