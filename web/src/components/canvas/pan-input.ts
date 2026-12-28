import { isTyping } from './focus';

const MIDDLE = 1;
const RIGHT = 2;

interface PressLike {
  button: number;
}

/** Buttons that move the view: the right and the middle one, or any with the space bar held. */
export const isPanButton = (e: PressLike, space: boolean): boolean => e.button === MIDDLE || e.button === RIGHT || (space && e.button === 0);

export const isRightButton = (e: PressLike): boolean => e.button === RIGHT;

const PRESSABLE = 'button, a[href], summary, [role="button"], [role="menuitem"], [role="radio"], [role="tab"], [role="option"]';

/** Space on a focused button or link presses it: only elsewhere it is the canvas's. */
function forCanvas(e: KeyboardEvent): boolean {
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return false;
  return !e.view?.document.activeElement?.closest(PRESSABLE);
}

/**
 * Whether the space bar is held, for dragging the view with the left button. Keys typed in a preview frame are
 * forwarded to the app window (keydown only), so the release is heard in every window given to `listen`.
 */
export class SpaceBar {
  held = false;

  constructor(private readonly changed: () => void) {}

  private set(held: boolean): void {
    if (this.held === held) return;
    this.held = held;
    this.changed();
  }

  /** The app window: `enabled` says whether there is a drawing to move. */
  press(win: Window, enabled: () => boolean): () => void {
    const down = (e: KeyboardEvent): void => {
      if (!enabled() || !forCanvas(e)) return;
      e.preventDefault();
      this.set(true);
    };
    win.addEventListener('keydown', down);
    const stop = this.listen(win);
    return () => {
      win.removeEventListener('keydown', down);
      stop();
    };
  }

  listen(win: Window): () => void {
    const up = (e: KeyboardEvent): void => {
      if (e.key === ' ') this.set(false);
    };
    const away = (): void => this.set(false);
    win.addEventListener('keyup', up);
    win.addEventListener('blur', away);
    return () => {
      win.removeEventListener('keyup', up);
      win.removeEventListener('blur', away);
    };
  }
}
