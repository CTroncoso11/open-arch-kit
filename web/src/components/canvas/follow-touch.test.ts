import { afterEach, describe, expect, it, vi } from 'vitest';
import { midpoint, pathPoints, segmentsOf } from './edge-geometry';
import { TouchGestures, type TouchHost, type TouchLike } from './touch';
import { isAutoLayout, layoutSig } from './view-follow';

describe('edge geometry', () => {
  it('reads absolute and relative path commands', () => {
    expect(pathPoints('M0 0L10 0Q20 0 20 10V30H5Z')).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 20, y: 30 },
      { x: 5, y: 30 },
      { x: 0, y: 0 },
    ]);
    expect(pathPoints('m10 10 5 0l0 5h-5')).toEqual([
      { x: 10, y: 10 },
      { x: 15, y: 10 },
      { x: 15, y: 15 },
      { x: 10, y: 15 },
    ]);
    expect(pathPoints('')).toEqual([]);
  });

  it('splits into segments and finds the middle', () => {
    const pts = pathPoints('M0 0L100 0L100 100');
    expect(segmentsOf(pts)).toHaveLength(2);
    expect(midpoint(pts)).toEqual({ x: 100, y: 0 });
  });
});

describe('auto-layout detection', () => {
  it('is a drop of every unlocked position with the same nodes', () => {
    const before = layoutSig({ type: 'flow', nodes: [{ id: 'a' }], positions: { a: { x: 0, y: 0 } } });
    expect(isAutoLayout(before, layoutSig({ type: 'flow', nodes: [{ id: 'a' }] }))).toBe(true);
    expect(isAutoLayout(before, layoutSig({ type: 'flow', nodes: [] }))).toBe(false);
    expect(isAutoLayout(before, layoutSig({ type: 'flow', nodes: [{ id: 'a' }], positions: { a: { x: 0, y: 0, locked: true } } }))).toBe(true);
    expect(isAutoLayout(layoutSig({ type: 'flow', nodes: [{ id: 'a' }] }), layoutSig({ type: 'flow', nodes: [{ id: 'a' }] }))).toBe(false);
  });
});

describe('touch gestures', () => {
  afterEach(() => vi.useRealTimers());

  const host = (): TouchHost & { log: string[] } => {
    const log: string[] = [];
    return {
      log,
      cancelPress: () => log.push('cancel'),
      zoomAt: (f, x, y) => log.push(`zoom ${f.toFixed(2)} ${x} ${y}`),
      panBy: (x, y) => log.push(`pan ${x} ${y}`),
      longPress: (_t, x, y) => log.push(`long ${x} ${y}`),
    };
  };
  const t = (pointerId: number, x: number, y: number, timeStamp = 0): TouchLike => ({ pointerId, pointerType: 'touch', clientX: x, clientY: y, target: null, timeStamp });

  it('leaves mouse pointers and a single finger to the normal press', () => {
    const h = host();
    const g = new TouchGestures(h);
    expect(g.down({ ...t(1, 0, 0), pointerType: 'mouse' })).toBe(false);
    expect(g.down(t(1, 0, 0))).toBe(false);
    expect(g.move(t(1, 40, 0))).toBe(false);
    expect(g.up(t(1, 40, 0))).toBe(false);
    expect(h.log).toEqual([]);
  });

  it('turns two fingers into pinch zoom around their middle, with pan', () => {
    const h = host();
    const g = new TouchGestures(h);
    g.down(t(1, 40, 60));
    expect(g.down(t(2, 40, 260))).toBe(true);
    expect(g.move(t(1, 40, 160))).toBe(true);
    expect(h.log).toEqual(['cancel', 'zoom 0.50 40 210', 'pan 0 50']);
    g.dispose();
  });

  it('swallows everything after a pinch until all fingers are up', () => {
    const h = host();
    const g = new TouchGestures(h);
    g.down(t(1, 0, 0));
    g.down(t(2, 60, 80));
    expect(g.down(t(3, 500, 500))).toBe(true);
    expect(g.up(t(2, 60, 80))).toBe(true);
    expect(g.up(t(3, 500, 500))).toBe(true);
    expect(g.down(t(4, 90, 90))).toBe(true);
    expect(g.move(t(1, 30, 30))).toBe(true);
    expect(g.up(t(4, 90, 90))).toBe(true);
    expect(g.up(t(1, 30, 30))).toBe(true);
    expect(h.log).toEqual(['cancel']);
    expect(g.down(t(5, 0, 0))).toBe(false);
    g.dispose();
  });

  it('never divides by zero when two fingers share a point', () => {
    const h = host();
    const g = new TouchGestures(h);
    g.down(t(1, 20, 20));
    g.down(t(2, 20, 20));
    g.move(t(2, 30, 20));
    expect(h.log).toEqual(['cancel', 'zoom 1.00 25 20', 'pan 5 0']);
    g.dispose();
  });

  it('cancels the long press on dispose and ignores mouse and pen', () => {
    vi.useFakeTimers();
    const h = host();
    const g = new TouchGestures(h);
    const pen: TouchLike = { ...t(1, 0, 0), pointerType: 'pen' };
    expect([g.down(pen), g.move(pen), g.up(pen), g.tap(pen), g.tap(pen)]).toEqual([false, false, false, false, false]);
    g.down(t(2, 0, 0));
    g.dispose();
    vi.advanceTimersByTime(600);
    expect(h.log).toEqual([]);
  });

  it('fires a long press when the finger stays still, not when it moves', () => {
    vi.useFakeTimers();
    const h = host();
    const g = new TouchGestures(h);
    g.down(t(1, 10, 10));
    vi.advanceTimersByTime(600);
    expect(h.log).toEqual(['cancel', 'long 10 10']);
    expect(g.up(t(1, 10, 10))).toBe(true);
    g.down(t(1, 10, 10));
    g.move(t(1, 60, 10));
    vi.advanceTimersByTime(600);
    expect(h.log).toHaveLength(2);
    g.dispose();
  });

  it('recognises a double tap', () => {
    const g = new TouchGestures(host());
    expect(g.tap(t(1, 10, 10, 1000))).toBe(false);
    expect(g.tap(t(1, 14, 12, 1200))).toBe(true);
    expect(g.tap(t(1, 14, 12, 1300))).toBe(false);
    expect(g.tap(t(1, 200, 12, 1400))).toBe(false);
  });
});
