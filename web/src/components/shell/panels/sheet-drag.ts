import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { SHEET_SIZES, type SheetSize } from '../../../store/ui';

/** Less than this is a press. */
const DRAG_START = 5;
/** Pixels in a millisecond: a flick goes to the next size by itself, wherever it ends. */
const FLICK = 0.4;
/** The speed is that of this last time: a finger that rests before it leaves does not flick. */
const SPEED_MS = 100;
/** Lower than this, a sheet closes; one with a low head closes a little under it. */
const CLOSE_UNDER = 95;
const UNDER_HEAD = 20;

export type Heights = Readonly<Record<SheetSize, number>>;

const closeUnder = ({ peek }: Heights): number => Math.min(CLOSE_UNDER, peek - UNDER_HEAD);

/** Where a sheet stays after it is left at `height`, going down at `speed` pixels in a millisecond. */
export function snapOf(height: number, speed: number, heights: Heights): SheetSize | 'closed' {
  if (height < closeUnder(heights)) return 'closed';
  if (speed < -FLICK) return SHEET_SIZES.find((size) => heights[size] > height) ?? 'tall';
  if (speed > FLICK) return SHEET_SIZES.findLast((size) => heights[size] < height) ?? 'closed';
  const away = (size: SheetSize): number => Math.abs(heights[size] - height);
  return SHEET_SIZES.reduce((best, size) => (away(size) < away(best) ? size : best));
}

const CONTROLS = 'button, a, input, textarea, select, [contenteditable="true"], [role="slider"]';

interface Drag {
  pointer: number;
  y: number;
  height: number;
  moved: boolean;
  /** Where it has been, in the time that the speed looks at. */
  trail: readonly { y: number; at: number }[];
}

/** Pixels in a millisecond, down, in the last of the trail before `now`. */
function speedOf(trail: Drag['trail'], now: number): number {
  const recent = trail.filter(({ at }) => now - at <= SPEED_MS);
  const [first] = recent;
  const last = recent.at(-1);
  return first && last && last.at > first.at ? (last.y - first.y) / (last.at - first.at) : 0;
}

interface SheetDragInput {
  box: RefObject<HTMLElement | null>;
  /** What is dragged; undefined when the sheet has only one size. */
  grip: HTMLElement | null;
  heights: Heights;
  onSize: (size: SheetSize) => void;
  onClose: () => void;
}

interface SheetDrag {
  isDragging: boolean;
  /** The click that ends a drag is not a press. */
  wasDragged: () => boolean;
}

/**
 * Drags a sheet by its head. The listeners are of the page and not of React: what a panel puts in its head is a portal,
 * whose events React gives to the panel.
 */
export function useSheetDrag({ box, grip, ...input }: SheetDragInput): SheetDrag {
  const latest = useRef(input);
  const dragged = useRef(false);
  const [isDragging, setDragging] = useState(false);
  useLayoutEffect(() => {
    latest.current = input;
  });

  useEffect(() => {
    if (!grip) return;
    let drag: Drag | undefined;

    const onDown = (e: PointerEvent): void => {
      dragged.current = false;
      const el = box.current;
      const control = e.target instanceof Element ? e.target.closest(CONTROLS) : null;
      if (!el || e.button !== 0 || drag || (control && !control.hasAttribute('data-handle'))) return;
      // The handle keeps its own click.
      (control ?? grip).setPointerCapture(e.pointerId);
      drag = { pointer: e.pointerId, y: e.clientY, height: el.offsetHeight, moved: false, trail: [{ y: e.clientY, at: e.timeStamp }] };
    };
    const onMove = (e: PointerEvent): void => {
      const el = box.current;
      if (!drag || !el || e.pointerId !== drag.pointer) return;
      if (!drag.moved) {
        if (Math.abs(e.clientY - drag.y) < DRAG_START) return;
        drag.moved = true;
        dragged.current = true;
        el.style.transition = 'none';
        setDragging(true);
      }
      drag.trail = [...drag.trail.filter(({ at }) => e.timeStamp - at <= SPEED_MS), { y: e.clientY, at: e.timeStamp }];
      const { heights } = latest.current;
      el.style.height = `${Math.min(heights.tall, Math.max(closeUnder(heights) / 2, drag.height + drag.y - e.clientY))}px`;
    };
    const onEnd = (e: PointerEvent): void => {
      const el = box.current;
      if (!drag || e.pointerId !== drag.pointer) return;
      const { moved, trail } = drag;
      drag = undefined;
      if (!moved || !el) return;
      // The click that ends the drag comes before this.
      setTimeout(() => {
        dragged.current = false;
      });
      setDragging(false);
      const { heights, onSize, onClose } = latest.current;
      const height = Number.parseFloat(el.style.height);
      // From here on it goes by itself to its new height.
      void el.offsetHeight;
      el.style.transition = '';
      const snap = snapOf(height, e.type === 'pointercancel' ? 0 : speedOf(trail, e.timeStamp), heights);
      if (snap === 'closed') return onClose();
      el.style.height = `${heights[snap]}px`;
      onSize(snap);
    };

    // With a mouse, a name that was selected would be dragged in its place.
    const onNativeDrag = (e: DragEvent): void => e.preventDefault();

    grip.addEventListener('dragstart', onNativeDrag);
    grip.addEventListener('pointerdown', onDown);
    grip.addEventListener('pointermove', onMove);
    grip.addEventListener('pointerup', onEnd);
    grip.addEventListener('pointercancel', onEnd);
    return () => {
      grip.removeEventListener('dragstart', onNativeDrag);
      grip.removeEventListener('pointerdown', onDown);
      grip.removeEventListener('pointermove', onMove);
      grip.removeEventListener('pointerup', onEnd);
      grip.removeEventListener('pointercancel', onEnd);
    };
  }, [grip, box]);

  return { isDragging, wasDragged: () => dragged.current };
}
