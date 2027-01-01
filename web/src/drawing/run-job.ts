import { validateSource } from '../../../src/assist/validate.ts';
import { noFileRefs, type RefResolver } from '../../../src/diagram-ref.ts';
import { drawPreview, HeldDrawingError, ProblemsError } from '../../../src/draw-preview.ts';
import { convertSource, sheetOf, type SourceRequest } from '../../../src/draw-source.ts';
import type { Analysis, Problem } from 'oak-format/engine/analysis/types.js';
import { failureOf, HttpError } from 'oak-format/engine/failure.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { frameLoop } from 'oak-format/engine/motion-encode/loop.js';
import { applyMotion, playedMotion, timelineDurationMs, type MotionOptions, type Timeline } from 'oak-format/engine/motion/index.js';
import { motionOptionsOf, scenePlayOf } from 'oak-format/engine/motion/options.js';
import type { PlayedTimeline } from 'oak-format/engine/motion/types.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { platform } from 'oak-format/engine/platform/index.js';
import type { Platform, PlatformIcons } from 'oak-format/engine/platform/types.js';
import { errorsOf, withDrawingErrors } from '../../../src/problems.ts';
import { briefThings } from '../../../src/scene/brief.ts';
import { formatOf } from '../../../src/source.ts';
import { withoutEditor } from 'oak-format/engine/render/index.js';
import { rustProblem } from 'oak-format/engine/render/rust-module.js';
import { buildScene } from 'oak-format/engine/scene/index.js';
import { standaloneSvg } from 'oak-format/engine/standalone-svg.js';
import { lookHtml, type Look } from 'oak-format/engine/theme.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';
import type { ExportFormat } from '../api/schemas';
import { analysisOf } from './analysis';
import type { Job, JobOutcome, JobResult, Preview } from './protocol';
import type { DocFormat } from '../../../src/sync/json-yjs.ts';

interface IconQueue {
  begin(): void;
  pending(): string[];
  loadPending(): Promise<void>;
}

interface FileQueue {
  begin(): void;
  has(path: string): boolean;
  request(path: string): void;
  alias(written: string, resolved: string): void;
  pending(): string[];
  loadPending(): Promise<void>;
}

type PreviewJob = Extract<Job, { kind: 'preview' }>;
type ValidateJob = Extract<Job, { kind: 'validate' }>;
type SheetJob = Extract<Job, { kind: 'sheet' }>;
type ReviewJob = Extract<Job, { kind: 'review' | 'fix' }>;
type SourceResult = { spec: DiagramSpec; rendered: RenderedDiagram; name: string };

const MAX_PASSES = 5;
/** How long a person waits for a fix: after this, the best one found until then. */
const FIX_LIMIT_MS = 8_000;
const FRAME_FORMATS: ReadonlySet<ExportFormat> = new Set(['gif', 'webp-animated', 'webm', 'mp4']);
const ANIMATED_FORMATS: ReadonlySet<ExportFormat> = new Set(['svg-animated', ...FRAME_FORMATS]);

function isIconQueue(icons: PlatformIcons): icons is PlatformIcons & IconQueue {
  return (
    'begin' in icons &&
    'pending' in icons &&
    'loadPending' in icons &&
    typeof icons.begin === 'function' &&
    typeof icons.pending === 'function' &&
    typeof icons.loadPending === 'function'
  );
}

function isFileQueue(files: Platform['files']): files is Platform['files'] & FileQueue {
  return (
    'begin' in files &&
    'has' in files &&
    'request' in files &&
    'alias' in files &&
    'pending' in files &&
    'loadPending' in files &&
    typeof files.begin === 'function' &&
    typeof files.has === 'function' &&
    typeof files.request === 'function' &&
    typeof files.alias === 'function' &&
    typeof files.pending === 'function' &&
    typeof files.loadPending === 'function'
  );
}

class PendingFileError extends Error {}
class PendingIconError extends Error {}

function dirOf(file: string): string {
  const normalized = file.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return slash < 0 ? '' : normalized.slice(0, slash);
}

function refResolver(jobFile: string, queue: FileQueue | undefined): RefResolver {
  return (file) => {
    const path = platform.files.resolve(dirOf(jobFile), file);
    if (!queue) return path;
    queue.alias(file, path);
    if (!queue.has(path)) {
      queue.request(path);
      throw new PendingFileError(file);
    }
    return file;
  };
}

function requestOf(job: Extract<Job, { kind: 'preview' | 'sheet' }>): SourceRequest {
  return { file: job.file, text: job.text, ...(job.page === undefined ? {} : { page: job.page }) };
}

function analysed(text: string, format: DocFormat, icons: IconQueue | undefined): Analysis {
  const analysis = analysisOf(text, format, () => icons?.pending() ?? []);
  if (!analysis) throw new PendingIconError(format);
  return analysis;
}

/** What is wrong in the text, which only the canvas asks for: a small image is of a whole file or it is not made. */
function problemsOf({ file, text, still }: PreviewJob, icons: IconQueue | undefined): Analysis {
  const format = formatOf(file);
  return still || (format !== 'json' && format !== 'oak') ? { problems: [] } : analysed(text, format, icons);
}

/**
 * Everything that stops the drawing, with what puts it right: what the analysis finds, and what only drawing it finds.
 * The analysis goes first: it only knows that an icon is on its way when it is the first one to ask for it.
 */
async function errorsIn({ text, format }: ValidateJob, icons: IconQueue | undefined): Promise<Problem[]> {
  const { problems } = analysed(text, format, icons);
  return errorsOf(withDrawingErrors(problems, await validateSource(text, format)));
}

async function previewOf(job: PreviewJob, refs: RefResolver, icons: IconQueue | undefined): Promise<JobResult> {
  const { drawn, ...out }: Preview = await drawPreview({ ...requestOf(job), ...(job.still ? { still: job.still } : {}), ...(job.holdsBig ? { holdsBig: job.holdsBig } : {}) }, refs, problemsOf(job, icons));
  return { kind: 'preview', ...out, ...(drawn && job.withDrawn ? { drawn: withoutEditor(drawn) } : {}) };
}

/** The review has a worker of its own, so the one that draws does not carry its code. */
async function reviewOf(job: ReviewJob, icons: IconQueue | undefined): Promise<JobResult> {
  const { text, format, page } = job;
  const where = { format, ...(page === undefined ? {} : { page }) };
  const { lint } = await import('oak-format/engine/visual-lint/lint.js');
  // A search has to draw anyway, and only its own drawing asks for the icons that the technologies bring.
  const report = await lint(text, { ...where, ...(job.kind === 'review' && job.drawn ? { drawn: job.drawn } : {}) });
  if (job.kind === 'review') return { kind: 'review', report };
  // The look asked for the icons: without them the many drawings of the search would be for nothing.
  if ((icons?.pending().length ?? 0) > 0) throw new PendingIconError(format);
  const { fixDiagram } = await import('oak-format/engine/visual-lint/fixes.js');
  return { kind: 'fix', fix: await fixDiagram(text, { ...where, ...(job.findings ? { findings: job.findings } : {}), preserveManualRoutes: job.withManual !== true, limitMs: FIX_LIMIT_MS, first: report }) };
}

function lookOf(job: SheetJob): Look {
  return {
    ...(job.options.theme ? { theme: job.options.theme } : {}),
    ...(job.options.background ? { background: job.options.background } : {}),
  };
}

const playedOf = ({ totalMs, loop, steps }: Timeline): PlayedTimeline => ({
  totalMs,
  loop,
  steps: steps.map(({ startMs, holdMs, label }) => ({ startMs, holdMs, ...(label === undefined ? {} : { label }) })),
});

function sheetResult(job: SheetJob, source: SourceResult): JobResult {
  const look = lookOf(job);
  const motion = (hover: boolean): MotionOptions => motionOptionsOf(source.spec, { motion: job.options.motion, hover });
  const { preset, scene } = motion(false);
  const frames = FRAME_FORMATS.has(job.format);
  const animated = ANIMATED_FORMATS.has(job.format);
  const movingSvg = frames ? applyMotion(source.rendered.svg, motion(false)) : source.rendered.svg;
  const html = lookHtml(
    diagramPageHtml(source.spec, { ...source.rendered, svg: movingSvg }),
    frames && !preset ? { ...look, animated: true } : look,
  );
  const played = animated ? playedMotion(source.rendered.svg, motion(true)) : undefined;
  const svg = played
    ? standaloneSvg(played.svg, { ...look, animated: !preset })
    : standaloneSvg(source.rendered.svg, look);
  const loopMs = timelineDurationMs(source.rendered.svg, motion(false));
  const timeline = played?.timeline;
  const brief = frames && scene ? briefThings(buildScene(source.rendered.svg, scene, preset), scene, frameLoop(loopMs, { scene: true }).fps) : [];
  return {
    kind: 'sheet',
    html,
    svg,
    name: source.name,
    loopMs,
    ...(timeline ? { timeline: playedOf(timeline) } : {}),
    ...(scene ? { scene: true } : {}),
    ...(scenePlayOf(motion(false)).once ? { once: true } : {}),
    ...(brief.length > 0 ? { brief } : {}),
  };
}

/** Runs one drawing, conversion or sheet job, retrying when icons or referenced files must be fetched first. */
export async function runJob(job: Job): Promise<JobOutcome> {
  if (job.kind === 'convert') {
    try {
      const out = convertSource({
        text: job.text,
        file: job.file,
        from: job.from,
        to: job.to,
        dialect: job.dialect,
      });
      return { type: 'done', result: { kind: 'convert', text: out.text, losses: out.losses, from: out.from } };
    } catch (err) {
      return { type: 'failed', failure: failureOf(err) };
    }
  }

  const fileQueue = isFileQueue(platform.files) ? platform.files : undefined;
  const icons = isIconQueue(platform.icons) ? platform.icons : undefined;
  fileQueue?.begin();
  icons?.begin();
  const refs: RefResolver | undefined = !('fileRefs' in job) ? undefined : job.fileRefs === 'refuse' ? noFileRefs : refResolver(job.file, fileQueue);

  let pass = 0;
  for (;;) {
    pass++;
    let outcome: JobOutcome;
    try {
      if (job.kind === 'validate') {
        outcome = { type: 'done', result: { kind: 'validate', errors: await errorsIn(job, icons) } };
      } else if (job.kind === 'review' || job.kind === 'fix') {
        outcome = { type: 'done', result: await reviewOf(job, icons) };
      } else {
        const resolver = refs ?? noFileRefs;
        const result = job.kind === 'preview' ? await previewOf(job, resolver, icons) : sheetResult(job, await sheetOf(requestOf(job), resolver, false));
        outcome = { type: 'done', result };
      }
    } catch (err) {
      if (err instanceof HeldDrawingError) outcome = { type: 'big', message: err.message, problems: err.problems };
      // Some browsers turn WebAssembly off in their safest mode: no change to the diagram would help.
      else if (typeof WebAssembly === 'undefined' && rustProblem() !== '') outcome = { type: 'unsupported' };
      else outcome = { type: 'failed', failure: failureOf(err), ...(err instanceof ProblemsError ? { problems: err.problems } : {}) };
    }

    const pendingIcons = icons?.pending() ?? [];
    const pendingFiles = fileQueue?.pending() ?? [];
    if (pendingIcons.length === 0 && pendingFiles.length === 0) return outcome;
    if (pass >= MAX_PASSES) {
      return { type: 'failed', failure: failureOf(new Error(panelTexts().api.status(500))) };
    }

    if (pendingIcons.length > 0 && icons) {
      try {
        await icons.loadPending();
      } catch (err) {
        if (err instanceof TypeError) return { type: 'offline' };
        if (err instanceof HttpError && err.status === 404) return { type: 'missing' };
        return { type: 'failed', failure: failureOf(err) };
      }
    }
    if (pendingFiles.length > 0 && fileQueue) {
      try {
        await fileQueue.loadPending();
      } catch (err) {
        if (err instanceof TypeError) return { type: 'offline' };
        return { type: 'failed', failure: failureOf(err) };
      }
    }
  }
}
