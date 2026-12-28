import { useEffect, useLayoutEffect, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react';
import { panelFrameTexts } from '../../../../../src/i18n/isle-panels.ts';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import { EDGE, MIN_WRITING, motionIsFull, OVER_DOCK, OVER_SHEET, PHONE_EDGE, SHEET_SIZES, sheetHeights, useLayout, useUi, type SheetSize } from '../../../store/ui';
import { useDockHeight } from '../../canvas/player/dock-shape';
import { GROW } from '../../ui/Morph';
import { PanelFrame, type PanelFrameProps } from './PanelHeader';
import { useFloating, type PanelPresence } from './presence';
import { useSheetDrag } from './sheet-drag';

const DOWN: Keyframe = { opacity: 0, transform: 'translateY(40px) scale(.96)' };
const RIGHT: Keyframe = { opacity: 0, transform: 'translateX(40px) scale(.96)' };
const RISE_MS = 420;
/** Both lines of the box: its height has them inside. */
const LINES = 2;

/** What a press on the handle does. */
const PRESSED: Record<SheetSize, SheetSize> = { peek: 'half', half: 'tall', tall: 'half' };
const ARROWS: Readonly<Record<string, 1 | -1>> = { ArrowUp: 1, ArrowDown: -1 };

interface SheetProps extends PanelFrameProps, PanelPresence {
  away?: boolean;
}

/**
 * A panel on a phone: an island over the dock, with three heights. The drawing over it can still be used, so it is not modal.
 * With the phone on its side there is no height for that: it stands at the right.
 */
export function Sheet({ title, closeLabel, children, away = false, ...presence }: SheetProps) {
  const texts = panelFrameTexts();
  const { onClose, isLeaving = false } = presence;
  const { aside, sheet: height } = useLayout();
  const isAside = aside > 0;
  const from = isAside ? RIGHT : DOWN;
  const { box, onKeyDown, ownPresses } = useFloating({ ...presence, covers: false, away: from });
  const dock = useDockHeight();
  const viewportHeight = useUi((s) => s.viewportHeight);
  const peek = useUi((s) => s.peek);
  const size = useUi((s) => s.sheet);
  const isMoving = motionIsFull(useUi((s) => s.motion));
  const { setSheet } = useUi.getState();
  const heights = sheetHeights(viewportHeight, peek);
  const isCoding = useUi((s) => s.keyboard) > 0 && !isAside;
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [grip, setGrip] = useState<HTMLElement | null>(null);
  const [isWriting, setWriting] = useState(false);
  const covered = useKeyboardHeight();
  // The keyboard can also be for a text of the drawing: then the sheet stays under it.
  const keyboard = isWriting ? covered : 0;
  const { isDragging, wasDragged } = useSheetDrag({ box, grip: isAside ? null : grip, heights, onSize: setSheet, onClose });
  const isFolded = !isAside && size === 'peek' && !isDragging;

  useLayoutEffect(() => {
    if (motionIsFull(useUi.getState().motion)) box.current?.animate?.([from, { opacity: 1, transform: 'none' }], { duration: RISE_MS, easing: GROW });
  }, [box, from]);

  useLayoutEffect(() => {
    if (!head) return;
    const measure = (): void => {
      if (head.offsetHeight > 0) useUi.setState({ peek: head.offsetHeight + LINES });
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(head);
    return () => sizes.disconnect();
  }, [head]);

  useLayoutEffect(() => {
    if (isFolded && box.current?.querySelector('[data-panel-body]')?.contains(document.activeElement)) box.current.focus({ preventScroll: true });
  }, [isFolded, box]);

  useEffect(() => {
    const field = document.activeElement;
    if (keyboard > 0 && box.current?.contains(field)) field?.scrollIntoView({ block: 'nearest' });
  }, [keyboard, box]);

  const onHandleKey = (e: KeyboardEvent): void => {
    const by = ARROWS[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const next = SHEET_SIZES[SHEET_SIZES.indexOf(size) + by];
    if (next) setSheet(next);
  };
  const isTall = size === 'tall';
  const handle = (
    <button
      type="button"
      data-handle
      aria-label={isTall ? texts.shorter : texts.taller}
      aria-expanded={size !== 'peek'}
      onClick={() => !wasDragged() && setSheet(PRESSED[size])}
      onKeyDown={onHandleKey}
      className="group relative z-1 -mb-[22px] flex h-11 w-full cursor-grab touch-none items-start justify-center pt-[8.5px] outline-none active:cursor-grabbing"
    >
      <span aria-hidden className="h-[5px] w-[42px] rounded-full bg-steel/60 transition-[width,background-color] duration-200 ease-grow group-focus-visible:w-24 group-focus-visible:bg-brand" />
    </button>
  );

  const over = keyboard + OVER_DOCK;
  const place: CSSProperties = isAside
    ? { width: aside, right: `calc(${PHONE_EDGE}px + env(safe-area-inset-right))`, top: PHONE_EDGE, bottom: keyboard > 0 ? over : `calc(${PHONE_EDGE}px + env(safe-area-inset-bottom))` }
    : {
        left: PHONE_EDGE,
        right: PHONE_EDGE,
        top: keyboard > 0 && viewportHeight - over - OVER_SHEET < MIN_WRITING ? PHONE_EDGE : OVER_SHEET,
        bottom: keyboard > 0 ? over : `calc(${EDGE + dock + OVER_DOCK}px + env(safe-area-inset-bottom))`,
      };

  return (
    <div
      className="pointer-events-none fixed z-35"
      style={place}
      hidden={away}
      onKeyDown={onKeyDown}
      onFocus={() => setWriting(true)}
      onBlur={(e: FocusEvent) => !e.currentTarget.contains(e.relatedTarget) && setWriting(false)}
      {...ownPresses}
    >
      <div
        ref={box}
        role="dialog"
        aria-label={title}
        data-panel={presence.opener}
        data-size={isAside ? undefined : size}
        tabIndex={-1}
        inert={isLeaving}
        style={isAside ? undefined : { height: isCoding ? height : heights[size] }}
        className={`pointer-events-auto absolute inset-x-0 bottom-0 flex max-h-full flex-col overflow-clip rounded-[26px_26px_26px_10px] border border-transparent bg-white text-ink shadow-isle outline-none dark:border-line ${isAside ? 'top-0' : isMoving ? 'transition-[height] duration-500 ease-grow' : ''}`}
      >
        <PanelFrame title={title} closeLabel={closeLabel} onClose={onClose} isFolded={isFolded} isBare={isCoding} sheet={isAside ? undefined : { head: setHead, grip: setGrip, handle }}>
          {children}
        </PanelFrame>
      </div>
    </div>
  );
}
