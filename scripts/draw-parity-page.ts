export type ParityLang = 'es' | 'en';

export interface ParityCase {
  name: string;
  file: string;
  text: string;
  page?: string;
}

export interface ParityFailure {
  status: number;
  error: string;
  errors?: unknown[];
}

export interface PreviewResult {
  kind: 'preview';
  html: string;
  meta: unknown;
}

export type CaseOutcome =
  | { type: 'done'; result: PreviewResult }
  | { type: 'failed'; failure: ParityFailure }
  | { type: 'offline' }
  | { type: 'error'; message: string };

export interface CaseRun {
  name: string;
  outcome: CaseOutcome;
  ms: number;
  warmMs?: number;
}

export interface RunInput {
  workerUrl: string;
  dataBase: string;
  lang: ParityLang;
  cases: readonly ParityCase[];
  repeats?: number;
  jobTimeoutMs?: number;
  keepWorker?: boolean;
}

export interface HeapMemory {
  used: number;
  total: number;
  limit: number;
}

export interface ParityApi {
  run(input: RunInput): Promise<CaseRun[]>;
  iframeLoad(html: string): Promise<number>;
  memory(): HeapMemory | null;
  dispose(): void;
}

type WorkerReply =
  | { type: 'ready' }
  | { type: 'done'; id: number; result: PreviewResult }
  | { type: 'failed'; id: number; failure: ParityFailure }
  | { type: 'offline'; id: number };

type Job = { kind: 'preview'; file: string; text: string; page?: string; fileRefs: 'fetch' };

const DEFAULT_JOB_TIMEOUT_MS = 60_000;
const READY_TIMEOUT_MS = 20_000;
const IFRAME_TIMEOUT_MS = 30_000;

let heldWorker: Worker | undefined;

function stopHeldWorker(): void {
  heldWorker?.terminate();
  heldWorker = undefined;
}

/** Waits for the worker to answer init, or fails when it errors or takes too long. */
function openWorker(workerUrl: string, dataBase: string, lang: ParityLang, timeoutMs: number): Promise<Worker> {
  const worker = new Worker(workerUrl, { type: 'module', name: `oak-parity-${lang}` });
  return new Promise<Worker>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      worker.terminate();
      reject(new Error(`el worker no respondió listo en ${timeoutMs} ms`));
    }, timeoutMs);
    const cleanup = (): void => {
      window.clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const onMessage = (event: MessageEvent<WorkerReply>): void => {
      if (event.data.type !== 'ready') return;
      cleanup();
      resolve(worker);
    };
    const onError = (event: ErrorEvent): void => {
      cleanup();
      worker.terminate();
      reject(new Error(`el worker falló antes de estar listo: ${event.message}`));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ type: 'init', lang, data: dataBase });
  });
}

/** Sends one job and resolves with its answer. */
function requestJob(worker: Worker, id: number, job: Job, timeoutMs: number): Promise<WorkerReply> {
  return new Promise<WorkerReply>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`sin respuesta del trabajo ${id} en ${timeoutMs} ms`));
    }, timeoutMs);
    const cleanup = (): void => {
      window.clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    const onMessage = (event: MessageEvent<WorkerReply>): void => {
      const message = event.data;
      if (message.type === 'ready' || message.id !== id) return;
      cleanup();
      resolve(message);
    };
    const onError = (event: ErrorEvent): void => {
      cleanup();
      reject(new Error(`el worker falló en el trabajo ${id}: ${event.message}`));
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    worker.postMessage({ type: 'job', id, job });
  });
}

function outcomeOf(reply: WorkerReply): CaseOutcome {
  if (reply.type === 'done') {
    if (reply.result.kind !== 'preview') return { type: 'error', message: 'resultado de vista previa inesperado' };
    return { type: 'done', result: reply.result };
  }
  if (reply.type === 'failed') return { type: 'failed', failure: reply.failure };
  if (reply.type === 'offline') return { type: 'offline' };
  return { type: 'error', message: 'respuesta de trabajador inesperada' };
}

async function run(input: RunInput): Promise<CaseRun[]> {
  stopHeldWorker();
  const timeoutMs = input.jobTimeoutMs ?? DEFAULT_JOB_TIMEOUT_MS;
  let worker: Worker;
  try {
    worker = await openWorker(input.workerUrl, input.dataBase, input.lang, READY_TIMEOUT_MS);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return input.cases.map((item) => ({ name: item.name, outcome: { type: 'error', message }, ms: 0 }));
  }
  if (input.keepWorker === true) heldWorker = worker;
  const repeats = Math.max(1, input.repeats ?? 1);
  const runs: CaseRun[] = [];
  let id = 0;
  try {
    for (const item of input.cases) {
      const job: Job = {
        kind: 'preview',
        file: item.file,
        text: item.text,
        ...(item.page === undefined ? {} : { page: item.page }),
        fileRefs: 'fetch',
      };
      let first: CaseOutcome;
      let ms = 0;
      let warmMs: number | undefined;
      const started = performance.now();
      try {
        const reply = await requestJob(worker, ++id, job, timeoutMs);
        ms = performance.now() - started;
        first = outcomeOf(reply);
        for (let repeat = 1; repeat < repeats; repeat++) {
          const againStarted = performance.now();
          const again = await requestJob(worker, ++id, job, timeoutMs);
          const took = performance.now() - againStarted;
          if (repeat === 1) warmMs = took;
          if (again.type === 'failed' || again.type === 'offline') first = outcomeOf(again);
        }
      } catch (err) {
        ms = performance.now() - started;
        first = { type: 'error', message: err instanceof Error ? err.message : String(err) };
      }
      runs.push({ name: item.name, outcome: first, ms, ...(warmMs === undefined ? {} : { warmMs }) });
    }
  } finally {
    if (input.keepWorker !== true) worker.terminate();
  }
  return runs;
}

/** Loads an HTML sheet in an offscreen iframe and measures from srcdoc to load. */
function iframeLoad(html: string): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:800px;border:0;';
    const started = performance.now();
    const timer = window.setTimeout(() => {
      cleanup();
      frame.remove();
      reject(new Error(`el iframe no cargó en ${IFRAME_TIMEOUT_MS} ms`));
    }, IFRAME_TIMEOUT_MS);
    const cleanup = (): void => {
      window.clearTimeout(timer);
      frame.removeEventListener('load', onLoad);
    };
    const onLoad = (): void => {
      if (!frame.contentDocument?.querySelector('.oak-sheet')) return;
      const ms = performance.now() - started;
      cleanup();
      frame.remove();
      resolve(ms);
    };
    frame.addEventListener('load', onLoad);
    frame.srcdoc = html;
    document.body.appendChild(frame);
  });
}

function memory(): HeapMemory | null {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number; jsHeapSizeLimit?: number };
  };
  const heap = perf.memory;
  if (!heap || typeof heap.usedJSHeapSize !== 'number' || typeof heap.totalJSHeapSize !== 'number' || typeof heap.jsHeapSizeLimit !== 'number') return null;
  return { used: heap.usedJSHeapSize, total: heap.totalJSHeapSize, limit: heap.jsHeapSizeLimit };
}

const api: ParityApi = {
  run,
  iframeLoad,
  memory,
  dispose: stopHeldWorker,
};

(globalThis as { __oakParity?: ParityApi }).__oakParity = api;
