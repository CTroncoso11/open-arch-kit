import { activeCanvas } from '../registry';
import { usePlayer } from './store';

/* Who had the keyboard when something started to play. The dock changes at once, so it is noted before React draws. */

let opener: Element | null = null;

usePlayer.subscribe((s, prev) => {
  if (s.preset !== undefined && prev.preset === undefined) opener = document.activeElement;
});

const buttonOf = (action: string | undefined): HTMLElement | undefined => (action === undefined ? undefined : (document.querySelector<HTMLElement>(`[data-action="${action}"]:not(:disabled)`) ?? undefined));

/** Gives the keyboard back to who opened the player, or to the button that took its place; not when the person has already gone somewhere else. */
export function focusOpener(): void {
  const { activeElement, body } = document;
  if (usePlayer.getState().preset !== undefined || (activeElement !== null && activeElement !== body && !(activeElement instanceof HTMLIFrameElement))) return;
  const from = opener;
  opener = null;
  if (from instanceof HTMLElement && from !== body && from.isConnected) return from.focus({ preventScroll: true });
  const button = buttonOf(from instanceof HTMLElement ? from.dataset.action : undefined) ?? buttonOf('play');
  if (button) button.focus({ preventScroll: true });
  else activeCanvas()?.focus?.();
}
