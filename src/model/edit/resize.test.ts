import { describe, expect, it } from 'vitest';
import { rotatePoint } from 'oak-format/engine/geometry-rotation.js';
import { getAt, type Box, type JsonObject } from '../index.js';
import {
  MIN_NODE_SIDE,
  RESIZE_HANDLES,
  isCornerHandle,
  isResizeHandle,
  resetMindNodeSize,
  resetNodeSize,
  resizeBox,
  resizeMindNode,
  resizeNode,
  type ResizeHandle,
} from './resize.js';

const START: Box = { x: 100, y: 50, w: 100, h: 60 };

describe('resizeBox', () => {
  it('lists the eight handles and detects corners', () => {
    expect(RESIZE_HANDLES).toEqual(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
    for (const h of RESIZE_HANDLES) expect(isResizeHandle(h), h).toBe(true);
    expect(isResizeHandle('center')).toBe(false);
    expect(isResizeHandle(3)).toBe(false);
    expect(isCornerHandle('se')).toBe(true);
    expect(isCornerHandle('n')).toBe(false);
    expect(MIN_NODE_SIDE).toBe(16);
  });

  it('moves each side on one axis with the opposite side fixed', () => {
    expect(resizeBox(START, 'e', { x: 250, y: 999 })).toEqual({ x: 100, y: 50, w: 150, h: 60 });
    expect(resizeBox(START, 'w', { x: 70, y: -999 })).toEqual({ x: 70, y: 50, w: 130, h: 60 });
    expect(resizeBox(START, 's', { x: -999, y: 180 })).toEqual({ x: 100, y: 50, w: 100, h: 130 });
    expect(resizeBox(START, 'n', { x: 999, y: 20 })).toEqual({ x: 100, y: 20, w: 100, h: 90 });
  });

  it('a turned box follows the pointer along its own axes and keeps the opposite corner or side where it is drawn', () => {
    const centre = (b: Box): { x: number; y: number } => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    for (const turn of [30, 90, 135, 200]) {
      const drawn = (b: Box, fx: number, fy: number): { x: number; y: number } => rotatePoint({ x: b.x + b.w * fx, y: b.y + b.h * fy }, centre(b), turn);
      const pointer = rotatePoint({ x: 260, y: 150 }, centre(START), turn);
      const next = resizeBox(START, 'se', pointer, { keepRatio: false, turn });
      expect([next.w, next.h], String(turn)).toEqual([160, 100]);
      const [from, to] = [drawn(START, 0, 0), drawn(next, 0, 0)];
      expect(Math.hypot(from.x - to.x, from.y - to.y), String(turn)).toBeLessThan(1);
      const wide = resizeBox(START, 'w', rotatePoint({ x: 60, y: 0 }, centre(START), turn), { turn });
      expect([wide.w, wide.h], String(turn)).toEqual([140, 60]);
      const [right, still] = [drawn(START, 1, 0.5), drawn(wide, 1, 0.5)];
      expect(Math.hypot(right.x - still.x, right.y - still.y), String(turn)).toBeLessThan(1);
    }
  });

  it('moves each corner with the opposite corner fixed when the ratio is free', () => {
    const free = { keepRatio: false };
    expect(resizeBox(START, 'se', { x: 250, y: 150 }, free)).toEqual({ x: 100, y: 50, w: 150, h: 100 });
    expect(resizeBox(START, 'nw', { x: 70, y: 30 }, free)).toEqual({ x: 70, y: 30, w: 130, h: 80 });
    expect(resizeBox(START, 'ne', { x: 250, y: 30 }, free)).toEqual({ x: 100, y: 30, w: 150, h: 80 });
    expect(resizeBox(START, 'sw', { x: 70, y: 150 }, free)).toEqual({ x: 70, y: 50, w: 130, h: 100 });
  });

  it('keeps the ratio on corners by default', () => {
    expect(resizeBox(START, 'se', { x: 300, y: 200 })).toEqual({ x: 100, y: 50, w: 250, h: 150 });
    expect(resizeBox(START, 'nw', { x: 50, y: 20 })).toEqual({ x: 50, y: 20, w: 150, h: 90 });
    expect(resizeBox(START, 'se', { x: 300, y: 200 }, { keepRatio: false })).toEqual({ x: 100, y: 50, w: 200, h: 150 });
  });

  it('scales both axes around the centre on sides when the aspect is fixed', () => {
    expect(resizeBox(START, 'e', { x: 300, y: 0 }, { fixedAspect: true })).toEqual({ x: 100, y: 20, w: 200, h: 120 });
    expect(resizeBox(START, 'e', { x: 300, y: 0 }, { fixedAspect: true, keepRatio: false })).toEqual({ x: 100, y: 20, w: 200, h: 120 });
    expect(resizeBox(START, 'n', { x: 0, y: 20 }, { fixedAspect: true })).toEqual({ x: 75, y: 20, w: 150, h: 90 });
    expect(resizeBox(START, 'se', { x: 300, y: 200 }, { fixedAspect: true, keepRatio: false })).toEqual({ x: 100, y: 50, w: 250, h: 150 });
  });

  it('clamps to the minimum without flipping and keeps the ratio while locked', () => {
    const min = { w: 40, h: 30 };
    expect(resizeBox(START, 'se', { x: 110, y: 55 }, { min })).toEqual({ x: 100, y: 50, w: 50, h: 30 });
    expect(resizeBox(START, 'nw', { x: 500, y: 500 }, { min })).toEqual({ x: 150, y: 80, w: 50, h: 30 });
    expect(resizeBox(START, 'w', { x: 999, y: 0 })).toEqual({ x: 192, y: 50, w: 8, h: 60 });
    const square: Box = { x: 100, y: 50, w: 100, h: 100 };
    expect(resizeBox(square, 'e', { x: 0, y: 0 }, { fixedAspect: true, min: { w: 16, h: 16 } })).toEqual({ x: 100, y: 92, w: 16, h: 16 });
    expect(resizeBox(START, 'n', { x: 0, y: 999 }, { min: { w: 40, h: 30 } })).toEqual({ x: 100, y: 80, w: 100, h: 30 });
  });

  it('rounds sizes and positions to integers', () => {
    expect(resizeBox({ x: 0, y: 0, w: 100, h: 60 }, 'se', { x: 123.4, y: 77.6 }, { keepRatio: false })).toEqual({ x: 0, y: 0, w: 123, h: 78 });
    expect(resizeBox({ x: 0, y: 0, w: 100, h: 60 }, 'sw', { x: 40.6, y: 80.4 }, { keepRatio: false })).toEqual({ x: 41, y: 0, w: 59, h: 80 });
  });
});

describe('node size edits', () => {
  const doc: JsonObject = {
    type: 'architecture',
    nodes: [
      { id: 'a', title: 'A', kind: 'system', width: 220, w: 180, h: 90 },
      { id: 'b', title: 'B' },
    ],
    zones: [{ id: 'z', title: 'Z', kind: 'gcp', nodes: [{ id: 'c', title: 'C' }] }],
    edges: [],
    positions: { a: { x: 1, y: 2, locked: true } },
  };
  const boxes: Record<string, Box> = {
    a: { x: 10, y: 20, w: 180, h: 90 },
    b: { x: 300, y: 40, w: 160, h: 56 },
    c: { x: 50, y: 60, w: 120, h: 50 },
  };

  it('writes w/h and top-left, pins the view and drops the legacy width', () => {
    const before = JSON.stringify(doc);
    const next = resizeNode(doc, 'a', { x: 15.4, y: 20, w: 120.6, h: 100.2 }, boxes);
    expect(JSON.stringify(doc)).toBe(before);
    expect(next).not.toBe(doc);
    expect(getAt(next, 'nodes.0')).toEqual({ id: 'a', title: 'A', kind: 'system', w: 121, h: 100 });
    expect(next.positions).toEqual({
      a: { x: 15, y: 20, locked: true },
      b: { x: 300, y: 40 },
      c: { x: 50, y: 60 },
    });
  });

  it('finds nodes inside zones and ignores unknown ids', () => {
    const next = resizeNode(doc, 'c', { x: 55, y: 65, w: 90, h: 70 }, boxes);
    expect(getAt(next, 'zones.0.nodes.0')).toEqual({ id: 'c', title: 'C', w: 90, h: 70 });
    expect(getAt(next, 'positions.c')).toEqual({ x: 55, y: 65 });
    expect(resizeNode(doc, 'missing', { x: 0, y: 0, w: 10, h: 10 }, boxes)).toBe(doc);
  });

  it('resetNodeSize removes w, h and width and leaves positions alone', () => {
    const withPos: JsonObject = {
      ...doc,
      positions: { a: { x: 5, y: 6 } },
    };
    const reset = resetNodeSize(withPos, 'a');
    expect(getAt(reset, 'nodes.0')).toEqual({ id: 'a', title: 'A', kind: 'system' });
    expect(reset.positions).toEqual({ a: { x: 5, y: 6 } });
    expect(resetNodeSize(reset, 'a')).toBe(reset);
    expect(resetNodeSize(withPos, 'missing')).toBe(withPos);
  });

  it('updates and resets a mind map node by path, keeping the rest', () => {
    const mind: JsonObject = {
      type: 'mindmap',
      root: { label: 'Raíz', w: 100, h: 40, children: [{ label: 'Hijo', children: [{ label: 'Nieto' }] }] },
    };
    const resized = resizeMindNode(mind, 'root.children.0', { w: 150.4, h: 60.6 });
    expect(getAt(resized, 'root.children.0')).toEqual({ label: 'Hijo', w: 150, h: 61, children: [{ label: 'Nieto' }] });
    expect(getAt(resized, 'root.w')).toBe(100);
    expect(getAt(resized, 'root.h')).toBe(40);
    expect(getAt(mind, 'root.children.0')).toEqual({ label: 'Hijo', children: [{ label: 'Nieto' }] });
    const root = resizeMindNode(resized, 'root', { w: 140, h: 50 });
    expect(getAt(root, 'root')).toMatchObject({ label: 'Raíz', w: 140, h: 50, children: [{ label: 'Hijo' }] });
    const reset = resetMindNodeSize(root, 'root');
    expect(getAt(reset, 'root')).toMatchObject({ label: 'Raíz', children: [{ label: 'Hijo' }] });
    expect(getAt(reset, 'root.w')).toBeUndefined();
    expect(
      getAt(reset, 'root.h'),
    ).toBeUndefined();
    expect(resetMindNodeSize(reset, 'root')).toBe(reset);
    expect(resizeMindNode(mind, 'root.nope', { w: 10, h: 10 })).toBe(mind);
  });

  it('handles every handle with integer results', () => {
    const handles: ResizeHandle[] = [...RESIZE_HANDLES];
    for (const handle of handles) {
      const box = resizeBox(START, handle, { x: 180.2, y: 120.8 });
      for (const v of [box.x, box.y, box.w, box.h]) expect(Number.isInteger(v), handle).toBe(true);
      expect(box.w, handle).toBeGreaterThanOrEqual(8);
      expect(box.h, handle).toBeGreaterThanOrEqual(8);
    }
  });
});
