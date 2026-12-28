import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type RefObject } from 'react';
import { shallow } from 'zustand/shallow';
import { openerNow } from '../../../store/popup';
import { motionIsFull, useUi } from '../../../store/ui';
import { activeCanvas } from '../../canvas/registry';
import { GROW } from '../../ui/Morph';
import type { ActionId } from '../actions/types';

const LEAVE_MS = 200;
/** What is written in or picked from: Escape leaves it before it closes anything. With `data-closes` the panel is only that field, and closes at once. */
const FIELD = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"]), textarea:not([data-closes]), select, [contenteditable="true"]';

export interface Kept<T> {
  shown: T | undefined;
  isLeaving: boolean;
  forget: () => void;
}

/** Keeps the last thing that was wanted until whoever shows it says that it is gone. */
export function useKept<T extends object>(wanted: T | undefined): Kept<T> {
  const [kept, setKept] = useState(wanted);
  if (wanted && !shallow(wanted, kept)) setKept(wanted);
  const forget = useCallback(() => setKept(undefined), []);
  return { shown: wanted ?? kept, isLeaving: wanted === undefined && kept !== undefined, forget };
}

/** What a card or a sheet needs to appear, to close and to give the keyboard back. */
export interface PanelPresence {
  /** The action that opens it, whose button, or else that of the menu that has it, takes the keyboard when what opened it is not there any more. */
  opener: ActionId;
  onClose: () => void;
  isLeaving?: boolean;
  onGone?: () => void;
}

interface FloatingInput extends PanelPresence {
  /** Nothing under it can be used: it takes the keyboard, and Escape closes it from anywhere. */
  covers: boolean;
  /** Where it goes when it closes. */
  away: Keyframe;
}

const isVisible = (el: Element): boolean => el.isConnected && (typeof el.checkVisibility !== 'function' || el.checkVisibility({ visibilityProperty: true }));

function giveFocusBack(opener: Element | null, action: ActionId): void {
  const buttons = [opener, ...document.querySelectorAll(`[data-action="${action}"]`), ...document.querySelectorAll('[data-opens="panels"]')];
  const canTake = (el: Element | null): boolean => el instanceof HTMLElement && el !== document.body && isVisible(el) && !el.matches(':disabled');
  const next = buttons.find(canTake);
  if (next instanceof HTMLElement) return next.focus({ preventScroll: true });
  activeCanvas()?.focus?.();
  // While something plays neither button is there, and the drawing under it takes no keyboard: the dock does.
  const spare = [...document.querySelectorAll('[data-dock] button')].find(canTake);
  if (document.activeElement === document.body && spare instanceof HTMLElement) spare.focus({ preventScroll: true });
}

type OwnPresses = Pick<ComponentProps<'div'>, 'onPointerDownCapture' | 'onClickCapture'>;

export interface Floating {
  /** For the root of the panel. A tap on the drawing can bring the panel back under the finger: the click of that tap is not for it. */
  ownPresses: OwnPresses;
  box: RefObject<HTMLDivElement | null>;
  onKeyDown: (e: KeyboardEvent) => void;
}

export function useFloating({ opener, onClose, isLeaving = false, onGone, covers, away }: FloatingInput): Floating {
  const box = useRef<HTMLDivElement>(null);
  const [pressed] = useState(openerNow);
  const latest = useRef({ opener, onClose, onGone, away });
  useLayoutEffect(() => {
    latest.current = { opener, onClose, onGone, away };
  });

  useEffect(() => {
    if (covers && !box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true });
  }, [covers]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!isLeaving || !el) return;
    const { activeElement } = document;
    if (el.contains(activeElement) || !activeElement || activeElement === document.body) giveFocusBack(pressed, latest.current.opener);
    const gone = (): void => latest.current.onGone?.();
    if (typeof el.animate !== 'function' || !motionIsFull(useUi.getState().motion)) return gone();
    const leaving = el.animate([{}, latest.current.away], { duration: LEAVE_MS, easing: GROW, fill: 'forwards' });
    leaving.onfinish = gone;
    return () => leaving.cancel();
  }, [isLeaving, pressed]);

  useEffect(() => {
    if (!covers || isLeaving) return;
    const onKey = (e: globalThis.KeyboardEvent): void => {
      const { target } = e;
      if (e.key !== 'Escape' || e.defaultPrevented || !box.current || box.current.closest('[hidden]')) return;
      if (target instanceof Element && (box.current.contains(target) || target.closest('dialog[open], [data-focus-popup]'))) return;
      e.preventDefault();
      latest.current.onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [covers, isLeaving]);

  const onKeyDown = (e: KeyboardEvent): void => {
    const { target } = e;
    if (e.key !== 'Escape' || isLeaving || (target instanceof Element && target.closest('dialog[open]'))) return;
    const isField = target instanceof Element && target.matches(FIELD);
    // The menus of the panel listen on the document: this one is the last there, so it only acts when none of them did.
    document.addEventListener(
      'keydown',
      (last) => {
        if (last.defaultPrevented) return;
        last.preventDefault();
        last.stopPropagation();
        if (isField) box.current?.focus({ preventScroll: true });
        else latest.current.onClose();
      },
      { once: true },
    );
  };
  const isPressed = useRef(false);
  const ownPresses: OwnPresses = {
    onPointerDownCapture: () => {
      isPressed.current = true;
    },
    onClickCapture: (e) => {
      if (e.detail > 0 && !isPressed.current) e.stopPropagation();
      // The click on a label sends another one to its field right away, and it is of the same press.
      setTimeout(() => (isPressed.current = false));
    },
  };
  return { box, onKeyDown, ownPresses };
}
