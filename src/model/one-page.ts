import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { isPagesDoc, viewOf } from 'oak-format/engine/model/pages.js';
import { commandsTexts } from '../i18n/commands.js';

/* Every document has one or more pages. One with a single page is written as its diagram alone, without the list. */

/** The id of the page of a document that does not have the list yet. */
export const FIRST_PAGE = 'page-1';

/** The same document with its list of pages. What it draws does not change; `format` goes to the root, where a list has it. */
export function asPages(doc: JsonObject): JsonObject {
  if (isPagesDoc(doc)) return doc;
  const { format, ...diagram } = doc;
  return {
    type: 'pages',
    ...(typeof doc.title === 'string' ? { title: doc.title } : {}),
    ...(format === undefined ? {} : { format }),
    pages: [{ id: FIRST_PAGE, name: commandsTexts().pages.firstName, diagram }],
  };
}

/** One page as a document of its own, with what all the pages share; undefined when its diagram is in another file. */
export function pageAlone(doc: JsonObject, page: string | undefined): JsonObject | undefined {
  const view = viewOf(doc, page);
  if (view === undefined || view.kind === 'file') return undefined;
  if (view.kind === 'plain') return doc;
  const { type: _type, title: _title, pages: _pages, pageTransition: _transition, ...shared } = doc;
  const alone: JsonObject = { ...shared, ...view.doc };
  for (const [key, common] of Object.entries(shared)) {
    const own = view.doc[key];
    if (isObject(common) && isObject(own)) alone[key] = { ...common, ...own };
  }
  return alone;
}
