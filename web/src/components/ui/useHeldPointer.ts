import { useEffect, useRef } from 'react';

interface HeldPointer {
  move: (e: PointerEvent) => void;
  drop: (e: PointerEvent) => void;
  /** Esc, or the system took the pointer. */
  cancel: () => void;
}

/** What the pointer does while something is held, wherever it goes: also when what was pressed is not on screen any more. */
export function useHeldPointer(isHeld: boolean, held: HeldPointer): void {
  const latest = useRef(held);
  latest.current = held;
  useEffect(() => {
    if (!isHeld) return;
    const move = (e: PointerEvent): void => latest.current.move(e);
    const drop = (e: PointerEvent): void => latest.current.drop(e);
    const cancel = (): void => latest.current.cancel();
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      cancel();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [isHeld]);
}
