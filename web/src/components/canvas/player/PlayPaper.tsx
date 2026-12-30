import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../../store/canvas';
import { motionIsFull, useLayout, useUi } from '../../../store/ui';
import { paintDots } from '../dot-grid';
import { useFreeCanvas } from '../free-canvas';
import { EASE_OUT } from '../morph';
import { originOnScreen, type ScreenOrigin } from '../origin';
import { isRightButton } from '../pan-input';
import { activeCanvas } from '../registry';
import { TouchGestures } from '../touch';
import { useDockShape } from './dock-shape';
import { fadeAway } from './ghost';
import { placeIn, zoomedAt } from './place';
import { usePlayer } from './store';
import type { Size } from 'oak-format/engine/model/edit/placement.js';

const GLIDE_MS = 500;
const WHEEL_ZOOM = 0.002;
const LINE_PX = 16;
/** A press that moves less than this is a press on a piece. */
const DRAG_PX = 5;

/** Where the canvas under it has the drawing now. */
function canvasOrigin(): ScreenOrigin | undefined {
  const page = activeCanvas()?.svg()?.ownerDocument;
  return page && originOnScreen(page);
}

function useSize(box: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => setSize((old) => (old.w === el.clientWidth && old.h === el.clientHeight ? old : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => sizes.disconnect();
  }, [box]);
  return size;
}

/** The view of the person: moved by hand, or fitted because it was asked for. */
interface View {
  moved?: ScreenOrigin;
  isFitted: boolean;
}

interface PlayPaperProps {
  /** The bounds of the drawing, once it can be seen. */
  frame: Box | undefined;
  isReady: boolean;
  /** What covers the bottom of the canvas besides the dock. */
  covered?: number;
  /** The drawing on screen now. */
  drawn: () => SVGSVGElement | undefined;
  /** It fills the box of the drawing. */
  children: ReactNode;
}

/** The paper of the canvas with the drawing that plays, over the canvas: it starts where the canvas has it, and moves with the same gestures. */
export function PlayPaper({ frame, isReady, covered = 0, drawn, children }: PlayPaperProps) {
  const isFree = useFreeCanvas();
  const { insets } = useLayout();
  const { extra } = useDockShape();
  const layer = useRef<HTMLDivElement>(null);
  const dots = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(layer);
  const [view, setView] = useState<View>({ isFitted: false });
  const isSeen = isReady && frame !== undefined;
  const canvas = useMemo(() => (isSeen ? canvasOrigin() : undefined), [isSeen]);
  const { top, right, bottom, left } = insets;
  const room = useMemo<Box>(() => ({ x: left, y: top, w: Math.max(1, size.w - left - right), h: Math.max(1, size.h - top - bottom - extra - covered) }), [size, top, right, bottom, left, extra, covered]);
  const at = useMemo(() => (frame === undefined ? undefined : (view.moved ?? placeIn(frame, room, view.isFitted ? undefined : canvas))), [frame, room, view, canvas]);

  const zoom = isSeen ? at?.s : undefined;
  useEffect(() => {
    const { setZoom } = usePlayer.getState();
    setZoom(zoom);
    return () => setZoom(undefined);
  }, [zoom]);

  const last = useRef<ScreenOrigin>(undefined);
  const isByHand = useRef(false);
  useLayoutEffect(() => {
    const sheet = box.current;
    const paper = dots.current;
    if (!sheet || !paper || !isSeen || !frame || !at) return;
    const sheetAt = (o: ScreenOrigin): string => `translate(${o.x + frame.x * o.s}px,${o.y + frame.y * o.s}px) scale(${o.s})`;
    const before = last.current ? getComputedStyle(sheet).transform : canvas && sheetAt(canvas);
    const from = paper.style.backgroundPosition;
    const gap = paper.style.backgroundSize;
    if (!last.current && canvas) paintDots(paper, canvas);
    const dotsFrom = last.current ? { backgroundPosition: from, backgroundSize: gap } : { backgroundPosition: paper.style.backgroundPosition, backgroundSize: paper.style.backgroundSize };
    paintDots(paper, at);
    sheet.style.transform = sheetAt(at);
    last.current = at;
    if (isByHand.current || before === undefined || typeof sheet.animate !== 'function' || !motionIsFull(useUi.getState().motion)) return;
    const timing: KeyframeAnimationOptions = { duration: GLIDE_MS, easing: EASE_OUT };
    sheet.animate([{ transform: before }, { transform: sheet.style.transform }], timing);
    paper.animate([dotsFrom, { backgroundPosition: paper.style.backgroundPosition, backgroundSize: paper.style.backgroundSize }], timing);
  }, [at, frame, isSeen, canvas]);

  const viewport = useUi((s) => `${s.viewport}x${s.viewportHeight}`);
  const opened = useRef(viewport);
  useEffect(() => {
    // Another window, as when a phone turns: the size that the canvas had says nothing.
    if (opened.current === viewport) return;
    opened.current = viewport;
    isByHand.current = false;
    setView({ isFitted: true });
  }, [viewport]);

  const now = useRef({ at, room });
  now.current = { at, room };
  useEffect(() => {
    const move = (change: (from: ScreenOrigin) => ScreenOrigin, byHand: boolean): void => {
      const from = now.current.at;
      if (!from) return;
      isByHand.current = byHand;
      const moved = change(from);
      // Two moves can come before the next render.
      now.current.at = moved;
      setView({ moved, isFitted: false });
    };
    const zoomAt = (factor: number, x: number, y: number, byHand = true): void => move((from) => zoomedAt(from, factor, x, y), byHand);
    const panBy = (dx: number, dy: number): void => move((from) => ({ ...from, x: from.x + dx, y: from.y + dy }), true);
    const stop = useCanvas.subscribe((s, prev) => {
      const { x, y, w, h } = now.current.room;
      if (s.zoomBy.tick !== prev.zoomBy.tick) zoomAt(s.zoomBy.factor, x + w / 2, y + h / 2, false);
      if (s.fitTick !== prev.fitTick) {
        isByHand.current = false;
        setView({ isFitted: true });
      }
    });
    const el = layer.current;
    if (!el) return stop;

    let press: (Point & { moved: boolean }) | undefined;
    const placeOf = (x: number, y: number): Point => {
      const area = el.getBoundingClientRect();
      return { x: x - area.left, y: y - area.top };
    };
    const touch = new TouchGestures({
      cancelPress: () => {
        press = undefined;
      },
      zoomAt: (factor, x, y) => {
        const point = placeOf(x, y);
        zoomAt(factor, point.x, point.y);
      },
      panBy,
      longPress: () => undefined,
    });
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? el.clientHeight : 1;
      const point = placeOf(e.clientX, e.clientY);
      zoomAt(Math.exp(-e.deltaY * unit * WHEEL_ZOOM), point.x, point.y);
    };
    const onDown = (e: PointerEvent): void => {
      if (!touch.down(e) && !isRightButton(e)) press = { x: e.clientX, y: e.clientY, moved: false };
    };
    const onMove = (e: PointerEvent): void => {
      // It was released over something else.
      if (e.pointerType === 'mouse' && e.buttons === 0) press = undefined;
      if (touch.move(e) || !press) return;
      const by = { x: e.clientX - press.x, y: e.clientY - press.y };
      if (!press.moved && Math.hypot(by.x, by.y) < DRAG_PX) return;
      if (!press.moved) el.setPointerCapture(e.pointerId);
      press = { x: e.clientX, y: e.clientY, moved: true };
      panBy(by.x, by.y);
    };
    const onUp = (e: PointerEvent): void => {
      touch.up(e);
      press = undefined;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    return () => {
      stop();
      touch.dispose();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
  }, []);

  const shown = useRef({ drawn, isSeen });
  shown.current = { drawn, isSeen };
  useLayoutEffect(() => {
    const parts = layer.current && dots.current && box.current && { layer: layer.current, dots: dots.current, box: box.current };
    return () => {
      const region = parts?.layer.closest('[data-player]');
      if (parts && region && shown.current.isSeen && usePlayer.getState().preset === undefined) fadeAway({ ...parts, svg: shown.current.drawn() }, region);
    };
  }, []);

  return (
    <div
      ref={layer}
      className={`absolute inset-0 cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing ${isFree ? 'bg-[#fdfbf8]' : 'bg-[#f3efea]'} ${isSeen ? 'animate-fade [animation-duration:.26s]' : 'opacity-0'}`}
    >
      <div ref={dots} className="absolute inset-0" />
      <div ref={box} style={frame && { width: frame.w, height: frame.h }} className={`absolute top-0 left-0 origin-top-left ${frame ? '' : 'size-full'} ${isFree ? '' : 'bg-white shadow-[0_2px_14px_rgba(30,26,22,.12)]'}`}>
        {children}
      </div>
    </div>
  );
}
