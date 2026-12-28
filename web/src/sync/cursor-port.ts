import type { Box, Point } from 'oak-format/engine/model/model.js';

/** A view that keeps changing is told at most this often. */
export const VIEW_EVERY_MS = 150;

export interface CursorReporter {
  move: (point: Point | null) => void;
  look: (view: Box) => void;
}

let reporter: CursorReporter | undefined;
/** The view is told when it changes; a document that opens later needs the one there is. */
let view: Box | undefined;

/** The open shared document's cursor channel; the session sets it while a document is open. */
export function setCursorReporter(next: CursorReporter | undefined): void {
  reporter = next;
  if (!next) view = undefined;
  else if (view) next.look(view);
}

/** Sends this tab's pointer (null: off the drawing) to the people in the open shared document. */
export function reportCursor(point: Point | null): void {
  reporter?.move(point);
}

/** Tells the server which part of the drawing this tab shows, so it sends the pointers that are there. */
export function reportView(next: Box): void {
  view = next;
  reporter?.look(next);
}
