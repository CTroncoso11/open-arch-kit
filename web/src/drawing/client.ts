import type { ConvertResult, ConvertTarget } from '../api/schemas';
import type { SqlDialect } from '../../../src/convert/to-sql/dialects.ts';
import { errorsOf } from '../../../src/problems.ts';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { Failure } from 'oak-format/engine/failure.js';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { FixResult } from 'oak-format/engine/visual-lint/fixes.js';
import type { Report } from 'oak-format/engine/visual-lint/types.js';
import { ApiError } from '../api/client';
import { NETWORK_ERROR } from '../api/errors';
import type { FileRefs, FixJob, FromWorker, Job, JobResult, Preview, ReviewJob } from './protocol';
import { JobQueue } from './queue';
import type { DocFormat } from '../../../src/sync/json-yjs.ts';

/** Why the local drawing worker could not finish a job. */
export type DrawingErrorReason = 'crash' | 'timeout' | 'missing' | 'unsupported' | 'big';

export class DrawingError extends ApiError {
  constructor(
    readonly reason: DrawingErrorReason,
    message: string,
  ) {
    super(500, message);
  }
}

/** The drawing is so big that it waits until the person asks for it, with `drawAnyway`. */
export class BigError extends DrawingError {
  constructor(
    message: string,
    readonly problems: Problem[],
  ) {
    super('big', panelTexts().preview.big(message));
  }
}

/** The text cannot be drawn, and these are all its problems. */
export class TextError extends ApiError {
  constructor(
    { status, error }: Failure,
    readonly problems: Problem[],
  ) {
    super(status, error, errorsOf(problems));
  }
}

const failedError = (failure: Failure, problems: Problem[] | undefined): ApiError =>
  problems ? new TextError(failure, problems) : new ApiError(failure.status, failure.error, failure.errors ?? []);

export interface DrawingDeps {
  startWorker: () => Worker;
  lang: Lang;
  dataBase: string;
  fileRefs: () => FileRefs;
  /** Nobody else waits for this worker, so a job that is given up on takes its worker with it and the next one finds another. */
  freesOnAbort?: true;
}

/** `canvas`: the document. `live`: what a drag would leave. `thumbnail`: a small image. */
type PreviewUse = 'canvas' | 'live' | 'thumbnail';

export interface Drawing {
  preview(file: string, text: string, page?: string, signal?: AbortSignal, use?: PreviewUse): Promise<Preview>;
  convert(text: string, to: ConvertTarget | 'sql', file?: string, dialect?: SqlDialect): Promise<ConvertResult>;
  sheet(request: Omit<Extract<Job, { kind: 'sheet' }>, 'kind' | 'fileRefs'>, signal?: AbortSignal): Promise<Extract<JobResult, { kind: 'sheet' }>>;
  validate(text: string, format: DocFormat, signal?: AbortSignal): Promise<Problem[]>;
  /** What a person would see wrong in the finished drawing. A newer request takes the place of one that waits. */
  review(what: Omit<ReviewJob, 'kind'>, signal?: AbortSignal): Promise<Report>;
  /** Looks for changes of the text that leave fewer things wrong; the text stays as it is. */
  fix(what: Omit<FixJob, 'kind'>, signal?: AbortSignal): Promise<FixResult>;
  /** Draws this file even when it is very big, until the page is loaded again. */
  drawAnyway(file: string): void;
  /** Creates the worker before the first job needs it. */
  start(): void;
}

const CANVAS_PRIORITY = 3;
const EXPORT_PRIORITY = 2;
const THUMBNAIL_PRIORITY = 1;
const JOB_TIMEOUT_MS = 30_000;
/** A fix draws the diagram many times. */
const FIX_TIMEOUT_MS = 90_000;
/** A look at a usual drawing ends before this, and then its worker stays warm for the next one. Whoever aborts it by typing asks again later than this. */
const ABORTED_REVIEW_MS = 300;

interface Entry {
  job: Job;
  priority: number;
  key: string | undefined;
  signal: AbortSignal | undefined;
  retried: boolean;
  aborted: boolean;
  resolve: (result: JobResult) => void;
  reject: (error: unknown) => void;
  onDropped: () => void;
}

interface Running {
  entry: Entry;
  id: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** The layout engine is on its way: it is not time of the job, and to stop now would download it again. */
  isLoading: boolean;
  onAbort: () => void;
}

const abortError = (): Error => new DOMException('The operation was aborted.', 'AbortError');

function drawingError(reason: Exclude<DrawingErrorReason, 'big'>): DrawingError {
  const texts = panelTexts().preview;
  switch (reason) {
    case 'crash':
      return new DrawingError(reason, texts.crashed);
    case 'timeout':
      return new DrawingError(reason, texts.tooLarge);
    case 'missing':
      return new DrawingError(reason, texts.newVersion);
    case 'unsupported':
      return new DrawingError(reason, texts.unsupported);
  }
}

/** The document and what a drag shows never take the place of each other: who asked for one would not know that it has to ask again. */
const previewKey = (use: 'canvas' | 'live', file: string, page: string | undefined): string => `${use}\u0000${file}\u0000${page ?? ''}`;

/** Client of the drawing worker: one job at a time, ordered by priority, with a time limit and one retry after a crash. */
export function createDrawing(deps: DrawingDeps): Drawing {
  const queue = new JobQueue<Entry>();
  let worker: Worker | undefined;
  let ready = false;
  let readyTimer: ReturnType<typeof setTimeout> | undefined;
  let broken: Exclude<DrawingErrorReason, 'big'> | undefined;
  let running: Running | undefined;
  let nextId = 0;
  const asked = new Set<string>();

  function clearReadyTimer(): void {
    clearTimeout(readyTimer);
    readyTimer = undefined;
  }

  function stopWorker(): void {
    clearReadyTimer();
    const current = worker;
    worker = undefined;
    ready = false;
    if (!current) return;
    current.onmessage = null;
    current.onerror = null;
    current.onmessageerror = null;
    current.terminate();
  }

  function cleanup(current: Running): void {
    clearTimeout(current.timer);
    current.entry.signal?.removeEventListener('abort', current.onAbort);
  }

  function rejectQueue(error: unknown): void {
    for (let entry = queue.take(); entry !== undefined; entry = queue.take()) entry.reject(error);
  }

  function ensureWorker(): boolean {
    if (broken) {
      rejectQueue(drawingError(broken));
      return false;
    }
    if (worker) return true;
    let created: Worker;
    try {
      created = deps.startWorker();
    } catch {
      broken = 'unsupported';
      rejectQueue(drawingError('unsupported'));
      return false;
    }
    worker = created;
    ready = false;
    created.onmessage = (event: MessageEvent<FromWorker>) => onMessage(created, event.data);
    created.onerror = () => onWorkerError(created);
    created.onmessageerror = () => onWorkerError(created);
    readyTimer = setTimeout(() => onReadyTimeout(created), JOB_TIMEOUT_MS);
    created.postMessage({ type: 'init', lang: deps.lang, data: deps.dataBase });
    return true;
  }

  function limitOf({ job, aborted }: Entry): number {
    const isFix = job.kind === 'fix';
    if (aborted && deps.freesOnAbort) return isFix ? 0 : ABORTED_REVIEW_MS;
    return isFix ? FIX_TIMEOUT_MS : JOB_TIMEOUT_MS;
  }

  function startTimer(current: Running): void {
    clearTimeout(current.timer);
    current.timer = setTimeout(() => onTimeout(current), limitOf(current.entry));
  }

  function dispatch(entry: Entry): void {
    if (!worker) return;
    const id = ++nextId;
    const current: Running = {
      entry,
      id,
      timer: undefined,
      isLoading: false,
      onAbort: () => {
        if (running !== current || current.entry.aborted) return;
        current.entry.aborted = true;
        current.entry.reject(abortError());
        if (deps.freesOnAbort && !current.isLoading) startTimer(current);
      },
    };
    running = current;
    startTimer(current);
    entry.signal?.addEventListener('abort', current.onAbort, { once: true });
    worker.postMessage({ type: 'job', id, job: entry.job });
  }

  function pump(): void {
    if (running) return;
    if (broken) {
      rejectQueue(drawingError(broken));
      return;
    }
    if (queue.size === 0) return;
    if (!ensureWorker()) return;
    if (!ready) return;
    while (!running) {
      const entry = queue.take();
      if (!entry) return;
      if (entry.signal?.aborted) {
        entry.aborted = true;
        entry.reject(abortError());
        continue;
      }
      dispatch(entry);
    }
  }

  function onTimeout(current: Running): void {
    if (running !== current) return;
    running = undefined;
    cleanup(current);
    stopWorker();
    if (!current.entry.aborted) current.entry.reject(drawingError('timeout'));
    ensureWorker();
    pump();
  }

  function onReadyTimeout(started: Worker): void {
    if (worker !== started || ready) return;
    readyTimer = undefined;
    stopWorker();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      rejectQueue(new Error(NETWORK_ERROR));
      return;
    }
    broken = 'missing';
    rejectQueue(drawingError('missing'));
  }

  function onWorkerError(failed: Worker): void {
    if (worker !== failed) return;
    const wasReady = ready;
    const current = running;
    stopWorker();
    if (!wasReady) {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (!offline) broken = 'missing';
      const error = offline ? new Error(NETWORK_ERROR) : drawingError('missing');
      running = undefined;
      if (current) {
        cleanup(current);
        if (!current.entry.aborted) current.entry.reject(error);
      }
      rejectQueue(error);
      return;
    }
    if (!current) {
      pump();
      return;
    }
    running = undefined;
    cleanup(current);
    if (current.entry.aborted) {
      pump();
      return;
    }
    if (!current.entry.retried) {
      if (current.entry.key !== undefined && queue.has(current.entry.key)) {
        current.entry.aborted = true;
        current.entry.reject(abortError());
        ensureWorker();
        pump();
        return;
      }
      current.entry.retried = true;
      queue.add({
        value: current.entry,
        priority: current.entry.priority + 0.5,
        ...(current.entry.key === undefined ? {} : { key: current.entry.key }),
        ...(current.entry.signal ? { signal: current.entry.signal } : {}),
        onDropped: current.entry.onDropped,
      });
      ensureWorker();
      pump();
      return;
    }
    current.entry.reject(drawingError('crash'));
    pump();
  }

  function onMessage(from: Worker, message: FromWorker): void {
    if (worker !== from) return;
    if (message.type === 'ready') {
      clearReadyTimer();
      ready = true;
      pump();
      return;
    }
    if (!running) return;
    const current = running;
    if (message.type === 'engine') {
      clearTimeout(current.timer);
      current.isLoading = message.loading;
      if (!message.loading) startTimer(current);
      return;
    }
    if (current.id !== message.id) return;
    running = undefined;
    cleanup(current);
    if (!current.entry.aborted) {
      if (message.type === 'done') current.entry.resolve(message.result);
      else if (message.type === 'failed') current.entry.reject(failedError(message.failure, message.problems));
      else if (message.type === 'big') current.entry.reject(new BigError(message.message, message.problems));
      else if (message.type === 'missing' || message.type === 'unsupported') current.entry.reject(drawingError(message.type));
      else current.entry.reject(new Error(NETWORK_ERROR));
    }
    pump();
  }

  function request(job: Job, priority: number, key: string | undefined, signal: AbortSignal | undefined): Promise<JobResult> {
    if (broken) return Promise.reject(drawingError(broken));
    if (signal?.aborted) return Promise.reject(abortError());
    return new Promise<JobResult>((resolve, reject) => {
      const entry: Entry = {
        job,
        priority,
        key,
        signal,
        retried: false,
        aborted: false,
        resolve,
        reject,
        onDropped: () => {
          entry.aborted = true;
          reject(abortError());
        },
      };
      queue.add({
        value: entry,
        priority,
        ...(key === undefined ? {} : { key }),
        ...(signal ? { signal } : {}),
        onDropped: entry.onDropped,
      });
      if (!entry.aborted) pump();
    });
  }

  return {
    start() {
      if (worker || broken) return;
      ensureWorker();
      pump();
    },

    drawAnyway(file) {
      asked.add(file);
    },

    async preview(file, text, page, signal, use = 'canvas') {
      const isHeld = use !== 'thumbnail' && !asked.has(file);
      const job: Job = { kind: 'preview', file, text, ...(page ? { page } : {}), ...(use === 'thumbnail' ? { still: true } : use === 'canvas' ? { withDrawn: true } : {}), ...(isHeld ? { holdsBig: true } : {}), fileRefs: deps.fileRefs() };
      const priority = use === 'thumbnail' ? THUMBNAIL_PRIORITY : CANVAS_PRIORITY;
      const key = use === 'thumbnail' ? undefined : previewKey(use, file, page);
      const result = await request(job, priority, key, signal);
      if (result.kind !== 'preview') throw new Error('Unexpected drawing result');
      const { kind: _kind, ...out } = result;
      return out;
    },

    async convert(text, to, file, dialect) {
      const job: Job = {
        kind: 'convert',
        text,
        ...(file === undefined ? {} : { file }),
        to,
        ...(dialect === undefined ? {} : { dialect }),
      };
      const result = await request(job, EXPORT_PRIORITY, undefined, undefined);
      if (result.kind !== 'convert') throw new Error('Unexpected conversion result');
      return { text: result.text, losses: result.losses, from: result.from };
    },

    async sheet(requestJob, signal) {
      const job: Job = { ...requestJob, kind: 'sheet', fileRefs: deps.fileRefs() };
      const result = await request(job, EXPORT_PRIORITY, undefined, signal);
      if (result.kind !== 'sheet') throw new Error('Unexpected sheet result');
      return result;
    },

    async validate(text, format, signal) {
      const job: Job = { kind: 'validate', text, format };
      const result = await request(job, EXPORT_PRIORITY, undefined, signal);
      if (result.kind !== 'validate') throw new Error('Unexpected validation result');
      return result.errors;
    },

    async review(what, signal) {
      const result = await request({ ...what, kind: 'review' }, THUMBNAIL_PRIORITY, 'review', signal);
      if (result.kind !== 'review') throw new Error('Unexpected review result');
      return result.report;
    },

    async fix(what, signal) {
      const result = await request({ ...what, kind: 'fix' }, EXPORT_PRIORITY, 'fix', signal);
      if (result.kind !== 'fix') throw new Error('Unexpected fix result');
      return result.fix;
    },
  };
}
