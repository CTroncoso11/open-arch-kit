import { useEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { GRID_MS, readClock, readSeconds, ruler, snapped } from './bars';
import { useTimeline } from './timeline-store';

const texts = animationTexts().timeline;

/** Where an instant falls inside a track: all of them are as wide as `spanMs`. */
export const placeOf = (ms: number, spanMs: number): string => `${(ms / spanMs) * 100}%`;

/** The instant under the pointer. */
export function msAt(track: Element, clientX: number, spanMs: number): number {
  const { left, width } = track.getBoundingClientRect();
  return width === 0 ? 0 : ((clientX - left) / width) * spanMs;
}

/** Only these two follow every frame while it plays. */
export function Clock({ totalMs }: { totalMs: number }) {
  const atMs = useTimeline((s) => s.atMs);
  return <span className="min-w-[74px] px-0.5 text-xs text-muted tabular-nums">{texts.clock(readClock(atMs ?? 0), readSeconds(totalMs))}</span>;
}

interface TimeCursorProps {
  totalMs: number;
  spanMs: number;
  widthPx: number;
  /** Where the steps begin. */
  marks: readonly number[];
  scroller: RefObject<HTMLElement | null>;
  labelPx: number;
}

/** The ruler with the cursor: pressing or dragging it moves the drawing to that instant. */
export function TimeCursor({ totalMs, spanMs, widthPx, marks, scroller, labelPx }: TimeCursorProps) {
  const atMs = useTimeline((s) => s.atMs);
  const playing = useTimeline((s) => s.playing);
  const track = useRef<HTMLDivElement>(null);
  const { seek, play, pause, snap } = useTimeline.getState();
  const at = Math.min(atMs ?? 0, totalMs);

  useEffect(() => {
    const view = scroller.current;
    if (!playing || !view) return;
    const x = (at / spanMs) * widthPx;
    const seen = view.clientWidth - labelPx;
    if (seen > 0 && (x < view.scrollLeft || x > view.scrollLeft + seen)) view.scrollLeft = x;
  }, [playing, at, spanMs, widthPx, scroller, labelPx]);

  const follow = (e: PointerEvent<HTMLDivElement>): void => {
    if (!track.current) return;
    const ms = msAt(track.current, e.clientX, spanMs);
    const reachMs = (6 / Math.max(widthPx, 1)) * spanMs;
    seek(Math.min(totalMs, snap && !e.altKey ? snapped(ms, [...marks, totalMs], reachMs, 10) : ms));
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const by = e.shiftKey ? 500 : GRID_MS;
    const at = Math.min(useTimeline.getState().atMs ?? 0, totalMs);
    const run = {
      ArrowLeft: () => seek(at - by),
      ArrowDown: () => seek(at - by),
      ArrowRight: () => seek(Math.min(totalMs, at + by)),
      ArrowUp: () => seek(Math.min(totalMs, at + by)),
      PageDown: () => seek(marks.findLast((ms) => ms < at) ?? 0),
      PageUp: () => seek(marks.find((ms) => ms > at) ?? totalMs),
      Home: () => seek(0),
      End: () => seek(totalMs),
      ' ': () => (playing ? pause() : play()),
    }[e.key];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label={texts.time}
      aria-valuemin={0}
      aria-valuemax={Math.round(totalMs)}
      aria-valuenow={Math.round(at)}
      aria-valuetext={texts.seconds(readSeconds(at))}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) follow(e);
      }}
      className="relative h-6 cursor-ew-resize touch-none overflow-x-clip border-b border-line bg-soft select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand pointer-coarse:h-11"
    >
      {ruler(spanMs, widthPx / spanMs).map((ms) => (
        <span key={ms} aria-hidden className="absolute top-0 bottom-0 border-l border-line pl-1 text-[10px] leading-4 text-muted tabular-nums" style={{ left: placeOf(ms, spanMs) }}>
          {readSeconds(ms)}
        </span>
      ))}
      {atMs !== undefined && <span aria-hidden className="absolute bottom-0 size-2.5 -translate-x-1/2 rotate-45 rounded-[2px] bg-brand" style={{ left: placeOf(at, spanMs) }} />}
    </div>
  );
}

/** The line of the cursor over all the rows. */
export function CursorLine({ totalMs, spanMs }: { totalMs: number; spanMs: number }) {
  const atMs = useTimeline((s) => s.atMs);
  return atMs === undefined ? null : <span aria-hidden data-cursor="" className="pointer-events-none absolute inset-y-0 z-10 w-px bg-brand" style={{ left: placeOf(Math.min(atMs, totalMs), spanMs) }} />;
}
