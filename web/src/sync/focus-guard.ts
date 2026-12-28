import { useTimeline } from '../components/canvas/player/timeline-store';
import { useUi } from '../store/ui';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

/** Fields of the panels that a shown remote change can unmount (the code editor stays). */
const FIELD = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
/** How long keys typed for the removed field stay away from the canvas shortcuts. */
export const LOST_FIELD_KEYS_MS = 1000;
export const LOST_FIELD_NOTICE = panelTexts().sync.lostField;

let releaseKeys: (() => void) | undefined;

const focusedField = (): HTMLElement | undefined => {
  const el = typeof document === 'undefined' ? null : document.activeElement;
  return el instanceof HTMLElement && el.matches(FIELD) ? el : undefined;
};

const onNothing = (): boolean => {
  const el = document.activeElement;
  return el === null || el === document.body || el === document.documentElement;
};

/**
 * A key without modifiers is a canvas shortcut (R, O, Delete…) once focus falls on the page: the user was typing in the
 * field, so those keys go nowhere until a pause, a click or another focus says what the user wants next.
 */
function holdKeys(): void {
  releaseKeys?.();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const release = (): void => {
    clearTimeout(timer);
    window.removeEventListener('keydown', swallow, true);
    window.removeEventListener('pointerdown', release, true);
    window.removeEventListener('focusin', release, true);
    if (releaseKeys === release) releaseKeys = undefined;
  };
  const wait = (): void => {
    clearTimeout(timer);
    timer = setTimeout(release, LOST_FIELD_KEYS_MS);
  };
  /** Each swallowed key restarts the wait: the rest of the word being typed goes nowhere too. */
  function swallow(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey || !onNothing()) return;
    e.stopPropagation();
    wait();
  }
  wait();
  window.addEventListener('keydown', swallow, true);
  window.addEventListener('pointerdown', release, true);
  window.addEventListener('focusin', release, true);
  releaseKeys = release;
}

/**
 * Call before showing a remote change; call what it returns right after. When the change removed the field the user
 * was typing in (another person deleted the element) or the action that was open, says so. The next keys do not become
 * canvas shortcuts, also when the field only went to another place with its action.
 */
export function watchFocusedField(): () => void {
  const field = focusedField();
  const action = useTimeline.getState().chosen;
  if (!field && !action) return () => undefined;
  const ofAction = action !== undefined && field?.closest('[data-action]') != null;
  return () => {
    const isOpen = useTimeline.getState().chosen !== undefined;
    setTimeout(() => {
      const isLost = field !== undefined && !field.isConnected && onNothing();
      if (isLost) holdKeys();
      if ((action && !isOpen) || (isLost && !ofAction)) useUi.getState().notify(LOST_FIELD_NOTICE);
    }, 0);
  };
}
