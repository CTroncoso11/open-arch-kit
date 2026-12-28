import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { motionIsFull, useUi } from '../../store/ui';

const MORPH_MS = 500;
/** `--ease-grow`, for the animations that a script starts. */
export const GROW = 'cubic-bezier(.22, 1, .36, 1)';

interface MorphProps {
  /** What it shows now: when it changes, the box goes from the old size to the new one and the new content grows in it. */
  view: string;
  className?: string;
  children: ReactNode;
}

interface Size {
  w: number;
  h: number;
}

const sizeOf = (el: HTMLElement): Size => ({ w: el.offsetWidth, h: el.offsetHeight });

/** A box that keeps being the same thing while what it holds changes. An animation that is cut leaves the finished state. */
export function Morph({ view, className = '', children }: MorphProps) {
  const box = useRef<HTMLDivElement>(null);
  /** The size on screen, also in the middle of an animation. */
  const size = useRef<Size>(undefined);
  const seen = useRef(view);
  const running = useRef<Animation>(undefined);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(() => {
      size.current = sizeOf(el);
    });
    sizes.observe(el);
    return () => sizes.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (seen.current === view) {
      size.current ??= sizeOf(el);
      return;
    }
    seen.current = view;
    const before = size.current;
    // While it runs, the box measures what the animation says and not what it holds.
    running.current?.cancel();
    running.current = undefined;
    const now = sizeOf(el);
    size.current = now;
    if (!before || typeof el.animate !== 'function' || !motionIsFull(useUi.getState().motion)) return;
    running.current = el.animate(
      [
        { width: `${before.w}px`, height: `${before.h}px`, overflow: 'hidden' },
        { width: `${now.w}px`, height: `${now.h}px`, overflow: 'hidden' },
      ],
      { duration: MORPH_MS, easing: GROW },
    );
    [...(el.firstElementChild?.children ?? [])].forEach((child, i) =>
      child.animate([{ opacity: 0, transform: 'scale(.7)' }, { opacity: 1, transform: 'none' }], { duration: MORPH_MS, delay: 40 + i * 24, easing: GROW, fill: 'backwards' }),
    );
  }, [view]);

  return (
    <div ref={box} className={className}>
      {children}
    </div>
  );
}
