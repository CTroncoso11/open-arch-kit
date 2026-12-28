import { useEffect, useRef, useState } from 'react';
import { motionPanelTexts } from '../../../../src/i18n/motion-panel.ts';
import { useHeldPointer } from '../ui/useHeldPointer';
import type { Frames } from './frames';

const t = motionPanelTexts();

const STEPS: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -1, ArrowUp: 1, PageDown: -10, PageUp: 10 };

interface FrameTrackProps {
  label: string;
  /** The points on screen: while one is dragged, as they will be. */
  frames: Frames;
  selected: number;
  onSelect: (index: number) => void;
  /** The chosen point is dragged to a place; undefined takes it back to its own. */
  onDrag: (at: number | undefined) => void;
  onDrop: () => void;
  onStep: (index: number, by: number) => void;
}

/** The points of an animation from its start to its end: press one to choose it, drag it or use the arrows to move it. */
export function FrameTrack({ label, frames, selected, onSelect, onDrag, onDrop, onStep }: FrameTrackProps) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  useHeldPointer(dragging, {
    move: (e) => {
      const box = track.current?.getBoundingClientRect();
      if (box && box.width > 0) onDrag(Math.round(((e.clientX - box.left) / box.width) * 100));
    },
    drop: () => {
      setDragging(false);
      onDrop();
    },
    cancel: () => {
      setDragging(false);
      onDrag(undefined);
    },
  });

  /** A point that goes past another one changes its place in the list, and the keyboard goes with it. */
  useEffect(() => {
    if (track.current?.contains(document.activeElement)) track.current.querySelectorAll('button')[selected]?.focus();
  }, [selected]);

  return (
    <div className="rounded border border-line bg-soft px-3.5 pt-2 pb-1">
      <div ref={track} role="group" aria-label={label} className="relative h-7 touch-none pointer-coarse:h-11">
        <span aria-hidden className="absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded bg-steel" />
        {frames.map(({ at }, i) => (
          <button
            key={i}
            type="button"
            aria-label={t.point(at)}
            aria-pressed={i === selected}
            title={t.point(at)}
            style={{ left: `${at}%` }}
            onClick={(e) => e.detail === 0 && onSelect(i)}
            onKeyDown={(e) => {
              const by = STEPS[e.key];
              if (by === undefined) return;
              e.preventDefault();
              onStep(i, by);
            }}
            onPointerDown={(e) => {
              if (e.button !== 0 || e.currentTarget.closest('fieldset:disabled')) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              onSelect(i);
              setDragging(true);
            }}
            className={`group absolute top-0 grid h-full w-5 -translate-x-1/2 cursor-ew-resize place-items-center rounded-sm focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:w-8 ${i === selected ? 'z-10' : ''}`}
          >
            <span aria-hidden className={`size-3 rotate-45 rounded-[2px] border-2 border-white ${i === selected ? 'bg-action ring-1 ring-action' : 'bg-blue group-hover:bg-action'}`} />
          </button>
        ))}
      </div>
      <div aria-hidden className="flex justify-between text-[10px] leading-4 text-muted">
        {[0, 50, 100].map((at) => (
          <span key={at}>{at}</span>
        ))}
      </div>
    </div>
  );
}
