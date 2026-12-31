import { center, type Box as Rect } from 'oak-format/engine/render/geometry.js';
import { placedBox } from 'oak-format/engine/render/place.js';
import { PIECE_SCALE_MAX, PIECE_SCALE_MIN, PIECE_SHIFT_MAX } from 'oak-format/engine/model/limits.js';
import { dressPieces } from 'oak-format/engine/model/look/pieces.js';
import type { Box, Json, JsonObject, Patch, Point } from 'oak-format/engine/model/model.js';
import { lookOrigins } from 'oak-format/engine/model/look/resolve.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { joinPath, objectAt } from 'oak-format/engine/model/path.js';
import { num } from 'oak-format/engine/size/read.js';

/*
 * The pieces of the drawings that are laid out from their content (sequence, gantt, topic…). They have no place or size of their own in
 * the file: their look moves, grows and turns them from where the layout puts them.
 */

type PieceRole = ReturnType<typeof dressPieces>[number]['role'];

/** What the element at `path` is for the look of the drawing; none when it takes no look. */
export const pieceRole = (doc: JsonObject, path: string): PieceRole | undefined => dressPieces(doc).find((piece) => joinPath(...piece.path) === path)?.role;

/** Whether it can be turned and resized by its look: the lines and the frames around others follow what they hold. */
export const isPiece = (doc: JsonObject, path: string): boolean => pieceRole(doc, path) === 'piece';

const within = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const toRect = ({ x, y, w, h }: Box): Rect => ({ x, y, width: w, height: h });

const shiftOf = (v: number): number => within(Math.round(v), -PIECE_SHIFT_MAX, PIECE_SHIFT_MAX);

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
  const shift = (v: number): number | undefined => shiftOf(v) || undefined;
  return { scale: scale === 1 ? undefined : scale, shiftX: shift(to.x - from.x), shiftY: shift(to.y - from.y) };
}

/** The look that takes a piece `delta` further from where it is seen. A 0 is only written over the one of a style. */
export function shiftedLook(doc: JsonObject, path: string, delta: Point, shared?: Definitions): Patch {
  const { shiftX: ownX, shiftY: ownY, ...rest } = objectAt(doc, path) ?? {};
  const styled = lookOrigins(doc, rest, 'piece', shared);
  const shifted = (own: Json | undefined, style: Json | undefined, by: number): number | undefined => {
    const to = shiftOf((num(own) ?? num(style) ?? 0) + by);
    return to === (num(style) ?? 0) ? undefined : to;
  };
  return { shiftX: shifted(ownX, styled.shiftX?.value, delta.x), shiftY: shifted(ownY, styled.shiftY?.value, delta.y) };
}
