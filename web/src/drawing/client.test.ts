import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Failure } from 'oak-format/engine/failure.js';
import type { Lang } from 'oak-format/engine/i18n/lang.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import type { ConvertResult, PreviewMeta } from '../api/schemas';
import { ApiError } from '../api/client';
import { NETWORK_ERROR } from '../api/errors';
import { BigError, createDrawing, DrawingError, TextError, type Drawing } from './client';
import type { SourcePreview } from '../../../src/draw-preview.ts';
import type { FileRefs, FromWorker, Job, ToWorker } from './protocol';

class FakeWorker extends EventTarget implements Worker {
  onmessage: Worker['onmessage'] = null;
  onmessageerror: Worker['onmessageerror'] = null;
  onerror: Worker['onerror'] = null;
  readonly posted: ToWorker[] = [];
  terminated = false;
  autoReady = true;

  postMessage(message: unknown, transfer: Transferable[]): void;
  postMessage(message: unknown, options?: StructuredSerializeOptions): void;
  postMessage(message: unknown, _transfer?: Transferable[] | StructuredSerializeOptions): void {
    const msg = message as ToWorker;
    this.posted.push(msg);
    if (msg.type === 'init' && this.autoReady) this.receive({ type: 'ready' });
  }

  terminate(): void {
    this.terminated = true;
  }

  receive(data: FromWorker): void {
    this.onmessage?.call(this, new MessageEvent<FromWorker>('message', { data }));
  }

  fail(): void {
    this.onerror?.call(this, new Event('error') as ErrorEvent);
  }
}

interface Harness {
  drawing: Drawing;
  workers: FakeWorker[];
  starts: number;
}

function make(options: { autoReady?: boolean; startWorker?: (workers: FakeWorker[]) => Worker; lang?: Lang; dataBase?: string; fileRefs?: () => FileRefs; freesOnAbort?: true } = {}): Harness {
  const workers: FakeWorker[] = [];
  let starts = 0;
  const drawing = createDrawing({
    startWorker: () => {
      starts += 1;
      if (options.startWorker) return options.startWorker(workers);
      const worker = new FakeWorker();
      worker.autoReady = options.autoReady ?? true;
      workers.push(worker);
      return worker;
    },
    lang: options.lang ?? 'es',
    dataBase: options.dataBase ?? '/data/hash',
    fileRefs: options.fileRefs ?? (() => 'refuse'),
    ...(options.freesOnAbort ? { freesOnAbort: true } : {}),
  });
  return {
    drawing,
    workers,
    get starts() {
      return starts;
    },
  };
}

const jobs = (worker: FakeWorker): { id: number; job: Job }[] =>
  worker.posted.flatMap((message) => (message.type === 'job' ? [{ id: message.id, job: message.job }] : []));

const META: PreviewMeta = { kind: 'flow', nodes: 1, edges: 0, width: 100, height: 60 };

const previewDone = (id: number, html = '<svg/>', meta: PreviewMeta = META): FromWorker => ({
  type: 'done',
  id,
  result: { kind: 'preview', html, meta, problems: [] },
});

const drawn = (html = '<svg/>'): SourcePreview => ({ html, meta: META, problems: [] });

async function rejected(promise: Promise<unknown>): Promise<unknown> {
  try {
    const value = await promise;
    throw new Error(`Expected a rejection, got ${String(value)}`);
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Expected a rejection')) throw err;
    return err;
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createDrawing', () => {
  it('starts the worker only when start() or a job asks for it, sending lang and dataBase', () => {
    const h = make({ lang: 'en', dataBase: '/data/abc' });
    expect(h.workers).toHaveLength(0);
    h.drawing.start();
    expect(h.starts).toBe(1);
    expect(h.workers).toHaveLength(1);
    expect(h.workers[0]?.posted[0]).toEqual({ type: 'init', lang: 'en', data: '/data/abc' });
  });

  it('runs canvas jobs before conversions and exports, and those before thumbnails', async () => {
    const h = make({ autoReady: false });
    const thumbnail = h.drawing.preview('thumb.json', '{}', undefined, undefined, 'thumbnail');
    const conversion = h.drawing.convert('{}', 'json');
    const canvas = h.drawing.preview('canvas.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.receive({ type: 'ready' });

    const first = jobs(worker)[0];
    expect(first?.job).toMatchObject({ kind: 'preview', file: 'canvas.json' });
    if (!first) throw new Error('No first job');
    worker.receive(previewDone(first.id));

    const second = jobs(worker)[1];
    expect(second?.job).toMatchObject({ kind: 'convert' });
    if (!second) throw new Error('No second job');
    worker.receive({ type: 'done', id: second.id, result: { kind: 'convert', text: 'x', losses: [], from: 'json' } });

    const third = jobs(worker)[2];
    expect(third?.job).toMatchObject({ kind: 'preview', file: 'thumb.json' });
    if (!third) throw new Error('No third job');
    worker.receive(previewDone(third.id));

    await expect(canvas).resolves.toEqual(drawn());
    await expect(conversion).resolves.toEqual({ text: 'x', losses: [], from: 'json' } satisfies ConvertResult);
    await expect(thumbnail).resolves.toEqual(drawn());
  });

  it('replaces a waiting canvas job for the same file and page with the newer one', async () => {
    const h = make({ autoReady: false });
    const first = h.drawing.preview('a.json', '{"v":1}', 'one');
    const firstFailure = rejected(first);
    const second = h.drawing.preview('a.json', '{"v":2}', 'one');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.receive({ type: 'ready' });

    expect(jobs(worker)).toHaveLength(1);
    const job = jobs(worker)[0];
    expect(job?.job).toMatchObject({ kind: 'preview', file: 'a.json', page: 'one', text: '{"v":2}' });
    if (!job) throw new Error('No job');
    worker.receive(previewDone(job.id));

    expect((await firstFailure) as { name?: string }).toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toEqual(drawn());
  });

  it.each([
    ['a live drawing', 'the document', 'live', 'canvas'],
    ['the document', 'a live drawing', 'canvas', 'live'],
  ] as const)('does not drop %s that waits when %s is asked for, and draws them in order', async (_first, _second, one, two) => {
    const h = make({ autoReady: false });
    const first = h.drawing.preview('a.json', '{"v":1}', 'one', undefined, one);
    const second = h.drawing.preview('a.json', '{"v":2}', 'one', undefined, two);
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.receive({ type: 'ready' });
    worker.receive(previewDone(jobs(worker)[0]?.id ?? 0, '<svg>1</svg>'));
    worker.receive(previewDone(jobs(worker)[1]?.id ?? 0, '<svg>2</svg>'));
    await expect(first).resolves.toMatchObject({ html: '<svg>1</svg>' });
    await expect(second).resolves.toMatchObject({ html: '<svg>2</svg>' });
  });

  it('replaces a waiting live drawing with the newer one', async () => {
    const h = make({ autoReady: false });
    const old = rejected(h.drawing.preview('a.json', '{"v":1}', 'one', undefined, 'live'));
    const last = h.drawing.preview('a.json', '{"v":2}', 'one', undefined, 'live');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.receive({ type: 'ready' });
    expect(await old).toMatchObject({ name: 'AbortError' });
    expect(jobs(worker)[0]?.job).toMatchObject({ text: '{"v":2}' });
    worker.receive(previewDone(jobs(worker)[0]?.id ?? 0));
    await expect(last).resolves.toEqual(drawn());
  });

  it('does not replace a canvas job for another page', async () => {
    const h = make({ autoReady: false });
    const first = h.drawing.preview('a.json', '{"v":1}', 'one');
    const second = h.drawing.preview('a.json', '{"v":2}', 'two');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.receive({ type: 'ready' });

    expect(jobs(worker)).toHaveLength(1);
    const firstJob = jobs(worker)[0];
    if (!firstJob) throw new Error('No first job');
    worker.receive(previewDone(firstJob.id, '<svg>one</svg>'));
    await expect(first).resolves.toMatchObject({ html: '<svg>one</svg>' });

    const secondJob = jobs(worker)[1];
    expect(secondJob?.job).toMatchObject({ page: 'two', text: '{"v":2}' });
    if (!secondJob) throw new Error('No second job');
    worker.receive(previewDone(secondJob.id, '<svg>two</svg>'));
    await expect(second).resolves.toMatchObject({ html: '<svg>two</svg>' });
  });

  it('rejects a waiting job with AbortError when its signal aborts', async () => {
    const h = make({ autoReady: false });
    const controller = new AbortController();
    const promise = h.drawing.preview('a.json', '{}', undefined, controller.signal);
    controller.abort();
    const err = await rejected(promise);
    expect(err).toMatchObject({ name: 'AbortError' });
    const worker = h.workers[0];
    expect(worker ? jobs(worker) : []).toEqual([]);
  });

  it('rejects an aborted running job and ignores its late answer', async () => {
    const h = make();
    const controller = new AbortController();
    const first = h.drawing.preview('a.json', '{}', undefined, controller.signal);
    const firstFailure = rejected(first);
    const second = h.drawing.preview('b.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const firstJob = jobs(worker)[0];
    if (!firstJob) throw new Error('No first job');

    controller.abort();
    expect((await firstFailure) as { name?: string }).toMatchObject({ name: 'AbortError' });
    expect(jobs(worker)).toHaveLength(1);

    worker.receive(previewDone(firstJob.id, '<svg>late</svg>'));
    const secondJob = jobs(worker)[1];
    expect(secondJob?.job).toMatchObject({ kind: 'preview', file: 'b.json' });
    if (!secondJob) throw new Error('No second job');
    worker.receive(previewDone(secondJob.id, '<svg>b</svg>'));
    await expect(second).resolves.toEqual(drawn('<svg>b</svg>'));
  });

  it('replaces a retried canvas job waiting for a new worker with a newer one for the same file and page', async () => {
    const h = make({ autoReady: false });
    const first = h.drawing.preview('a.json', '{"v":1}', 'one');
    const firstFailure = rejected(first);
    const firstWorker = h.workers[0];
    if (!firstWorker) throw new Error('No worker');
    firstWorker.receive({ type: 'ready' });
    const firstJob = jobs(firstWorker)[0];
    expect(firstJob?.job).toMatchObject({ kind: 'preview', file: 'a.json', page: 'one', text: '{"v":1}' });
    if (!firstJob) throw new Error('No first job');

    firstWorker.fail();
    const secondWorker = h.workers[1];
    if (!secondWorker) throw new Error('No replacement worker');

    const second = h.drawing.preview('a.json', '{"v":2}', 'one');
    secondWorker.receive({ type: 'ready' });

    const secondJob = jobs(secondWorker)[0];
    expect(jobs(secondWorker)).toHaveLength(1);
    expect(secondJob?.job).toMatchObject({ kind: 'preview', file: 'a.json', page: 'one', text: '{"v":2}' });
    if (!secondJob) throw new Error('No replacement job');
    secondWorker.receive(previewDone(secondJob.id, '<svg>new</svg>'));

    await expect(second).resolves.toEqual(drawn('<svg>new</svg>'));
    expect((await firstFailure) as { name?: string }).toMatchObject({ name: 'AbortError' });
  });

  it('runs a newer waiting canvas job instead of retrying a crashed older one for the same file and page', async () => {
    const h = make({ autoReady: false });
    const first = h.drawing.preview('a.json', '{"v":1}', 'one');
    const firstFailure = rejected(first);
    const firstWorker = h.workers[0];
    if (!firstWorker) throw new Error('No worker');
    firstWorker.receive({ type: 'ready' });
    const firstJob = jobs(firstWorker)[0];
    if (!firstJob) throw new Error('No first job');

    const second = h.drawing.preview('a.json', '{"v":2}', 'one');
    firstWorker.fail();
    const secondWorker = h.workers[1];
    if (!secondWorker) throw new Error('No replacement worker');
    secondWorker.receive({ type: 'ready' });

    const secondJob = jobs(secondWorker)[0];
    expect(jobs(secondWorker)).toHaveLength(1);
    expect(secondJob?.job).toMatchObject({ kind: 'preview', file: 'a.json', page: 'one', text: '{"v":2}' });
    if (!secondJob) throw new Error('No newer job');
    secondWorker.receive(previewDone(secondJob.id, '<svg>new</svg>'));

    await expect(second).resolves.toEqual(drawn('<svg>new</svg>'));
    expect((await firstFailure) as { name?: string }).toMatchObject({ name: 'AbortError' });
  });

  it('reports a missing worker after 30 s without it becoming ready, not a crash or timeout', async () => {
    vi.useFakeTimers();
    const h = make({ autoReady: false });
    const promise = h.drawing.preview('a.json', '{}');
    const failure = rejected(promise);
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    expect(jobs(worker)).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(30_000);
    const err = await failure;
    expect(err).toBeInstanceOf(DrawingError);
    if (!(err instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(err.reason).toBe('missing');
    expect(err.message).toBe(panelTexts().preview.newVersion);
    expect(worker.terminated).toBe(true);
    expect(h.starts).toBe(1);
  });

  it('reports an offline worker after 30 s without it becoming ready when there is no connection', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', { onLine: false });
    const h = make({ autoReady: false });
    const promise = h.drawing.preview('a.json', '{}');
    const failure = rejected(promise);
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');

    await vi.advanceTimersByTimeAsync(30_000);
    const err = await failure;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(NETWORK_ERROR);
    expect(err).not.toBeInstanceOf(DrawingError);
    expect(worker.terminated).toBe(true);
  });

  it('rejects with NETWORK_ERROR when the worker fails before ready while offline and recovers with a new worker', async () => {
    const navigator = { onLine: false };
    vi.stubGlobal('navigator', navigator);
    const h = make({ autoReady: false });
    const promise = h.drawing.preview('a.json', '{}');
    const failure = rejected(promise);
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.fail();

    const err = await failure;
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(NETWORK_ERROR);
    expect(err).not.toBeInstanceOf(DrawingError);
    expect(worker.terminated).toBe(true);
    expect(h.starts).toBe(1);

    navigator.onLine = true;
    const next = h.drawing.preview('b.json', '{}');
    expect(h.starts).toBe(2);
    const second = h.workers[1];
    if (!second) throw new Error('No replacement worker');
    second.receive({ type: 'ready' });
    const job = jobs(second)[0];
    if (!job) throw new Error('No job');
    second.receive(previewDone(job.id));
    await expect(next).resolves.toEqual(drawn());
  });

  it('stops and starts the worker again when a job passes 30 s, rejecting with timeout', async () => {
    vi.useFakeTimers();
    const h = make();
    const promise = h.drawing.preview('a.json', '{}');
    const failure = rejected(promise);
    const first = h.workers[0];
    if (!first) throw new Error('No worker');
    expect(jobs(first)).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(30_000);
    const err = await failure;
    expect(err).toBeInstanceOf(DrawingError);
    if (!(err instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(err.reason).toBe('timeout');
    expect(err.message).toBe(panelTexts().preview.tooLarge);
    expect(first.terminated).toBe(true);
    expect(h.starts).toBe(2);
  });

  it('does not count the download of the layout engine as time of the job', async () => {
    vi.useFakeTimers();
    const h = make();
    const failure = rejected(h.drawing.preview('a.json', '{}'));
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.receive({ type: 'engine', loading: true });
    await vi.advanceTimersByTimeAsync(100_000);
    expect(worker.terminated).toBe(false);
    worker.receive({ type: 'engine', loading: false });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(worker.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await failure).toMatchObject({ reason: 'timeout' });
    expect(worker.terminated).toBe(true);
  });

  it('says that the browser is too old when the worker cannot run the layout engine', async () => {
    const h = make();
    const failure = rejected(h.drawing.preview('a.json', '{}'));
    const worker = h.workers[0];
    const job = worker && jobs(worker)[0];
    if (!worker || !job) throw new Error('No job');
    worker.receive({ type: 'unsupported', id: job.id });
    expect(await failure).toMatchObject({ reason: 'unsupported', message: panelTexts().preview.unsupported });
    const convert = h.drawing.convert('{}', 'json');
    expect(jobs(worker)).toHaveLength(2);
    worker.receive({ type: 'done', id: jobs(worker)[1]?.id ?? 0, result: { kind: 'convert', text: 'x', losses: [], from: 'json' } });
    await expect(convert).resolves.toMatchObject({ text: 'x' });
  });

  it('repeats a job once when the worker crashes', async () => {
    const h = make();
    const promise = h.drawing.preview('a.json', '{}');
    const first = h.workers[0];
    if (!first) throw new Error('No worker');
    expect(jobs(first)).toHaveLength(1);

    first.fail();
    expect(first.terminated).toBe(true);
    expect(h.starts).toBe(2);
    const second = h.workers[1];
    if (!second) throw new Error('No replacement worker');
    const retried = jobs(second)[0];
    expect(retried?.job).toMatchObject({ kind: 'preview', file: 'a.json' });
    if (!retried) throw new Error('No retried job');
    second.receive(previewDone(retried.id, '<svg>retry</svg>'));

    await expect(promise).resolves.toEqual(drawn('<svg>retry</svg>'));
  });

  it('rejects a second crash with crash, and the next job starts a new worker', async () => {
    const h = make();
    const promise = h.drawing.preview('a.json', '{}');
    const first = h.workers[0];
    if (!first) throw new Error('No worker');
    first.fail();
    const second = h.workers[1];
    if (!second) throw new Error('No second worker');
    second.fail();

    const err = await rejected(promise);
    expect(err).toBeInstanceOf(DrawingError);
    if (!(err instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(err.reason).toBe('crash');
    expect(err.message).toBe(panelTexts().preview.crashed);
    expect(second.terminated).toBe(true);
    expect(h.starts).toBe(2);

    const next = h.drawing.preview('b.json', '{}');
    expect(h.starts).toBe(3);
    const third = h.workers[2];
    if (!third) throw new Error('No third worker');
    const job = jobs(third)[0];
    if (!job) throw new Error('No job on third worker');
    third.receive(previewDone(job.id));
    await expect(next).resolves.toEqual(drawn());
  });

  it('rejects with missing when the worker file cannot be loaded', async () => {
    const h = make({ autoReady: false });
    const promise = h.drawing.preview('a.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    worker.fail();

    const err = await rejected(promise);
    expect(err).toBeInstanceOf(DrawingError);
    if (!(err instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(err.reason).toBe('missing');
    expect(err.message).toBe(panelTexts().preview.newVersion);
    expect(worker.terminated).toBe(true);
    expect(h.starts).toBe(1);

    const again = await rejected(h.drawing.preview('b.json', '{}'));
    expect(again).toBeInstanceOf(DrawingError);
    if (!(again instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(again.reason).toBe('missing');
    expect(h.starts).toBe(1);
  });

  it('rejects with unsupported when a module worker cannot be created', async () => {
    const h = make({
      startWorker: () => {
        throw new TypeError('module workers are not supported');
      },
    });
    const err = await rejected(h.drawing.preview('a.json', '{}'));
    expect(err).toBeInstanceOf(DrawingError);
    if (!(err instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(err.reason).toBe('unsupported');
    expect(err.message).toBe(panelTexts().preview.unsupported);
    expect(err.message).toContain('Chrome 110');
    expect(err.message).toContain('Firefox 114');
    expect(err.message).toContain('Safari 16.4');
    expect(h.starts).toBe(1);

    const again = await rejected(h.drawing.preview('b.json', '{}'));
    expect(again).toBeInstanceOf(DrawingError);
    if (!(again instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(again.reason).toBe('unsupported');
    expect(h.starts).toBe(1);
  });

  it('rejects with NETWORK_ERROR when the worker is offline', async () => {
    const h = make();
    const promise = h.drawing.preview('a.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const job = jobs(worker)[0];
    if (!job) throw new Error('No job');
    worker.receive({ type: 'offline', id: job.id });

    const err = await rejected(promise);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toBe(NETWORK_ERROR);

    const next = h.drawing.preview('b.json', '{}');
    const nextJob = jobs(worker)[1];
    if (!nextJob) throw new Error('No next job');
    worker.receive(previewDone(nextJob.id));
    await expect(next).resolves.toEqual(drawn());
  });

  it('rejects with missing when the worker reports a replaced file', async () => {
    const h = make();
    const promise = h.drawing.preview('a.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const job = jobs(worker)[0];
    if (!job) throw new Error('No job');
    worker.receive({ type: 'missing', id: job.id });

    const err = await rejected(promise);
    expect(err).toBeInstanceOf(DrawingError);
    if (!(err instanceof DrawingError)) throw new Error('Not a DrawingError');
    expect(err.reason).toBe('missing');
    expect(err.message).toBe(panelTexts().preview.newVersion);
  });

  it('keeps a failed 404 from the worker as a normal ApiError', async () => {
    const h = make();
    const promise = h.drawing.preview('a.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const job = jobs(worker)[0];
    if (!job) throw new Error('No job');
    const failure: Failure = { status: 404, error: 'Archivo no encontrado' };
    worker.receive({ type: 'failed', id: job.id, failure });

    const err = await rejected(promise);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).not.toBeInstanceOf(DrawingError);
    if (!(err instanceof ApiError)) throw new Error('Not an ApiError');
    expect(err.status).toBe(404);
    expect(err.message).toBe('Archivo no encontrado');
  });

  it('rejects with ApiError, its message and lines when the diagram is invalid', async () => {
    const h = make();
    const promise = h.drawing.preview('a.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const job = jobs(worker)[0];
    if (!job) throw new Error('No job');
    const diagnostic = { line: 3, col: 2, endCol: 7, message: 'nodo duplicado', path: 'nodes.1.id' };
    const failure: Failure = { status: 422, error: 'Documento inválido', errors: [diagnostic] };
    worker.receive({ type: 'failed', id: job.id, failure });

    const err = await rejected(promise);
    expect(err).toBeInstanceOf(ApiError);
    if (!(err instanceof ApiError)) throw new Error('Not an ApiError');
    expect(err.status).toBe(422);
    expect(err.message).toBe('Documento inválido');
    expect(err.diagnostics).toEqual([diagnostic]);
  });

  it('gives a partial drawing with its problems, and rejects with all of them when there is none', async () => {
    const h = make();
    const error = { line: 3, col: 2, endCol: 7, message: 'nodo duplicado', path: 'nodes.1.id', fixes: [] };
    const problems = [{ ...error, message: 'aviso', isNotice: true as const }, error];
    const first = h.drawing.preview('a.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const [job] = jobs(worker);
    if (!job) throw new Error('No job');
    worker.receive({ type: 'done', id: job.id, result: { kind: 'preview', ...drawn(), problems, isPartial: true } });
    await expect(first).resolves.toEqual({ ...drawn(), problems, isPartial: true });

    const second = h.drawing.preview('a.json', '{ }');
    worker.receive({ type: 'failed', id: jobs(worker)[1]?.id ?? 0, failure: { status: 422, error: 'mal', errors: [error] }, problems });
    const err = await rejected(second);
    if (!(err instanceof TextError)) throw new Error('Not a TextError');
    expect(err).toMatchObject({ status: 422, message: 'mal', problems, diagnostics: [error] });
  });

  it('holds a very big drawing, and draws that file alone when it is asked for', async () => {
    const h = make();
    const held = h.drawing.preview('big.json', '{}');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const problems = [{ line: 1, col: 1, endCol: 2, message: 'Too big.', path: 'series', fixes: [], isNotice: true as const }];
    worker.receive({ type: 'big', id: jobs(worker)[0]?.id ?? 0, message: 'Too big.', problems });
    const err = await rejected(held);
    expect(err).toBeInstanceOf(BigError);
    expect(err).toMatchObject({ reason: 'big', problems, message: panelTexts().preview.big('Too big.') });

    h.drawing.drawAnyway('big.json');
    const holdOf = async (file: string, use?: 'live' | 'thumbnail'): Promise<boolean> => {
      const pending = h.drawing.preview(file, '{ }', undefined, undefined, use);
      const last = jobs(worker).at(-1);
      worker.receive(previewDone(last?.id ?? 0));
      await pending;
      return last?.job.kind === 'preview' && last.job.holdsBig === true;
    };
    expect(await holdOf('big.json')).toBe(false);
    expect(await holdOf('big.json', 'live')).toBe(false);
    expect(await holdOf('other.json')).toBe(true);
    expect(await holdOf('other.json', 'live')).toBe(true);
    expect(await holdOf('other.json', 'thumbnail')).toBe(false);
  });

  it('sends convert and sheet jobs and reads fileRefs for each request', async () => {
    let refs: FileRefs = 'fetch';
    const h = make({ fileRefs: () => refs });
    const converted = h.drawing.convert('flow\n', 'oak', 'a.oak', 'postgres');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const convertJob = jobs(worker)[0];
    expect(convertJob?.job).toEqual({ kind: 'convert', text: 'flow\n', file: 'a.oak', to: 'oak', dialect: 'postgres' });
    if (!convertJob) throw new Error('No convert job');
    worker.receive({ type: 'done', id: convertJob.id, result: { kind: 'convert', text: '{"type":"flow"}', losses: ['nota'], from: 'oak' } });
    await expect(converted).resolves.toEqual({ text: '{"type":"flow"}', losses: ['nota'], from: 'oak' });

    const request = {
      file: 'pages.json',
      text: '{}',
      page: 'one',
      format: 'png' as const,
      options: { theme: 'dark' as const, background: 'solid' as const, scale: 2 },
    };
    const sheet = h.drawing.sheet(request);
    const sheetJob = jobs(worker)[1];
    expect(sheetJob?.job).toEqual({ kind: 'sheet', ...request, fileRefs: 'fetch' });
    if (!sheetJob) throw new Error('No sheet job');
    const sheetResult = { kind: 'sheet' as const, html: '<html/>', svg: '<svg/>', name: 'diagrama', loopMs: 1200 };
    worker.receive({ type: 'done', id: sheetJob.id, result: sheetResult });
    await expect(sheet).resolves.toEqual(sheetResult);

    refs = 'refuse';
    const preview = h.drawing.preview('pages.json', '{}', 'one');
    const previewJob = jobs(worker)[2];
    expect(previewJob?.job).toEqual({ kind: 'preview', file: 'pages.json', text: '{}', page: 'one', withDrawn: true, holdsBig: true, fileRefs: 'refuse' });
    if (!previewJob) throw new Error('No preview job');
    worker.receive(previewDone(previewJob.id));
    await expect(preview).resolves.toEqual(drawn());
  });

  it('sends validation jobs without extra fields and returns all their problems', async () => {
    const h = make();
    const pending = h.drawing.validate('{"type":"flow"}', 'json');
    const worker = h.workers[0];
    if (!worker) throw new Error('No worker');
    const job = jobs(worker)[0];
    expect(job?.job).toEqual({ kind: 'validate', text: '{"type":"flow"}', format: 'json' });
    if (!job) throw new Error('No job');
    const errors = [{ line: 2, col: 1, endCol: 2, message: 'nodo duplicado', path: 'nodes.0.id', fixes: [] }];
    worker.receive({ type: 'done', id: job.id, result: { kind: 'validate', errors } });
    await expect(pending).resolves.toEqual(errors);
  });
});

describe('a worker that nobody else waits for', () => {
  const WHAT = { text: '{}', format: 'json' as const };
  const kinds = (worker: FakeWorker | undefined): string[] => (worker ? jobs(worker).map(({ job }) => job.kind) : []);

  it('goes away with a fix that was given up on, and the next review starts at once in another one', async () => {
    vi.useFakeTimers();
    const h = make({ freesOnAbort: true });
    const controller = new AbortController();
    const fix = rejected(h.drawing.fix(WHAT, controller.signal));
    controller.abort();
    expect(await fix).toMatchObject({ name: 'AbortError' });
    void h.drawing.review(WHAT);
    expect(kinds(h.workers[0])).toEqual(['fix']);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.workers[0]?.terminated).toBe(true);
    expect(kinds(h.workers[1])).toEqual(['review']);
  });

  it('stays warm when a review that was given up on ends soon, and goes away when it does not', async () => {
    vi.useFakeTimers();
    const h = make({ freesOnAbort: true });
    const giveUp = async (): Promise<void> => {
      const controller = new AbortController();
      const review = rejected(h.drawing.review(WHAT, controller.signal));
      controller.abort();
      await review;
    };
    await giveUp();
    const [first] = h.workers;
    await vi.advanceTimersByTimeAsync(200);
    first?.receive({ type: 'failed', id: 1, failure: { status: 500, error: 'late' } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(first?.terminated).toBe(false);
    await giveUp();
    await vi.advanceTimersByTimeAsync(299);
    expect(first?.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(first?.terminated).toBe(true);
    expect(h.starts).toBe(2);
  });

  it('does not throw away the layout engine that is on its way', async () => {
    vi.useFakeTimers();
    const h = make({ freesOnAbort: true });
    const controller = new AbortController();
    const review = rejected(h.drawing.review(WHAT, controller.signal));
    const [worker] = h.workers;
    worker?.receive({ type: 'engine', loading: true });
    controller.abort();
    await review;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(worker?.terminated).toBe(false);
    worker?.receive({ type: 'engine', loading: false });
    await vi.advanceTimersByTimeAsync(300);
    expect(worker?.terminated).toBe(true);
  });

  it('is only for who asks for it: the worker of the canvas goes on', async () => {
    vi.useFakeTimers();
    const h = make();
    const controller = new AbortController();
    const preview = rejected(h.drawing.preview('a.json', '{}', undefined, controller.signal));
    controller.abort();
    await preview;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(h.workers[0]?.terminated).toBe(false);
  });
});
