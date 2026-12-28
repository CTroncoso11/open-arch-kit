import { DOC_SOURCE, rebaseDoc as rebase, writeText, type JsonObject } from 'oak-sync';
import * as Y from 'yjs';
import { sync } from './yjs';

/** The shared text of `format` in `ydoc`, or undefined while nobody has typed in it. */
export function sourceOf(ydoc: Y.Doc, format: string): Y.Text | undefined {
  const text = ydoc.getMap(DOC_SOURCE).get(format);
  return text instanceof Y.Text ? text : undefined;
}

/**
 * Writes `next` into the shared text of `format` with the fewest edits, so other people's cursors stay on their
 * letters. A document without one gets it, holding `start` before the edits. Call it inside a transaction.
 */
export function writeSource(ydoc: Y.Doc, format: string, next: string, start: string = next): boolean {
  const text = sourceOf(ydoc, format);
  if (text) return writeText(text, next);
  ydoc.getMap(DOC_SOURCE).set(format, new Y.Text(start));
  const created = sourceOf(ydoc, format);
  if (created && start !== next) writeText(created, next);
  return true;
}

/** Puts a new shared text in place of the old one: when two people do it at once, one of the texts is kept whole. */
export function replaceSource(ydoc: Y.Doc, format: string, next: string): void {
  ydoc.getMap(DOC_SOURCE).set(format, new Y.Text(next));
}

/** `doc` with what changed from `before` to `after`, merged the way the shared diagram merges it. */
export const rebaseDoc = (doc: JsonObject, before: JsonObject, after: JsonObject): JsonObject => rebase(sync, doc, before, after);
