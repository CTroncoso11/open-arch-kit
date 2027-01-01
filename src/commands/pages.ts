import { z } from 'zod';
import { addPage, asPages, movePage, pagesOf, removePage, renamePage, type JsonObject, type PageInfo } from '../model/index.js';
import { withFormat } from 'oak-format/engine/model/look/format.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, edited, refuse, type CommandResult } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const PageId = z.string().min(1).describe('Page id.');

/** The page `id` of a document, or the refusal text. */
function pageOf(doc: JsonObject, id: string): PageInfo | string {
  const pages = pagesOf(asPages(doc));
  return pages.find((p) => p.id === id) ?? commandsTexts().common.noPage(id, pages.map((p) => p.id).join(', ') || commandsTexts().common.noneFeminine);
}

function onPage(doc: JsonObject, id: string, fn: (page: PageInfo) => CommandResult): CommandResult {
  const page = pageOf(doc, id);
  return typeof page === 'string' ? refuse(page) : fn(page);
}

/** `change` on the list of pages, which a document with one page gets only when something changes in it. */
function changed(doc: JsonObject, change: (file: JsonObject) => JsonObject): JsonObject {
  const file = asPages(doc);
  const next = change(file);
  return next === file ? doc : next;
}

const pageAddCommand = defineCommand({
  name: 'page_add',
  title: 'Add page',
  description: 'Adds a page at the end of any document with the given diagram (for example the starter template of a type). In a single-page document, what it already has stays as the first page. One undoable step.',
  args: z.object({
    name: z.string().describe('Page name (default: its id).'),
    diagram: JsonObjectSchema.describe('Diagram of the page (JSON spec with type).'),
  }),
  scope: 'file',
  run(doc, { name, diagram }, { refusal }) {
    const { format, ...own } = structuredClone(diagram);
    const added = addPage(asPages(doc), name.trim(), own);
    const isNewer = typeof format === 'number' && format > (typeof doc.format === 'number' ? doc.format : 0);
    const next = isNewer ? withFormat(added.doc, format) : added.doc;
    const wrong = refusal?.(next);
    if (wrong !== undefined && wrong !== refusal?.(doc)) return refuse(`page_add: ${wrong}`);
    return { doc: next, touched: [added.id], summary: commandsTexts().pages.addedPage(added.id) };
  },
});

const pageRenameCommand = defineCommand({
  name: 'page_rename',
  title: 'Rename page',
  description: 'Changes the visible name of a page (its id does not change). One undoable step.',
  args: z.object({ id: PageId, name: z.string().min(1).describe('New name.') }),
  scope: 'file',
  run(doc, { id, name }) {
    return onPage(doc, id, () => edited(doc, changed(doc, (file) => renamePage(file, id, name)), [id], commandsTexts().pages.renamedPage(id, name.trim())));
  },
});

const pageMoveCommand = defineCommand({
  name: 'page_move',
  title: 'Move page',
  description: 'Changes the order of a page: to is its new position (0 = first). One undoable step.',
  args: z.object({ id: PageId, to: z.number().int().min(0).describe('New position (0 = first).') }),
  scope: 'file',
  run(doc, { id, to }) {
    return onPage(doc, id, () => edited(doc, changed(doc, (file) => movePage(file, id, to)), [id], commandsTexts().pages.movedPage(id, to)));
  },
});

const pageDeleteCommand = defineCommand({
  name: 'page_delete',
  title: 'Delete page',
  description: 'Removes a page from the document with its diagram; the last page cannot be deleted. One undoable step.',
  args: z.object({ id: PageId }),
  scope: 'file',
  run(doc, { id }) {
    return onPage(doc, id, () => {
      if (pagesOf(asPages(doc)).length < 2) return refuse(commandsTexts().pages.keepOne);
      return edited(doc, removePage(doc, id), [id], commandsTexts().pages.removedPage(id));
    });
  },
});

export const PAGE_COMMANDS = [pageAddCommand, pageRenameCommand, pageMoveCommand, pageDeleteCommand];
