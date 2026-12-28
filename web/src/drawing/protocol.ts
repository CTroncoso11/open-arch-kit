import type { EditFormat } from '../../../src/assist/prompt.ts';
import type { SourcePreview } from '../../../src/draw-preview.ts';
import type { ConvertTarget } from '../../../src/convert-to.ts';
import type { ExportOptions } from '../../../src/export-options.ts';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { Failure } from 'oak-format/engine/failure.js';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import type { BriefThing } from '../../../src/scene/brief.ts';
import type { SourceFormat } from '../../../src/source.ts';
import type { SqlDialect } from '../../../src/convert/to-sql/dialects.ts';
import type { ExportFormat } from '../api/schemas';

/** How a page that names another file is read: from the local server, or refused as in the cloud. */
export type FileRefs = 'fetch' | 'refuse';

export type Job =
  | { kind: 'preview'; file: string; text: string; page?: string; still?: true; fileRefs: FileRefs }
  | { kind: 'convert'; text: string; file?: string; from?: SourceFormat; to: ConvertTarget; dialect?: SqlDialect }
  | { kind: 'sheet'; file: string; text: string; page?: string; fileRefs: FileRefs; format: ExportFormat; options: ExportOptions }
  | { kind: 'validate'; text: string; format: EditFormat };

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
  | ({ kind: 'preview' } & SourcePreview)
  | { kind: 'convert'; text: string; losses: string[]; from: SourceFormat }
  | SheetResult
  | { kind: 'validate'; /** All that stops the drawing, with what puts it right. */ errors: Problem[] };

export type ToWorker = { type: 'init'; lang: Lang; data: string } | { type: 'job'; id: number; job: Job };

export type JobOutcome =
  | { type: 'done'; result: JobResult }
  /** `problems`: all that is wrong in the text, when that is why. */
  | { type: 'failed'; failure: Failure; problems?: Problem[] }
  | { type: 'missing' }
  | { type: 'unsupported' }
  | { type: 'offline' };

/** `loading` tells whether the running job waits for the layout engine to arrive. */
export type FromWorker = { type: 'ready' } | { type: 'engine'; loading: boolean } | (JobOutcome & { id: number });
