import { useEffect } from 'react';
import { isTyping } from '../focus';
import { usePlayer } from './store';

/* While something plays the drawing under it is covered, and no key may change it. The panels at its sides keep theirs. */

const PRESSABLE = 'button, a[href], summary, [role="button"], [role="option"], [role="tab"]';
/** What floats over the editor and closes itself with Escape: a panel, only when it has the keyboard. */
const OVER = '[role="menu"], [role="dialog"], dialog[open]';
const isOverOpen = (): boolean => [...document.querySelectorAll(OVER)].some((el) => !el.matches('[data-panel]') || el.contains(document.activeElement));
/** The view, and the list of shortcuts. */
const FREE_KEYS: ReadonlySet<string> = new Set(['f', 'F', '0', '1', '+', '=', '-', '_', '?']);
/** With Ctrl: undo, redo, cut, paste, duplicate, group, choose all, find and the order. A browser has its own for some of them. */
const EDIT_KEYS: ReadonlySet<string> = new Set(['z', 'y', 'x', 'v', 'd', 'g', 'a', 'f', 'b']);
/** With Alt: the code and the palette. */
const FREE_ALT_CODES: ReadonlySet<string> = new Set(['KeyC', 'KeyB']);

const elementAt = (e: KeyboardEvent): Element | null => {
  const [target] = e.composedPath();
  return target instanceof Element ? target : document.activeElement;
};

/** A slider takes no letters. */
const isWriting = (el: Element | null): boolean => !(el instanceof HTMLInputElement && el.type === 'range') && isTyping(el);

const inPlayer = (e: KeyboardEvent): boolean => e.composedPath().some((el) => el instanceof Element && el.matches('[data-player]'));

function togglePlay(): void {
  const { playback } = usePlayer.getState();
  if (!playback?.moves) return;
  if (playback.playing) playback.pause();
  else playback.play();
}

/** What a key does while something plays: `taken` when it was for the player, `held` when it goes nowhere, `free` when it is of others. */
export function playerKey(e: KeyboardEvent): 'taken' | 'held' | 'free' {
  const el = elementAt(e);
  if (e.key === 'Escape') {
    if (!inPlayer(e) && (isWriting(el) || isOverOpen())) return 'free';
    usePlayer.getState().close();
    return 'taken';
  }
  if (isWriting(el)) return 'free';
  if (e.ctrlKey || e.metaKey) return EDIT_KEYS.has(e.key.toLowerCase()) ? 'taken' : 'free';
  if (e.altKey) return FREE_ALT_CODES.has(e.code) ? 'free' : 'taken';
  if (e.key === ' ') {
    if (el?.closest(PRESSABLE)) return 'held';
    if (!e.repeat) togglePlay();
    return 'taken';
  }
  return FREE_KEYS.has(e.key) ? 'free' : 'held';
}

/**
 * The keys of the canvas and of the editor are heard on the window: these are stopped on the page, one step before, where what
 * has the keyboard has already had its turn.
 */
export function usePlayerKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || e.isComposing) return;
      const what = playerKey(e);
      if (what === 'free') return;
      e.stopPropagation();
      if (what === 'taken') e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}
