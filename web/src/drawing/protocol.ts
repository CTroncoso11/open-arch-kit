import type { SourcePreview } from '../../../src/draw-preview.ts';
import type { ConvertTarget } from '../../../src/convert-to.ts';
import type { ExportOptions } from '../../../src/export-options.ts';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { Failure } from 'oak-format/engine/failure.js';
import type { FixResult } from 'oak-format/engine/visual-lint/fixes.js';
import type { FinishedDrawing } from 'oak-format/engine/visual-lint/lint.js';
import type { Report } from 'oak-format/engine/visual-lint/types.js';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import type { RenderedDiagram } from 'oak-format/engine/types.js';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import type { BriefThing } from '../../../src/scene/brief.ts';
import type { SourceFormat } from '../../../src/source.ts';
import type { SqlDialect } from '../../../src/convert/to-sql/dialects.ts';
import type { ExportFormat } from '../api/schemas';
import type { DocFormat } from '../../../src/sync/json-yjs.ts';

/** How a page that names another file is read: from the local server, or refused as in the cloud. */
export type FileRefs = 'fetch' | 'refuse';

/** What the visual review looks at: a text, or one page of it. */
export interface Reviewed {
  text: string;
  format: DocFormat;
  page?: string;
}

export interface ReviewJob extends Reviewed {
  kind: 'review';
  /** The drawing that the canvas shows, so the review does not make it again. */
  drawn?: FinishedDrawing;
}

/** `drawn`: the drawing as who looks sees it, only when the job asked for it and it is of the whole text. */
export type Preview = SourcePreview & { drawn?: RenderedDiagram };

export interface FixJob extends Reviewed {
  kind: 'fix';
  /** The keys of the findings to put right; all of them without this. */
  findings?: readonly string[];
  /** The lines placed by hand can change too. */
  withManual?: true;
}

export type Job =
  | { kind: 'preview'; file: string; text: string; page?: string; still?: true; /** The review will look at it. */ withDrawn?: true; /** One that is too big waits until the person asks for it. */ holdsBig?: true; fileRefs: FileRefs }
  | { kind: 'convert'; text: string; file?: string; from?: SourceFormat; to: ConvertTarget; dialect?: SqlDialect }
  | { kind: 'sheet'; file: string; text: string; page?: string; fileRefs: FileRefs; format: ExportFormat; options: ExportOptions }
  | { kind: 'validate'; text: string; format: DocFormat }
  | ReviewJob
  | FixJob;

export interface SheetResult {
  kind: 'sheet';
  html: string;
  svg: string;
  name: string;
  loopMs: number;
  /** What the animated SVG plays; missing when it only repeats the movement of its lines. */
  timeline?: PlayedTimeline;
  /** The drawing has actions or animations of its own: its frames go at the rates of a scene. */
  scene?: true;
  /** It plays one time. */
  once?: true;
  /** What lasts too little to be seen in the frames of this format. */
  brief?: readonly BriefThing[];
}

export type JobResult =
  | ({ kind: 'preview' } & Preview)
  | { kind: 'convert'; text: string; losses: string[]; from: SourceFormat }
  | SheetResult
  | { kind: 'validate'; /** All that stops the drawing, with what puts it right. */ errors: Problem[] }
  | { kind: 'review'; report: Report }
  | { kind: 'fix'; fix: FixResult };

export type ToWorker = { type: 'init'; lang: Lang; data: string } | { type: 'job'; id: number; job: Job };

export type JobOutcome =
  | { type: 'done'; result: JobResult }
  /** `problems`: all that is wrong in the text, when that is why. */
  | { type: 'failed'; failure: Failure; problems?: Problem[] }
  /** Not drawn because it is too big; `message` says why. */
  | { type: 'big'; message: string; problems: Problem[] }
  | { type: 'missing' }
  | { type: 'unsupported' }
  | { type: 'offline' };

/** `loading` tells whether the running job waits for the layout engine to arrive. */
export type FromWorker = { type: 'ready' } | { type: 'engine'; loading: boolean } | (JobOutcome & { id: number });
