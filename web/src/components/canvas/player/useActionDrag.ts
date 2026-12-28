import { useRef, useState, type HTMLAttributes, type RefObject } from 'react';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { actionAt, dropFor, rowsWithout, samePlace, type ActionPlace } from './action-tree';
import { followAction, type Followed } from './step-ids';
import { sayGone } from './timeline-store';
import { useHeldPointer } from '../../ui/useHeldPointer';

/** How much more to the right each level goes. */
export const INDENT_PX = 14;

interface DropMark {
  to: ActionPlace;
  level: number;
  /** From the top of the list of its step. */
  topPx: number;
}

interface Drag {
  followed: Followed;
  startX: number;
  /** Where the pointer is. */
  x: number;
  y: number;
  mark: DropMark | undefined;
}

export interface ActionDrag {
  dragged: ActionPlace | undefined;
  /** Where the line of a list goes while something is dragged over it. */
  markOf: (step: number) => DropMark | undefined;
  handle: (place: ActionPlace) => HTMLAttributes<HTMLElement>;
}

const isUnder = (path: string, from: string): boolean => path === from || path.startsWith(`${from}.`);
const farFrom = (y: number, { top, bottom }: DOMRect): number => Math.max(top - y, y - bottom, 0);

/** Drags the actions of all the steps inside `root`: up and down changes their order, also to another step, and to the sides their level. Esc leaves them as they were. */
export function useActionDrag(root: RefObject<HTMLElement | null>, steps: readonly AnimateStep[], move: (from: ActionPlace, to: ActionPlace) => void): ActionDrag {
  const [drag, setDrag] = useState<Drag>();
  const latest = useRef(steps);
  latest.current = steps;

  const markAt = (from: ActionPlace, startX: number, x: number, y: number): DropMark | undefined => {
    const lists = [...(root.current?.querySelectorAll<HTMLElement>('[data-action-list]') ?? [])];
    const list = lists.reduce<HTMLElement | undefined>((best, el) => (best && farFrom(y, best.getBoundingClientRect()) <= farFrom(y, el.getBoundingClientRect()) ? best : el), undefined);
    const action = actionAt(latest.current[from.step]?.actions, from.path);
    if (!list || !action) return undefined;
    const step = Number(list.dataset.actionList);
    const mine = from.path.join('.');
    const boxes = [...list.querySelectorAll<HTMLElement>('[data-action]')].filter((el) => step !== from.step || !isUnder(el.dataset.action ?? '', mine)).map((el) => el.getBoundingClientRect());
    const rows = rowsWithout(latest.current[step]?.actions ?? [], step === from.step ? from.path : undefined);
    // The actions of a step that is closed are not seen: it takes the new one after them.
    const isClosed = list.dataset.closed !== undefined;
    const gap = isClosed ? rows.length : boxes.filter((box) => y > box.top + box.height / 2).length;
    const place = dropFor(rows, gap, isClosed ? 1 : from.path.length + Math.round((x - startX) / INDENT_PX), action);
    if (!place) return undefined;
    const top = list.getBoundingClientRect().top;
    return { to: { step, path: place.to }, level: place.level, topPx: (boxes[gap]?.top ?? boxes.at(-1)?.bottom ?? top) - top };
  };

  const from = drag?.followed.action();
  const leave = (): void => setDrag(undefined);
  useHeldPointer(drag !== undefined, {
    move: ({ clientX: x, clientY: y }) => {
      if (drag) setDrag({ ...drag, x, y, mark: from && markAt(from, drag.startX, x, y) });
    },
    drop: () => {
      leave();
      if (!drag?.mark) return;
      if (!from) return sayGone();
      const to = markAt(from, drag.startX, drag.x, drag.y)?.to;
      if (to && !samePlace(to, from)) move(from, to);
    },
    cancel: leave,
  });

  return {
    dragged: from,
    markOf: (step) => (drag?.mark?.to.step === step ? drag.mark : undefined),
    handle: (place) => ({
      onPointerDown: (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ followed: followAction(place), startX: e.clientX, x: e.clientX, y: e.clientY, mark: undefined });
      },
    }),
  };
}
