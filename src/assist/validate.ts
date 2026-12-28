import { analyze } from 'oak-format/engine/analysis/analyze.js';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';
import { isPagesInput } from 'oak-format/engine/types.js';
import { parsePages } from '../pages.js';
import { errorsOf, problemOf, withDrawingErrors } from '../problems.js';
import { loadSource, type SourceFormat } from '../source.js';

async function check(data: unknown): Promise<void> {
  checkDiagram(data);
  if (isPagesInput(data)) {
    for (const page of parsePages(data).pages) {
      if (!('file' in page.diagram)) await renderDiagram(page.diagram);
    }
    return;
  }
  await renderDiagram(parseDiagram(data));
}

/** What a live render finds: it stops at the first thing that it cannot draw. */
async function drawingErrors(text: string, format: SourceFormat): Promise<Diagnostic[]> {
  const loaded = loadSource(text, format);
  if (loaded.errors.length > 0 && loaded.data === undefined) return loaded.errors;
  try {
    await check(loaded.data);
    return loaded.errors;
  } catch (err) {
    return [...loaded.errors, ...loaded.diagnose(err)];
  }
}

/** A new text takes no notices: what the check refuses and the analysis only tells keeps the fixes that the analysis knows. */
function withKnownFixes(errors: readonly Problem[], problems: readonly Problem[]): Problem[] {
  const notices = new Map(problems.filter(({ isNotice }) => isNotice).map((notice) => [notice.message, notice]));
  return errors.map((error) => {
    const notice = notices.get(error.message);
    if (!notice) return error;
    const { isNotice: _, ...known } = notice;
    return known;
  });
}

/** All that stops a text from being drawn whole, each thing on its word and with what puts it right; empty when it is valid. */
export async function validateSource(text: string, format: SourceFormat): Promise<Problem[]> {
  const found = await drawingErrors(text, format);
  if (format !== 'json' && format !== 'oak') return found.map(problemOf);
  const { problems } = analyze(text, format);
  return withKnownFixes(errorsOf(withDrawingErrors(problems, found)), problems);
}
