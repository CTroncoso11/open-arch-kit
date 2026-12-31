import type { RefBase, RefResolver } from './diagram-ref.js';
import { pagesHtml } from 'oak-format/engine/page.js';
import { parsePages, renderPages } from './pages.js';
import { canRead, checkDiagram, readDiagram, readPages, type LookIssue } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { readSource } from './read-source.js';
import type { DiagramSpec, Page, PagesSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export { isPagesInput } from './pages.js';

interface PageDiagram {
  page: Page;
  spec: DiagramSpec;
  rendered: RenderedDiagram;
  notices: LookIssue[];
}

/** How the files list describes a pages document. */
export function classifyPages(data: Record<string, unknown>): { kind: 'pages'; title: string; valid: boolean; pages: number } {
  return {
    kind: 'pages',
    title: typeof data.title === 'string' ? data.title : '',
    valid: canRead(data),
    pages: Array.isArray(data.pages) ? data.pages.length : 0,
  };
}

/** The page with that id, or the first one when the id is missing or unknown. */
function pickPage(doc: PagesSpec, id: string | null | undefined): Page {
  const page = doc.pages.find((p) => p.id === id) ?? doc.pages[0];
  if (!page) throw new Error(serverTexts().live.noPages);
  return page;
}

/** Looks at what is said of a diagram that was read and is not drawn yet; it stops the drawing with an error. */
export type BeforeDrawing = (notices: readonly LookIssue[]) => void;

/**
 * Renders one page of a pages document. `resolveRef` turns a `{ file }` reference into an absolute path inside the
 * watched folder (it throws when it is not).
 */
export async function renderPage(data: unknown, id: string | null | undefined, resolveRef: RefResolver, editor: boolean, before: BeforeDrawing = () => undefined): Promise<PageDiagram> {
  const { doc, notices } = readPages(data);
  const page = pickPage(doc, id);
  if (!('file' in page.diagram)) {
    const index = doc.pages.indexOf(page);
    const here = notices.filter(({ path }) => path[0] !== 'pages' || path[1] === index);
    before(here);
    return { page, spec: page.diagram, rendered: await renderDiagram(page.diagram, { editor }), notices: here };
  }
  const source = readSource(resolveRef(page.diagram.file));
  const read = source.check(readDiagram);
  before(read.notices);
  try {
    return { page, ...read, rendered: await renderDiagram(read.spec, { editor }) };
  } catch (err) {
    throw source.fail(err);
  }
}

/** The whole document as one HTML page with a tab per page. */
export async function renderPagesHtml(data: unknown, refs: RefBase): Promise<string> {
  const doc = parsePages(data);
  return pagesHtml(doc.title, await renderPages(doc, refs));
}

/** Validates every page (references included), as a save of the document would need. */
export async function checkPages(data: unknown, refs: RefBase): Promise<void> {
  checkDiagram(data);
  await renderPages(parsePages(data), refs);
}
