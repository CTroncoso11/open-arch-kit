import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

/** The side of the window that a panel belongs to. */
export type PanelSide = 'left' | 'right';

const KEY_STEP = 16;

export interface Resizing {
  label: string;
  width: number;
  min: number;
  max: number;
  onWidth: (width: number) => void;
}

/** The inner edge of a docked card: dragged, or moved with the arrows, it changes its width. It takes the gap beside the card. */
export function ResizeEdge({ side, label, width, min, max, onWidth }: Resizing & { side: PanelSide }) {
  const drag = useRef<{ x: number; width: number }>(undefined);
  const outwards = side === 'left' ? 1 : -1;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    drag.current = { x: e.clientX, width };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = ({ clientX }: PointerEvent): void => {
    if (drag.current) onWidth(drag.current.width + outwards * (clientX - drag.current.x));
  };
  const end = (): void => {
    drag.current = undefined;
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const next = { ArrowLeft: width - outwards * KEY_STEP, ArrowRight: width + outwards * KEY_STEP, Home: min, End: max }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onWidth(next);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      className={`absolute inset-y-4 grid w-3 cursor-col-resize touch-none place-items-center outline-none before:h-10 before:w-1 before:rounded-full before:bg-steel before:opacity-0 before:transition-[opacity,height] before:duration-[260ms] before:ease-grow hover:before:opacity-100 focus-visible:before:h-24 focus-visible:before:bg-brand focus-visible:before:opacity-100 active:before:h-24 active:before:opacity-100 pointer-coarse:before:opacity-60 ${side === 'left' ? '-right-3' : '-left-3'}`}
    />
  );
}
