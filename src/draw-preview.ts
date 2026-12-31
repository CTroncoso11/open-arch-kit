import type { Analysis, Problem } from 'oak-format/engine/analysis/types.js';
import { SpecError } from 'oak-format/engine/failure.js';
import type { RefBase } from './diagram-ref.js';
import { BigDrawingError, drawRead, drawSource, type SourceDrawing, type SourceRequest } from './draw-source.js';
import { errorsOf, withDrawingErrors } from './problems.js';

export interface SourcePreview extends SourceDrawing {
  /** All that is wrong in the text; only notices when the drawing is whole. */
  problems: Problem[];
  /** The drawing is made without the wrong parts of the text. */
  isPartial?: true;
}

/** A drawing too big to make by itself, with all that is said of its text. */
export class HeldDrawingError extends Error {
  constructor(
    message: string,
    readonly problems: Problem[],
  ) {
    super(message);
  }
}

/** A text that cannot be drawn, with all that is wrong in it. */
export class ProblemsError extends SpecError {
  constructor(readonly problems: Problem[]) {
    super(errorsOf(problems));
  }
}

const KIND = /(<svg\b[^>]*?) data-oak="(\w+)"/;

/**
 * The canvas edits the document by the places that the drawing gives (the third connection), and without the wrong parts
 * they are the places of other things. A drawing of a kind that the canvas does not know is only looked at. A chart has
 * no kind at all: with one that is not its own, the free canvas hides its legend.
 */
const onlyToLookAt = (html: string): string => html.replace(KIND, (_, start: string, kind: string) => (kind === 'chart' ? start : `${start} data-oak="partial"`));

/** The paths of its own notices are those of the document without the wrong parts: the problems say the same with their place. */
const partial = ({ html, meta }: SourceDrawing, problems: Problem[]): SourcePreview => ({
  html: onlyToLookAt(html),
  meta: { ...meta, notices: problems.map(({ path, message }) => ({ path: path.split('.'), message })) },
  problems,
  isPartial: true,
});

/** Draws a text as a person writes it: with errors, what can be drawn of it. */
export async function drawPreview(req: SourceRequest, refs: RefBase, { problems, drawable }: Analysis): Promise<SourcePreview> {
  const isBroken = errorsOf(problems).length > 0;
  if (isBroken && drawable === undefined) throw new ProblemsError(problems);
  try {
    const out = await (drawable === undefined ? drawSource(req, refs) : drawRead(req, refs, drawable));
    return isBroken ? partial(out, problems) : { ...out, problems };
  } catch (err) {
    if (err instanceof BigDrawingError) throw new HeldDrawingError(err.message, problems);
    if (err instanceof SpecError) throw new ProblemsError(withDrawingErrors(problems, err.diagnostics));
    throw isBroken ? new ProblemsError(problems) : err;
  }
}
