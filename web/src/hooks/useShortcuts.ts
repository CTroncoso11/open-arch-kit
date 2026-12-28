import { useEffect } from 'react';
import { isPublicRoute, parseRoute } from '../components/cloud/route';
import { stepFile } from '../components/shell/navigation';
import { useDoc } from '../store/doc';
import { usePopups } from '../store/popup';
import { useSelection } from '../store/selection';
import { useUi } from '../store/ui';
import { isCollab } from '../sync/mode';

const isField = (el: EventTarget | null): boolean => {
  const target = el instanceof Element ? el : document.activeElement;
  return target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select') !== null);
};

/** The fields without letters of their own to undo. */
const isLetterless = (el: EventTarget | null): boolean => el instanceof Element && el.matches('input:is([type="range"], [type="color"], [type="checkbox"], [type="radio"])');

const focusPaletteSearch = (): void => {
  const input = document.querySelector<HTMLInputElement>('[data-palette-search]');
  if (!input || input.disabled) return;
  input.focus();
  input.select();
};

/** The community and the legal pages cover the open diagram: its keys would change what nobody sees, and take the arrows from the page. */
const isCovered = (): boolean => isCollab() && isPublicRoute(parseRoute(location.hash));

function onKeyDown(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || isCovered()) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  let act: (() => void) | undefined;

  if (mod && !e.altKey && key === 's') act = () => void useDoc.getState().persist();
  else if (mod && !e.altKey && key === 'o') act = useUi.getState().toggleFilesOpen;
  else if (e.altKey && !mod && e.code === 'KeyC') act = useUi.getState().toggleCode;
  else if (e.altKey && !mod && e.code === 'KeyB') act = useUi.getState().togglePalette;
  else if (isField(e.target) && !(mod && isLetterless(e.target))) return;
  else if (mod && !e.altKey && key === 'z') act = e.shiftKey ? useDoc.getState().redo : useDoc.getState().undo;
  else if (mod && !e.altKey && key === 'y') act = useDoc.getState().redo;
  else if (!mod && !e.altKey && e.key === '/') act = focusPaletteSearch;
  else if (!mod && !e.altKey && !e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && useSelection.getState().selection.kind === 'none') {
    act = () => stepFile(e.key === 'ArrowDown' ? 1 : -1);
  }

  if (!act) return;
  e.preventDefault();
  act();
}

/** Opens and closes the search of actions, which only a workbench has. */
export const SEARCH_KEYS = 'Ctrl K';

/** Heard before the field or the code editor that has the focus: on a Mac, Ctrl K would delete the rest of the line. */
function onSearchKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.isComposing || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== 'KeyK') return;
  if (!document.querySelector('[data-workbench]') || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  e.stopPropagation();
  if (!e.repeat) usePopups.getState().toggle('search');
}

export function useShortcuts(): void {
  useEffect(() => {
    window.addEventListener('keydown', onSearchKey, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onSearchKey, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
