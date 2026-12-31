import { sameDoc, type JsonObject } from 'oak-sync';
import * as Y from 'yjs';
import { isObject, type Json } from 'oak-format/engine/model/model.js';
import { isPagesDoc } from 'oak-format/engine/model/pages.js';
import { asPages, FIRST_PAGE } from '../../../src/model/one-page.ts';
import type { DeleteSet } from './keep-moves';

/*
 * The second page puts the diagram of the document inside of a list, and to undo it takes it out again. For Yjs the
 * diagram in the new place is another one: what somebody changes in the old place at the same time, or changed in the
 * new one before the undo, goes with it. Here it is carried from one place to the other.
 */

/** How long the changes of this tab can still be on their way to whoever adds or takes away the list. */
const RECENT_MS = 10_000;
const MOST_RECENT = 200;

const pagesIn = (doc: JsonObject): JsonObject[] => (Array.isArray(doc.pages) ? doc.pages.filter(isObject) : []);
const diagramOf = (page: JsonObject | undefined): JsonObject | undefined => (isObject(page?.diagram) ? page.diagram : undefined);
const withFormat = (format: Json | undefined, diagram: JsonObject): JsonObject => (format === undefined ? diagram : { ...diagram, format });

export const isPaged = (root: Y.Map<unknown>): boolean => root.get('type') === 'pages';

/** `doc` with its list of pages or without it, as the shared document is now; undefined when it has nothing to say there. */
export function inPlaceOf(paged: boolean, doc: JsonObject): JsonObject | undefined {
  if (isPagesDoc(doc) === paged) return doc;
  if (paged) return asPages(doc);
  const diagram = diagramOf(pagesIn(doc).find(({ id }) => id === FIRST_PAGE));
  return diagram && withFormat(doc.format, diagram);
}

/** The documents that the latest edits of this tab started from. */
export function recentEdits(online: () => boolean): { note: (from: JsonObject) => void; first: () => JsonObject | undefined; clear: () => void } {
  let edits: { from: JsonObject; at: number }[] = [];
  const prune = (): void => {
    // Without a connection nobody has seen any of them.
    if (online()) edits = edits.filter(({ at }) => Date.now() - at < RECENT_MS);
  };
  return {
    note: (from) => {
      prune();
      if (edits.length < MOST_RECENT) edits.push({ from, at: Date.now() });
    },
    first: () => {
      prune();
      return edits[0]?.from;
    },
    clear: () => {
      edits = [];
    },
  };
}

export interface PagesSeen {
  doc: JsonObject;
  /** The item of each page, by its id. */
  items: ReadonlyMap<string, Y.ID>;
}

export function pagesSeen(root: Y.Map<unknown>, doc: JsonObject): PagesSeen {
  const items = new Map<string, Y.ID>();
  const pages = root.get('pages');
  for (const page of pages instanceof Y.Array ? (pages.toArray() as unknown[]) : []) {
    const id: unknown = page instanceof Y.Map ? page.get('id') : undefined;
    if (page instanceof Y.Map && page._item && typeof id === 'string') items.set(id, page._item.id);
  }
  return { doc, items };
}

/**
 * What the document must say after an undo or a redo that took the list of pages away or brought it back, from what it
 * said `before`: the diagram as it was, and the pages that others added. `inserted` is what the step had made.
 * Undefined when the step did none of that, or left it right.
 */
export function afterPageStep({ doc: before, items }: PagesSeen, now: JsonObject, inserted: DeleteSet): JsonObject | undefined {
  if (isPagesDoc(before) === isPagesDoc(now)) return undefined;
  let wanted: JsonObject;
  if (isPagesDoc(now)) {
    if (!pagesIn(now).some(({ id }) => id === FIRST_PAGE)) return undefined;
    const { format, title } = now;
    const [own] = pagesIn(asPages(before));
    const diagram = diagramOf(own);
    if (!diagram) return undefined;
    wanted = {
      type: 'pages',
      ...(title === undefined ? {} : { title }),
      ...((format ?? before.format) === undefined ? {} : { format: format ?? before.format ?? null }),
      pages: pagesIn(now).map((page) => (page.id === FIRST_PAGE ? { ...page, diagram } : page)),
    };
  } else {
    const isOfStep = ({ id }: JsonObject): boolean => {
      const item = typeof id === 'string' ? items.get(id) : undefined;
      return item !== undefined && Y.isDeleted(inserted, item);
    };
    const first = pagesIn(before).find((page) => page.id === FIRST_PAGE && isOfStep(page));
    const diagram = diagramOf(first);
    if (!first || !diagram) return undefined;
    const left = pagesIn(before).filter((page) => page === first || !isOfStep(page));
    wanted = left.length > 1 ? { ...before, pages: left } : withFormat(now.format, diagram);
  }
  return sameDoc(now, wanted) ? undefined : wanted;
}
