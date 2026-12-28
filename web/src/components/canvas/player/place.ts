import type { Box } from 'oak-format/engine/model/model.js';
import type { ScreenOrigin } from '../origin';

const MIN_SCALE = 0.1;
const MAX_SCALE = 4;

const within = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));

/**
 * Where the drawing that plays goes: where the canvas has it, with the same size, moved or made smaller only when it does not
 * fit in `room`. Without a drawing on the canvas to follow, in the middle and never above 100%.
 */
export function placeIn(frame: Box, room: Box, canvas: ScreenOrigin | undefined): ScreenOrigin {
  const s = Math.min(canvas?.s ?? 1, room.w / frame.w, room.h / frame.h);
  const w = frame.w * s;
  const h = frame.h * s;
  const centre = canvas ? { x: canvas.x + (frame.x + frame.w / 2) * canvas.s, y: canvas.y + (frame.y + frame.h / 2) * canvas.s } : { x: room.x + room.w / 2, y: room.y + room.h / 2 };
  const left = within(centre.x - w / 2, room.x, room.x + room.w - w);
  const top = within(centre.y - h / 2, room.y, room.y + room.h - h);
  return { x: left - frame.x * s, y: top - frame.y * s, s };
}

/** The place after a zoom that leaves still what is at (cx, cy). */
export function zoomedAt(at: ScreenOrigin, factor: number, cx: number, cy: number): ScreenOrigin {
  const s = within(at.s * factor, MIN_SCALE, MAX_SCALE);
  const by = s / at.s;
  return { x: cx - (cx - at.x) * by, y: cy - (cy - at.y) * by, s };
}
