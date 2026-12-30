import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { ActionButton } from '../../ui/Isle';
import { activeCanvas } from '../../canvas/registry';
import { useActions } from '../actions/catalog';
import type { ActionId } from '../actions/types';

export const DRAW_IDS = ['select', 'rect', 'ellipse', 'diamond', 'text', 'arrow', 'comment'] as const satisfies readonly ActionId[];

export const PANEL_IDS = ['code', 'props', 'styles', 'comments', 'review', 'steps'] as const satisfies readonly ActionId[];

export const isDrawTool = (id: ActionId): boolean => DRAW_IDS.some((tool) => tool === id);

/** Ink on the sliding highlight, which already paints what is under the button. */
export const CHOSEN = 'text-on-ember! hover:enabled:bg-transparent!';

/** A tool chosen with the mouse leaves the keyboard on the drawing; with the keyboard it stays on the button. */
export const backToCanvas = (e: MouseEvent): void => {
  if (e.detail > 0) activeCanvas()?.focus?.();
};

/** A drawing tool, or the shapes palette, on a dock. */
export function ToolButton({ id }: { id: ActionId }) {
  const action = useActions()[id];
  const isTool = isDrawTool(id);
  const isChosen = isTool && action.on === true;
  return (
    <ActionButton
      action={action}
      surface="dock"
      highlighted
      className={isChosen ? CHOSEN : action.on ? 'bg-on-bar/15' : ''}
      data-chosen={isChosen || undefined}
      onClickCapture={isTool ? backToCanvas : undefined}
    />
  );
}

function placeIn(el: HTMLElement, box: HTMLElement): Record<'left' | 'top' | 'width' | 'height', string> {
  let x = 0;
  let y = 0;
  for (let at: Element | null = el; at instanceof HTMLElement && at !== box; at = at.offsetParent) {
    x += at.offsetLeft;
    y += at.offsetTop;
  }
  return { left: `${x}px`, top: `${y}px`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px` };
}

/** The one orange mark under the `data-chosen` button of the bar it is in, which has to be positioned: it slides from the last one. */
export function Highlight() {
  // Drawn again with every change of the actions: which button is chosen comes from them.
  useActions();
  const mark = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const el = mark.current;
    // A child is placed before the `ref` of its box is set.
    const holder = el?.parentElement;
    if (!el || !holder) return;
    const place = (): void => {
      const chosen = holder.querySelector<HTMLElement>('[data-chosen]');
      el.hidden = !chosen;
      if (!chosen) return;
      Object.assign(el.style, placeIn(chosen, holder));
      // The first place is taken without sliding to it.
      if (el.dataset.set === undefined) {
        void el.offsetWidth;
        el.dataset.set = '';
      }
    };
    place();
    if (typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(place);
    sizes.observe(holder);
    return () => sizes.disconnect();
  });

  return <span ref={mark} aria-hidden data-highlight className="pointer-events-none absolute rounded-xl bg-ember duration-[260ms] ease-grow data-[set]:transition-[left,top,width,height]" />;
}
