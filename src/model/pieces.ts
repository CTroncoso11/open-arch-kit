import { center, type Box as Rect } from 'oak-format/engine/render/geometry.js';
import { placedBox } from 'oak-format/engine/render/place.js';
import { PIECE_SCALE_MAX, PIECE_SCALE_MIN, PIECE_SHIFT_MAX } from 'oak-format/engine/model/limits.js';
import { dressPieces } from 'oak-format/engine/model/look/pieces.js';
import type { Box, JsonObject, Patch } from 'oak-format/engine/model/model.js';
import { joinPath, objectAt } from 'oak-format/engine/model/path.js';
import { num } from 'oak-format/engine/size/read.js';

/*
 * The pieces of the drawings that are laid out from their content (sequence, gantt, topic…). They have no place or size of their own in
 * the file: their look moves, grows and turns them from where the layout puts them.
 */

export type PieceRole = ReturnType<typeof dressPieces>[number]['role'];

/** What the element at `path` is for the look of the drawing; none when it takes no look. */
export const pieceRole = (doc: JsonObject, path: string): PieceRole | undefined => dressPieces(doc).find((piece) => joinPath(...piece.path) === path)?.role;

/** Whether it can be turned and resized by its look: the lines and the frames around others follow what they hold. */
export const isPiece = (doc: JsonObject, path: string): boolean => pieceRole(doc, path) === 'piece';

const within = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const toRect = ({ x, y, w, h }: Box): Rect => ({ x, y, width: w, height: h });

/** Where a piece is seen, from the box that its layout gives it. */
export function pieceBox(doc: JsonObject, path: string, laid: Box): Box {
  const look = objectAt(doc, path);
  const { x, y, width, height } = placedBox({ scale: num(look?.scale), shiftX: num(look?.shiftX), shiftY: num(look?.shiftY) }, toRect(laid));
  return { x, y, w: width, h: height };
}

/** The look that takes a piece from the box of its layout to `seen`; what is as the layout has it is not written. */
export function pieceLook(laid: Box, seen: Box): Patch {
  const scale = Math.round(within(seen.w / (laid.w || 1), PIECE_SCALE_MIN, PIECE_SCALE_MAX) * 100) / 100;
  const [from, to] = [center(toRect(laid)), center(toRect(seen))];
  const shift = (v: number): number | undefined => within(Math.round(v), -PIECE_SHIFT_MAX, PIECE_SHIFT_MAX) || undefined;
  return { scale: scale === 1 ? undefined : scale, shiftX: shift(to.x - from.x), shiftY: shift(to.y - from.y) };
}
