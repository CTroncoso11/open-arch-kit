import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { useCanvas } from '../../../store/canvas';
import type { Selection } from '../../../store/selected';
import { useSelection } from '../../../store/selection';
import { useLayout } from '../../../store/ui';
import { useOrderBar } from '../order-bar';
import { activeCanvas } from '../registry';
import { backOnEscape } from './panel-parts';
import { usePlayer } from './store';
import { useTimeline } from './timeline-store';

/* What the bars that ask for something to press in the drawing have in common. */

/** Hears each press of the drawing, and takes its selection out: the same piece can be pressed again. It starts without what was selected for something else. */
export function usePresses(onPress: (pressed: Selection) => void): void {
  const selection = useSelection((s) => s.selection);
  const press = useRef(onPress);
  press.current = onPress;
  useEffect(() => useSelection.getState().clear(), []);
  useEffect(() => {
    // On the first run the render still has what the effect above has just cleared.
    const { selection: pressed } = useSelection.getState();
    if (pressed.kind === 'none') return;
    press.current(pressed);
    useSelection.getState().clear();
  }, [selection]);
}

/** The same for a new question, which takes the keyboard until it is answered. */
export function usePressed(bar: RefObject<HTMLElement | null>, onPress: (pressed: Selection) => void): void {
  usePresses(onPress);
  useEffect(() => {
    const before = document.activeElement;
    bar.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [bar]);
}

/** Marks on the drawing, made again when it is drawn again or seen at another size. Without `draw` there are none, and those of others stay. */
export function useMarks(draw: ((svg: SVGSVGElement) => void) | undefined, clear: (svg: SVGSVGElement) => void): void {
  const drawn = useCanvas((s) => s.nodeBoxes);
  const zoom = useCanvas((s) => s.zoom);
  // A drag takes them away, also one that changes nothing.
  const isPressing = useOrderBar((s) => s.pressing);
  const clean = useRef(clear);
  clean.current = clear;
  useEffect(() => {
    const svg = activeCanvas()?.svg();
    if (!svg || !draw) return;
    draw(svg);
    return () => clean.current(svg);
  }, [draw, drawn, zoom, isPressing]);
}

/** Hears the keyboard before the canvas does. */
export function useKeysFirst(onKey: (e: KeyboardEvent) => boolean): void {
  useEffect(() => {
    const hear = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || !onKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', hear, true);
    return () => window.removeEventListener('keydown', hear, true);
  });
}

/** Something over the panel has Escape first. */
const isCovered = (): boolean => useTimeline.getState().pick !== undefined || usePlayer.getState().preset !== undefined;

/** What Escape closes now, and the button that opened it. */
export interface OpenLevel {
  door?: HTMLElement | null | undefined;
  close: () => void;
}

/** Escape goes back one level in a panel, wherever the keyboard is; with nothing open it is for the panel. `root` is inside of what gets the listener. */
export function useGoBack(root: RefObject<HTMLElement | null>, levelNow: () => OpenLevel | undefined): (e: ReactKeyboardEvent<HTMLElement>) => void {
  const { mobile } = useLayout();
  // Safari gives the keyboard to what holds a button that is pressed, and not to the button. On a phone the panel has it also when nothing else does.
  useKeysFirst((e) => {
    const { target } = e;
    if (e.key !== 'Escape' || !(target instanceof Element) || !root.current || !target.contains(root.current)) return false;
    if (isCovered() || (target === document.body && !mobile)) return false;
    const level = levelNow();
    level?.door?.focus({ preventScroll: true });
    level?.close();
    return level !== undefined;
  });
  return (e) => {
    const level = levelNow();
    if (level) backOnEscape(e, level.door, level.close);
  };
}
