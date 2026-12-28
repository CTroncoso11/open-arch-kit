import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useIcons } from '../../store/icons';
import { addAtCenter } from '../canvas/actions';
import { IconThumb } from './IconThumb';
import { iconItem, startPaletteDrag } from './palette-items';

const TILE = 44;
const GAP = 4;
const ROW = TILE + GAP;
const MAX_HEIGHT = 320;
const OVERSCAN = 2;
const FALLBACK_WIDTH = 232;

export interface IconGridItem {
  name: string;
  title: string;
  tooltip?: string;
  libLabel?: string;
}

export function IconGridSkeleton({ count = 12 }: { count?: number }) {
  return (
    <div aria-hidden className="grid gap-1" style={{ gridTemplateColumns: `repeat(auto-fill, ${TILE}px)` }}>
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="size-11 animate-pulse rounded border border-line bg-soft" />
      ))}
    </div>
  );
}

export function IconGrid({ items, className = '' }: { items: readonly IconGridItem[]; className?: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<number | null>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const [viewHeight, setViewHeight] = useState(MAX_HEIGHT);
  const [scrollTop, setScrollTop] = useState(0);
  const [active, setActive] = useState(0);

  const cols = Math.max(1, Math.floor((width + GAP) / ROW));
  const rowCount = Math.ceil(items.length / cols);
  const totalHeight = rowCount > 0 ? rowCount * ROW - GAP : 0;
  const current = items.length === 0 ? 0 : Math.min(active, items.length - 1);
  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const last = Math.min(rowCount - 1, Math.floor((scrollTop + viewHeight - 1) / ROW) + OVERSCAN);
  const pageRows = Math.max(1, Math.floor(viewHeight / ROW));

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = (observed?: number): void => {
      const nextWidth = observed && observed > 0 ? observed : el.clientWidth || FALLBACK_WIDTH;
      setWidth(nextWidth);
      setViewHeight(el.clientHeight > 0 ? Math.min(MAX_HEIGHT, el.clientHeight) : MAX_HEIGHT);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      measure(entry?.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const rendered: { index: number; item: IconGridItem }[] = [];
  if (last >= first) {
    const fromIndex = first * cols;
    const toIndex = Math.min(items.length - 1, (last + 1) * cols - 1);
    for (let index = fromIndex; index <= toIndex; index++) {
      const item = items[index];
      if (item) rendered.push({ index, item });
    }
  }

  const namesKey = rendered.map(({ item }) => item.name).join('\n');
  useEffect(() => {
    if (!namesKey) return;
    const names = namesKey.split('\n');
    const timer = setTimeout(() => {
      void useIcons.getState().loadBodies(names);
    }, 50);
    return () => clearTimeout(timer);
  }, [namesKey]);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    const button = scrollRef.current?.querySelector<HTMLButtonElement>(`[data-icon-index="${target}"]`);
    if (!button) return;
    pendingFocus.current = null;
    button.focus();
  });

  const focusAt = (next: number): void => {
    if (items.length === 0) return;
    const index = Math.max(0, Math.min(items.length - 1, next));
    setActive(index);
    const el = scrollRef.current;
    if (el) {
      const top = Math.floor(index / cols) * ROW;
      const bottom = top + TILE;
      const viewTop = el.scrollTop;
      const viewBottom = viewTop + viewHeight;
      let nextTop = viewTop;
      if (top < viewTop) nextTop = top;
      else if (bottom > viewBottom) nextTop = bottom - viewHeight;
      if (nextTop !== viewTop) {
        el.scrollTop = nextTop;
        setScrollTop(nextTop);
      }
    }
    pendingFocus.current = index;
  };

  const activate = (item: IconGridItem, free = false): void => {
    addAtCenter(iconItem(item.name, item.title, free));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const item = items[index];
    if (!item) return;
    let next: number | undefined;
    switch (e.key) {
      case 'ArrowLeft':
        next = index - 1;
        break;
      case 'ArrowRight':
        next = index + 1;
        break;
      case 'ArrowUp':
        next = index - cols;
        break;
      case 'ArrowDown':
        next = index + cols;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = items.length - 1;
        break;
      case 'PageUp':
        next = index - cols * pageRows;
        break;
      case 'PageDown':
        next = index + cols * pageRows;
        break;
      case 'Enter':
        e.preventDefault();
        activate(item, e.altKey);
        return;
      default:
        return;
    }
    e.preventDefault();
    focusAt(next);
  };

  return (
    <div
      ref={scrollRef}
      data-palette-grid
      onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
      className={`max-h-[320px] overflow-x-hidden overflow-y-auto ${className}`}
      style={{ maxHeight: MAX_HEIGHT }}
    >
      <div className="relative" style={{ height: totalHeight }}>
        {rendered.map(({ index, item }) => {
          const row = Math.floor(index / cols);
          const col = index % cols;
          const tooltip = item.tooltip ?? item.title;
          return (
            <button
              key={item.name}
              type="button"
              data-icon-index={index}
              draggable
              tabIndex={index === current ? 0 : -1}
              title={tooltip}
              aria-label={item.title}
              onFocus={() => setActive(index)}
              onKeyDown={(e) => onKeyDown(e, index)}
              onDragStart={(e) => startPaletteDrag(e, iconItem(item.name, item.title, e.altKey), tooltip)}
              onClick={(e) => activate(item, e.altKey)}
              className="absolute flex cursor-grab items-center justify-center rounded border border-line bg-[#fff] select-none hover:border-steel hover:bg-[#faf6f1] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand active:cursor-grabbing"
              style={{ left: col * ROW, top: row * ROW, width: TILE, height: TILE }}
            >
              <IconThumb name={item.name} title={item.title} className="size-8" />
              {item.libLabel && <span className="sr-only">{item.libLabel}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
