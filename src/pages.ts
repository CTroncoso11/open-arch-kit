import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import { RefError, loadDiagram, type RefBase } from './diagram-ref.js';
import { SourceError } from './source.js';
import { readPages } from 'oak-format/engine/read-diagram.js';
import { isPagesInput, type PagesSpec } from 'oak-format/engine/types.js';
import type { SheetPage } from 'oak-format/engine/page.js';

export { isPagesInput };

export type RenderedPage = SheetPage;

export function parsePages(input: unknown): PagesSpec {
  return readPages(input).doc;
}

/** Renders every page in order; `{ file }` diagrams are read from `refs` (the folder of the pages file, or a resolver). */
export async function renderPages(doc: PagesSpec, refs: RefBase): Promise<RenderedPage[]> {
  return Promise.all(
    doc.pages.map(async (page) => {
      try {
        const { spec, rendered } = await loadDiagram(page.diagram, refs);
        return { id: page.id, name: page.name, spec, rendered };
      } catch (err) {
        if (err instanceof SourceError || err instanceof RefError) throw err;
        throw new Error(dslTexts().files.pageError(page.id, err instanceof Error ? err.message : String(err)));
      }
    }),
  );
}
