import type { Box, JsonObject, Patch, Point } from 'oak-format/engine/model/model.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { MIN_SIDE } from 'oak-format/engine/model/shapes.js';
import { findNode, patchNode, pinAll } from 'oak-format/engine/model/ops.js';
import { NODE_SIDE_MAX } from 'oak-format/engine/model/kinds.js';
import { objectAt, patchAt, produce, put } from 'oak-format/engine/model/path.js';
import { rotatePoint } from 'oak-format/engine/geometry-rotation.js';
import type { Size } from 'oak-format/engine/model/edit/placement.js';

export const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
export type ResizeHandle = (typeof RESIZE_HANDLES)[number];

export const MIN_NODE_SIDE = 16;

export const isResizeHandle = (v: unknown): v is ResizeHandle => typeof v === 'string' && (RESIZE_HANDLES as readonly string[]).includes(v);
export const isCornerHandle = (h: ResizeHandle): boolean => h.length === 2;

export interface ResizeOptions {
  keepRatio?: boolean;
  fixedAspect?: boolean;
  min?: Size;
  /** A side handle keeps the height, except when it is less than the one of `min`: a narrower text has more lines. */
  growsDown?: boolean;
  /** Degrees the element is turned around its centre: the pointer counts along its turned axes. */
  turn?: number;
}

const round = (v: number): number => Math.round(v);
/** A side as the document accepts it. */
const side = (v: number): number => Math.min(NODE_SIDE_MAX, round(v));
const baseOf = (n: number): number => (n > 0 ? n : 1);
const roundSize = (v: number, min: number): number => Math.max(Math.round(v), Math.ceil(min));

function sizeFromScale(baseW: number, baseH: number, scale: number, min: Size): Size {
  return { w: roundSize(baseW * scale, min.w), h: roundSize(baseH * scale, min.h) };
}

export const middle = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/**
 * The box after dragging `handle` to `pointer`. The box of a turned element is the one before its turn; it moves so that
 * the side or corner opposite the handle stays where it is drawn, although the centre of the turn changes.
 */
export function resizeBox(start: Box, handle: ResizeHandle, pointer: Point, opts: ResizeOptions = {}): Box {
  const turn = opts.turn ?? 0;
  if (turn === 0) return stretch(start, handle, pointer, opts);
  const pivot = middle(start);
  const next = stretch(start, handle, rotatePoint(pointer, pivot, -turn), opts);
  const at = rotatePoint(middle(next), pivot, turn);
  return { ...next, x: round(at.x - next.w / 2), y: round(at.y - next.h / 2) };
}

function stretch(start: Box, handle: ResizeHandle, pointer: Point, opts: ResizeOptions): Box {
  const min = opts.min ?? { w: MIN_SIDE, h: MIN_SIDE };
  const minW = Math.max(0, min.w);
  const minH = Math.max(0, min.h);
  const bw = baseOf(start.w);
  const bh = baseOf(start.h);
  const right = start.x + start.w;
  const bottom = start.y + start.h;
  const left = handle.includes('w');
  const rightSide = handle.includes('e');
  const top = handle.includes('n');
  const rawW = left ? right - pointer.x : pointer.x - start.x;
  const rawH = top ? bottom - pointer.y : pointer.y - start.y;

  if (isCornerHandle(handle)) {
    const ratio = opts.fixedAspect === true || opts.keepRatio !== false;
    const sizes = ratio
      ? sizeFromScale(bw, bh, Math.max(rawW / bw, rawH / bh, minW / bw, minH / bh), { w: minW, h: minH })
      : { w: roundSize(rawW, minW), h: roundSize(rawH, minH) };
    const x = left ? right - sizes.w : start.x;
    const y = top ? bottom - sizes.h : start.y;
    return { x: round(x), y: round(y), ...sizes };
  }

  if (left || rightSide) {
    if (opts.fixedAspect === true) {
      const sizes = sizeFromScale(bw, bh, Math.max(rawW / bw, minW / bw, minH / bh), { w: minW, h: minH });
      const x = left ? right - sizes.w : start.x;
      return { x: round(x), y: round(start.y + (start.h - sizes.h) / 2), ...sizes };
    }
    const w = roundSize(rawW, minW);
    return { x: round(left ? right - w : start.x), y: round(start.y), w, h: opts.growsDown === true ? Math.max(round(start.h), Math.ceil(minH)) : round(start.h) };
  }

  if (opts.fixedAspect === true) {
    const sizes = sizeFromScale(bw, bh, Math.max(rawH / bh, minW / bw, minH / bh), { w: minW, h: minH });
    const y = top ? bottom - sizes.h : start.y;
    return { x: round(start.x + (start.w - sizes.w) / 2), y: round(y), ...sizes };
  }
  const h = roundSize(rawH, minH);
  return { x: round(start.x), y: round(top ? bottom - h : start.y), w: round(start.w), h };
}

export function resizeNode(doc: JsonObject, id: string, box: Box, boxes: Record<string, Box>): JsonObject {
  if (!findNode(doc, id)) return doc;
  const pinned = pinAll(doc, boxes);
  const patched = patchNode(pinned, id, { w: side(box.w), h: side(box.h), width: undefined } satisfies Patch);
  return produce(patched, (d) => {
    const prev = isObject(d.positions) ? d.positions : undefined;
    const pos: JsonObject = prev ?? {};
    if (!prev) d.positions = pos;
    const old = pos[id];
    const next: JsonObject = { x: round(box.x), y: round(box.y) };
    if (isObject(old) && typeof old.locked === 'boolean') next.locked = old.locked;
    put(pos, id, next);
  });
}

export function resizeMindNode(doc: JsonObject, path: string, size: Size): JsonObject {
  if (!objectAt(doc, path)) return doc;
  return patchAt(doc, path, { w: side(size.w), h: side(size.h) });
}

export function resetNodeSize(doc: JsonObject, id: string): JsonObject {
  const node = findNode(doc, id);
  if (!node || (node.w === undefined && node.h === undefined && node.width === undefined)) return doc;
  return patchNode(doc, id, { w: undefined, h: undefined, width: undefined } satisfies Patch);
}

export function resetMindNodeSize(doc: JsonObject, path: string): JsonObject {
  const node = objectAt(doc, path);
  if (!node || (node.w === undefined && node.h === undefined)) return doc;
  return patchAt(doc, path, { w: undefined, h: undefined });
}
