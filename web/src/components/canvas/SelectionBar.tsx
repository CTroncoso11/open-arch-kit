import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { islesTexts } from '../../../../src/i18n/isles.ts';
import { useCommentable, useDoc, useEditable } from '../../store/doc';
import { usePopups } from '../../store/popup';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { useLayout } from '../../store/ui';
import { useContextMenu } from './context-menu';
import { useLabelEdit } from './label-edit';
import { useNextMenu } from './next-menu';
import { orderBarVisible, placeBar, useOrderBar } from './order-bar';
import { usePlayer } from './player/store';
import { activeCanvas } from './registry';
import { keepKeyboard, SelectionButtons } from './SelectionPopups';

/** The tallest popup: the colours with the field for any of them. */
const POPUP_ROOM = 260;

/** Arrows walk the buttons of the bar; inside a popup the keys are its own, and Escape closes it first. */
function moveFocus(e: KeyboardEvent<HTMLDivElement>): void {
  if (e.key === 'Escape') {
    if (usePopups.getState().open !== undefined) return;
    e.preventDefault();
    activeCanvas()?.focus?.();
    return;
  }
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-bar]:not(:disabled)')];
  const at = all.findIndex((el) => el === document.activeElement);
  if (at < 0) return;
  e.preventDefault();
  all[(at + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length]?.focus();
}

interface Place {
  left: number;
  top: number;
  /** The bar is under the selection: it grows from its top edge. */
  below: boolean;
  /** There is room over the bar for a popup. */
  roomAbove: boolean;
}

function FloatingBar() {
  const { rect, pressing, handles } = useOrderBar();
  const selection = useSelection((s) => s.selection);
  const tool = useTools((s) => s.tool);
  const textEditing = useTools((s) => s.textEdit !== undefined);
  const labelEditing = useLabelEdit((s) => s.edit !== undefined);
  const nextOpen = useNextMenu((s) => s.menu !== undefined);
  const contextOpen = useContextMenu((s) => s.menu !== undefined);
  const isPlaying = usePlayer((s) => s.preset !== undefined);
  const commentable = useCommentable();
  const comparing = useDoc((s) => s.comparing);
  const usable = useEditable() || (commentable && !comparing);
  const { insets } = useLayout();
  const { top, right, bottom, left } = insets;
  const visible = orderBarVisible({ rect, pressing, usable, tool, selection, busy: textEditing || labelEditing || nextOpen || contextOpen || isPlaying });
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<Place>();

  useLayoutEffect(() => {
    const el = root.current;
    const parent = el?.parentElement;
    if (!visible || !rect || !el || !parent) return setAt(undefined);
    const area = { top, right, bottom, left };
    const spot = placeBar(rect, { w: el.offsetWidth, h: el.offsetHeight }, { w: parent.clientWidth, h: parent.clientHeight }, handles, area);
    setAt(spot && { ...spot, below: spot.top > rect.top, roomAbove: spot.top - POPUP_ROOM >= top });
  }, [visible, rect, handles, selection, top, right, bottom, left]);

  if (!visible) return null;
  return (
    <div
      ref={root}
      role="toolbar"
      aria-label={islesTexts().zones.selection}
      aria-orientation="horizontal"
      onKeyDown={moveFocus}
      onMouseDown={keepKeyboard}
      style={{ left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }}
      className={`absolute z-30 w-max rounded-[14px_14px_14px_5px] bg-white p-1 text-ink shadow-isle has-[[aria-expanded=true]]:z-40 ${at?.below ? 'origin-top' : 'origin-bottom'} ${at ? 'animate-grow' : ''}`}
    >
      <SelectionButtons surface="isle" side={at?.roomAbove ? 'up' : 'down'} first={['fill', 'rename']} className="flex items-center gap-0.5" />
    </div>
  );
}

/** Floats over what is selected; on phones the dock holds these actions. */
export function SelectionBar() {
  return useLayout().mobile ? null : <FloatingBar />;
}
