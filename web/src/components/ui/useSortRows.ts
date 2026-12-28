import { useEffect, useRef, useState, type HTMLAttributes, type RefObject } from 'react';
import { useHeldPointer } from './useHeldPointer';

type RowKey = string | number;

interface Drag {
  key: RowKey;
  /** Where the pointer is; undefined until it moves. */
  y: number | undefined;
  /** The gap the row would land in, from 0 (before the first one) to the number of rows. */
  gap: number;
}

const placeOf = (from: number, gap: number): number => (gap > from ? gap - 1 : gap);

export type DropMark = 'before' | 'after';

export interface SortRows<L extends HTMLElement> {
  list: RefObject<L | null>;
  dragging: number | undefined;
  /** Where the row being dragged would land, seen from row `i`. */
  markOf: (i: number) => DropMark | undefined;
  handle: (i: number) => HTMLAttributes<HTMLElement>;
  /** Moves a row with its button, and the focus goes with it. */
  step: (from: number, to: number) => void;
}

/** Rows, each one with a key that goes with it, that change place by dragging their handle (Esc leaves them as they were) or with a button marked `data-move`. */
export function useSortRows<L extends HTMLElement>(keys: readonly RowKey[], rows: unknown, move: (from: number, to: number) => boolean): SortRows<L> {
  const list = useRef<L>(null);
  const [drag, setDrag] = useState<Drag>();
  const follow = useRef<{ at: number; button: 'up' | 'down' }>(undefined);

  useEffect(() => {
    const to = follow.current;
    follow.current = undefined;
    const row = to && list.current?.children[to.at];
    const target = row?.querySelector<HTMLElement>(`[data-move="${to?.button}"]:not(:disabled)`) ?? row?.querySelector<HTMLElement>('[data-move]:not(:disabled)');
    target?.focus();
  }, [rows]);

  const gapAt = (y: number): number =>
    [...(list.current?.children ?? [])].filter((row) => {
      const box = row.getBoundingClientRect();
      return y > box.top + box.height / 2;
    }).length;

  const from = drag ? keys.indexOf(drag.key) : -1;
  const leave = (): void => setDrag(undefined);
  useHeldPointer(drag !== undefined, {
    move: ({ clientY: y }) => {
      if (!drag) return;
      const gap = gapAt(y);
      setDrag({ ...drag, y, gap });
      list.current?.children[Math.min(gap, keys.length - 1)]?.scrollIntoView({ block: 'nearest' });
    },
    drop: () => {
      leave();
      if (drag?.y === undefined || from < 0) return;
      const to = placeOf(from, gapAt(drag.y));
      if (to !== from) move(from, to);
    },
    cancel: leave,
  });

  return {
    list,
    dragging: from < 0 ? undefined : from,
    markOf: (i) => {
      if (!drag || from < 0 || placeOf(from, drag.gap) === from) return undefined;
      if (drag.gap === i) return 'before';
      return drag.gap === keys.length && i === keys.length - 1 ? 'after' : undefined;
    },
    handle: (i) => ({
      onPointerDown: (e) => {
        const key = keys[i];
        if (e.button !== 0 || key === undefined) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ key, y: undefined, gap: i });
      },
    }),
    step: (from, to) => {
      follow.current = { at: to, button: to < from ? 'up' : 'down' };
      if (!move(from, to)) follow.current = undefined;
    },
  };
}
