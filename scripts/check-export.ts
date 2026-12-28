import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from 'playwright';
import { sheetOf } from '../src/draw-source.js';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import { decodePng } from '../src/live-motion.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { lookHtml } from 'oak-format/engine/theme.js';
import { bindPage, closeServer, exampleCases, exampleFile, pageBundle, portOf, ROOT, startServer, textResponse, WEB_DIST } from './browser-lab.js';
import {
  comboPlan,
  errorPngRow,
  evaluateCompare,
  evaluatePdf,
  evaluateWebp,
  type Background,
  type EngineName,
  type ExportScale,
  type PdfRow,
  type PngRow,
  type ServerImage,
  type Theme,
  type WebpRow,
} from './check-export-checks.js';
import type { Plugin } from 'esbuild';
import type { CompareInput, ExportLabApi, LetterCheck, PdfInput, PdfReply, WebpReply } from './check-export-page.js';
import { closeReferenceBrowser, htmlToPngReference } from './reference-browser.js';

const PORT = portOf(4959);
const BASE = `http://127.0.0.1:${PORT}`;
const REF_CONCURRENCY = 8;
const REF_TIMEOUT_MS = 90_000;
const PAGES_PER_ENGINE = 2;
const SAMPLES_DIR = join(ROOT, 'node_modules', '.oak-swarm', 'd', 'samples');
const SAMPLE_PNGS = [
  { key: 'flow.json|light|1|solid', file: 'flow-light-1x.png' },
  { key: 'flow.json|dark|1|solid', file: 'flow-dark-1x.png' },
  { key: 'flow.json|light|1|transparent', file: 'flow-transparent-1x.png' },
] as const;
const SAMPLE_PDF = { key: 'flow.json|light|3|solid', file: 'flow-light-3x.pdf' };

interface EngineSpec {
  name: EngineName;
  type: BrowserType;
}

const ENGINE_SPECS: readonly EngineSpec[] = [
  { name: 'chromium', type: chromium },
  { name: 'firefox', type: firefox },
  { name: 'webkit', type: webkit },
];

interface Combo {
  key: string;
  example: string;
  theme: Theme;
  background: Background;
  scale: ExportScale;
  html: string;
  transparent: boolean;
  wantPng: boolean;
}

interface RefResult {
  url: string;
  path: string;
  ms: number;
  bytes: number;
}

interface ReadyTask {
  combo: Combo;
  ref?: RefResult;
  error?: string;
}

interface AsyncQueue<T> {
  push(item: T): void;
  close(): void;
  take(): Promise<T | undefined>;
}

function asyncQueue<T>(): AsyncQueue<T> {
  const items: T[] = [];
  const waiters: Array<(item: T | undefined) => void> = [];
  let closed = false;
  return {
    push(item: T): void {
      if (closed) return;
      const waiter = waiters.shift();
      if (waiter) waiter(item);
      else items.push(item);
    },
    close(): void {
      closed = true;
      for (const waiter of waiters.splice(0)) waiter(undefined);
    },
    take(): Promise<T | undefined> {
      const item = items.shift();
      if (item !== undefined) return Promise.resolve(item);
      if (closed) return Promise.resolve(undefined);
      return new Promise<T | undefined>((resolve) => waiters.push(resolve));
    },
  };
}

interface RefQueue {
  cancel(): void;
  done: Promise<void>;
}

interface Engine {
  name: EngineName;
  browser: Browser;
  pages: Page[];
  formats: string[];
  letter: LetterCheck;
}



interface PdfOpenResult {
  ok: boolean;
  status: number | undefined;
  contentType: string;
  downloads: number;
  url: string;
  nonGray: number;
  white: number;
  failures: string[];
}

const EXPORT_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Oak export lab</title></head><body><script type="module" src="/__export/page.js"></script></body></html>';

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function letterHtml(font: string): string {
  return `<!doctype html><html><head><style>body{margin:0}.oak-sheet{width:800px;height:110px;background:#fff;color:#000;font-family:${font};font-size:64px;font-weight:700;line-height:110px;overflow:hidden;white-space:nowrap}</style></head><body><div class="oak-sheet">Hamburgefonstiv</div></body></html>`;
}

const LATO_LETTER = letterHtml('Lato');
const SYSTEM_LETTER = letterHtml('Arial, sans-serif');

async function buildCombos(): Promise<{ combos: Combo[]; htmls: Map<string, string>; exampleNames: string[] }> {
  const items = exampleCases();
  const htmls = new Map<string, string>();
  const exampleNames: string[] = [];
  for (const item of items) {
    exampleNames.push(item.name);
    const file = exampleFile(item.file);
    const source = await sheetOf({ file, text: item.text }, exampleFile, false);
    htmls.set(item.name, diagramPageHtml(source.spec, source.rendered));
  }
  const sampleKeys = new Set<string>(SAMPLE_PNGS.map((sample) => sample.key));
  const combos: Combo[] = [];
  for (const spec of comboPlan(exampleNames)) {
    const base = htmls.get(spec.example);
    if (base === undefined) continue;
    combos.push({
      ...spec,
      html: lookHtml(base, { theme: spec.theme, background: spec.background }),
      transparent: spec.background === 'transparent',
      wantPng: sampleKeys.has(spec.key),
    });
  }
  return { combos, htmls, exampleNames };
}

function startReferences(
  combos: readonly Combo[],
  dir: string,
  concurrency: number,
  onSettled: (combo: Combo, ref: RefResult | undefined, error: string | undefined) => void,
): RefQueue {
  const jobs = combos.map((combo, index) => ({ combo, index }));
  let cancelled = false;
  let failure: string | undefined;
  const runJob = async (job: { combo: Combo; index: number }): Promise<void> => {
    if (cancelled) {
      onSettled(job.combo, undefined, failure ?? 'reference generation cancelled');
      return;
    }
    const started = Date.now();
    try {
      const file = join(dir, `${job.index}.png`);
      const bytes = await withTimeout(
        htmlToPngReference(job.combo.html, file, {
          selector: '.oak-sheet',
          scale: job.combo.scale,
          transparent: job.combo.transparent,
        }),
        REF_TIMEOUT_MS,
        `server reference ${job.combo.key}`,
      );
      onSettled(job.combo, { url: `/__ref/${job.index}.png`, path: file, ms: Date.now() - started, bytes: bytes.length }, undefined);
    } catch (err) {
      const message = errorMessage(err);
      failure ??= message;
      cancelled = true;
      onSettled(job.combo, undefined, failure);
    }
  };
  const work = async (): Promise<void> => {
    for (let start = 0; start < jobs.length; start += concurrency) {
      const batch = jobs.slice(start, start + concurrency);
      await Promise.all(batch.map((job) => runJob(job)));
    }
  };
  const done = work().then(() => undefined);
  return {
    cancel: () => {
      cancelled = true;
    },
    done,
  };
}

function pageCompare(page: Page, input: CompareInput): Promise<CompareReply> {
  return page.evaluate(async (payload: CompareInput) => {
    const api = (globalThis as { __oakExport?: ExportLabApi }).__oakExport;
    if (!api) throw new Error('the export page is not ready');
    return api.compare(payload);
  }, input);
}

function pageWebp(page: Page, html: string, scale: ExportScale, transparent: boolean): Promise<WebpReply> {
  return page.evaluate(
    async (payload: { html: string; scale: ExportScale; transparent: boolean }) => {
      const api = (globalThis as { __oakExport?: ExportLabApi }).__oakExport;
      if (!api) throw new Error('the export page is not ready');
      return api.webp(payload);
    },
    { html, scale, transparent },
  );
}

function pagePdf(page: Page, input: PdfInput): Promise<PdfReply> {
  return page.evaluate(async (payload: PdfInput) => {
    const api = (globalThis as { __oakExport?: ExportLabApi }).__oakExport;
    if (!api) throw new Error('the export page is not ready');
    return api.makePdf(payload);
  }, input);
}

function pageLetters(page: Page, latoHtml: string, systemHtml: string): Promise<LetterCheck> {
  return page.evaluate(
    async (payload: { latoHtml: string; systemHtml: string }) => {
      const api = (globalThis as { __oakExport?: ExportLabApi }).__oakExport;
      if (!api) throw new Error('the export page is not ready');
      return api.compareLetters(payload.latoHtml, payload.systemHtml);
    },
    { latoHtml, systemHtml },
  );
}

function pageFormats(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const api = (globalThis as { __oakExport?: ExportLabApi }).__oakExport;
    if (!api) throw new Error('the export page is not ready');
    return api.formats();
  });
}

async function openEngine(spec: EngineSpec): Promise<Engine> {
  const browser = await spec.type.launch();
  try {
    const ready = (): boolean => {
      const api = (globalThis as { __oakExport?: ExportLabApi }).__oakExport;
      return api !== undefined;
    };
    const pages = await Promise.all(Array.from({ length: PAGES_PER_ENGINE }, () => bindPage(browser, `${BASE}/__export`, ready)));
    const first = pages[0];
    if (!first) throw new Error(`no page for ${spec.name}`);
    const formats = await pageFormats(first);
    const letter = await pageLetters(first, LATO_LETTER, SYSTEM_LETTER);
    return { name: spec.name, browser, pages, formats, letter };
  } catch (err) {
    await browser.close().catch(() => undefined);
    throw err;
  }
}

function letterFailures(check: LetterCheck): string[] {
  const failures: string[] = [];
  if (check.lato.ink < 500) failures.push(`letter: Lato image has too little ink (${check.lato.ink})`);
  if (check.system.ink < 500) failures.push(`letter: system image has too little ink (${check.system.ink})`);
  const widthDifference = Math.abs(check.lato.inkWidth - check.system.inkWidth);
  if (widthDifference < 5) {
    failures.push(`letter: Lato width ${check.lato.inkWidth}px vs system ${check.system.inkWidth}px differ by only ${widthDifference}px; embedded Lato not applied`);
  }
  if (check.differingPixels < 500) {
    failures.push(`letter: Lato and system differ in only ${check.differingPixels} px; embedded Lato not applied`);
  }
  return failures;
}

async function openPdfInChromium(file: string): Promise<PdfOpenResult> {
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, locale: 'en-US' });
    const page = await context.newPage();
    let downloads = 0;
    page.on('download', () => downloads++);
    const url = pathToFileURL(file).href;
    let status: number | undefined;
    let contentType = '';
    const failures: string[] = [];
    try {
      const response = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
      status = response?.status();
      contentType = response?.headers()['content-type'] ?? '';
      if (status !== 200) failures.push(`navigation status ${String(status)}`);
      if (!contentType.includes('application/pdf')) failures.push(`content-type is ${contentType}`);
    } catch (err) {
      failures.push(`navigation failed: ${errorMessage(err)}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 1200));
    let nonGray = 0;
    let white = 0;
    try {
      if (page.url() !== url) failures.push(`viewer navigated to ${page.url()}`);
      const screenshot = await page.screenshot();
      const image = decodePng(screenshot);
      for (let i = 0; i < image.width * image.height; i++) {
        const r = image.data[i * 4] ?? 0;
        const g = image.data[i * 4 + 1] ?? 0;
        const b = image.data[i * 4 + 2] ?? 0;
        if (Math.max(r, g, b) - Math.min(r, g, b) > 10) nonGray++;
        if (r > 240 && g > 240 && b > 240) white++;
      }
      if (nonGray < 5000) failures.push(`screenshot has only ${nonGray} colored pixels`);
      if (white < 100000) failures.push(`screenshot has only ${white} white pixels`);
    } catch (err) {
      failures.push(`screenshot failed: ${errorMessage(err)}`);
    }
    if (downloads !== 0) failures.push(`PDF triggered ${downloads} download(s)`);
    return { ok: failures.length === 0, status, contentType, downloads, url: page.url(), nonGray, white, failures };
  } finally {
    await browser.close().catch(() => undefined);
  }
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function formatMs(ms: number): string {
  return `${Math.round(ms)} ms`;
}

async function main(): Promise<number> {
  if (!existsSync(join(WEB_DIST, 'index.html'))) {
    throw new Error(`No está el panel construido en ${WEB_DIST}. Construye con: npm --prefix web run build -- --outDir ../node_modules/.oak-swarm/web-dist`);
  }
  const startedAt = Date.now();
  langFrom(() => 'es');
  const { combos, exampleNames } = await buildCombos();
  const pdfCombo = combos.find((combo) => combo.key === SAMPLE_PDF.key);
  if (!pdfCombo) throw new Error(`missing PDF combo ${SAMPLE_PDF.key}`);
  const refDir = await mkdtemp(join(tmpdir(), 'oak-check-export-'));
  const labDrawing = join(ROOT, 'scripts', 'check-export-lab-drawing.ts');
  const labText = join(ROOT, 'scripts', 'check-export-lab-text.ts');
  const labDrawingPlugin: Plugin = {
    name: 'oak-check-export-lab-drawing',
    setup(build) {
      build.onResolve({ filter: /\/drawing\/index(?:\.ts)?$/ }, () => ({ path: labDrawing }));
      build.onResolve({ filter: /^\.\/text(?:\.ts)?$/ }, (args) =>
        args.importer.replace(/\\/g, '/').endsWith('/web/src/export/local/index.ts') ? { path: labText } : undefined,
      );
    },
  };
  const bundle = await pageBundle(join(ROOT, 'scripts', 'check-export-page.ts'), [labDrawingPlugin]);
  const refStartedAt = Date.now();
  let refsDoneAt: number | undefined;
  let queue: RefQueue | undefined;
  let readyQueues = new Map<EngineName, AsyncQueue<ReadyTask>>(ENGINE_SPECS.map((spec) => [spec.name, asyncQueue<ReadyTask>()]));
  let pngLoopMs = 0;
  let webpLoopMs = 0;
  let pdfLoopMs = 0;
  let server: Awaited<ReturnType<typeof startServer>> | undefined;
  let engines: Engine[] = [];
  const pngRows = new Map<EngineName, PngRow[]>();
  const webpRows = new Map<EngineName, WebpRow[]>();
  const pdfRows = new Map<EngineName, PdfRow>();
  const samplePngs = new Map<string, Buffer>();
  const refPaths = new Map<string, string>();
  let samplePdf: Buffer | undefined;
  let pdfOpen: PdfOpenResult | undefined;
  let totalFailures = 0;

  try {
    server = await startServer({
      port: PORT,
      routes: [{ path: '/__export', script: '/__export/page.js', html: EXPORT_HTML, bundle }],
      extra: async (url, method, res) => {
        if (!url.pathname.startsWith('/__ref/')) return false;
        const name = url.pathname.slice('/__ref/'.length);
        if (!/^\d+\.png$/.test(name)) {
          textResponse(res, 404, 'not found');
          return true;
        }
        try {
          const body = await readFile(join(refDir, name));
          res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
          res.end(method === 'HEAD' ? undefined : body);
        } catch {
          textResponse(res, 404, 'not found');
        }
        return true;
      },
    });
    queue = startReferences(combos, refDir, REF_CONCURRENCY, (combo, ref, error) => {
      if (ref !== undefined) refPaths.set(combo.key, ref.path);
      for (const ready of readyQueues.values()) {
        ready.push({ combo, ...(ref === undefined ? {} : { ref }), ...(error === undefined ? {} : { error }) });
      }
    });
    void queue.done.then(
      () => {
        refsDoneAt = Date.now();
        for (const ready of readyQueues.values()) ready.close();
      },
      () => {
        for (const ready of readyQueues.values()) ready.close();
      },
    );
    const opened = await Promise.allSettled(ENGINE_SPECS.map(openEngine));
    const launchErrors: string[] = [];
    for (const entry of opened) {
      if (entry.status === 'fulfilled') engines.push(entry.value);
      else launchErrors.push(errorMessage(entry.reason));
    }
    if (launchErrors.length > 0) throw new Error(`No se abrieron los tres motores: ${launchErrors.join('; ')}`);
    const byName = new Map(engines.map((engine) => [engine.name, engine]));
    for (const spec of ENGINE_SPECS) {
      const engine = byName.get(spec.name);
      if (!engine) throw new Error(`missing engine ${spec.name}`);
      pngRows.set(spec.name, []);
      webpRows.set(spec.name, []);
    }
    console.log(`Panel: ${WEB_DIST}`);
    console.log(`Puerto: ${PORT}  ejemplos: ${exampleNames.length}  PNG por motor: ${combos.length}  motores: ${engines.map((e) => e.name).join(', ')}`);

    const pngLoopStart = Date.now();
    const runPngWorker = async (engine: Engine, page: Page): Promise<void> => {
      const rows = pngRows.get(engine.name);
      const tasks = readyQueues.get(engine.name);
      if (!rows || !tasks) return;
      for (;;) {
        const task = await tasks.take();
        if (!task) return;
        const { combo, ref, error } = task;
        if (ref === undefined) throw new Error(`server reference failed: ${error ?? 'unknown error'}`);
        try {
          const reply = await pageCompare(page, {
            html: combo.html,
            scale: combo.scale,
            transparent: combo.transparent,
            serverUrl: `${BASE}${ref.url}`,
            wantPng: combo.wantPng && engine.name === 'chromium',
          });
          rows.push(evaluateCompare(engine.name, combo, reply));
          if (engine.name === 'chromium' && reply.localPngBase64 !== undefined) {
            const sample = SAMPLE_PNGS.find((item) => item.key === combo.key);
            if (sample) samplePngs.set(sample.file, Buffer.from(reply.localPngBase64, 'base64'));
          }
        } catch (err) {
          rows.push(errorPngRow(engine.name, combo, errorMessage(err)));
        }
      }
    };
    await Promise.all(engines.flatMap((engine) => engine.pages.map((page) => runPngWorker(engine, page))));

    pngLoopMs = Date.now() - pngLoopStart;
    const webpStart = Date.now();
    const webpCombos = combos.filter(
      (combo) => combo.theme === 'light' && combo.scale === 1 && (combo.background === 'solid' || combo.example === 'flow.json'),
    );
    for (const combo of webpCombos) {
      const outcomes = await Promise.all(
        engines.map(async (engine) => {
          try {
            const page = engine.pages[0];
            if (!page) throw new Error(`no page for ${engine.name}`);
            const reply = await pageWebp(page, combo.html, combo.scale, combo.transparent);
            return { engine, reply, error: undefined as string | undefined };
          } catch (err) {
            return { engine, reply: undefined as WebpReply | undefined, error: errorMessage(err) };
          }
        }),
      );
      for (const outcome of outcomes) {
        const rows = webpRows.get(outcome.engine.name);
        if (!rows) continue;
        const key = combo.key;
        const row = { key, example: combo.example, background: combo.background };
        if (outcome.reply === undefined) {
          rows.push({
            engine: outcome.engine.name,
            key: combo.key,
            example: combo.example,
            background: combo.background,
            supported: false,
            failures: [`error: ${outcome.error ?? 'unknown error'}`],
          });
        } else {
          rows.push(evaluateWebp(outcome.engine, row, outcome.reply));
        }
      }
    }

    webpLoopMs = Date.now() - webpStart;
    const pdfStart = Date.now();
    const pdfRefPath = refPaths.get(pdfCombo.key);
    if (pdfRefPath === undefined) throw new Error(`missing server reference for PDF combo ${pdfCombo.key}`);
    const pdfServer: ServerImage = decodePng(await readFile(pdfRefPath));
    const pdfInput: PdfInput = {
      html: pdfCombo.html,
      options: { theme: pdfCombo.theme, background: pdfCombo.background, scale: pdfCombo.scale },
    };
    const pdfOutcomes = await Promise.all(
      engines.map(async (engine) => {
        try {
          const page = engine.pages[0];
          if (!page) throw new Error(`no page for ${engine.name}`);
          const reply = await pagePdf(page, pdfInput);
          const bytes = Buffer.from(reply.base64, 'base64');
          return { engine, reply, bytes, error: undefined as string | undefined };
        } catch (err) {
          return { engine, reply: undefined as PdfReply | undefined, bytes: undefined as Buffer | undefined, error: errorMessage(err) };
        }
      }),
    );
    for (const outcome of pdfOutcomes) {
      if (outcome.reply === undefined || outcome.bytes === undefined) {
        pdfRows.set(outcome.engine.name, {
          engine: outcome.engine.name,
          ms: 0,
          bytes: 0,
          diffPercent: 1,
          diffPixels: 0,
          comparedPixels: 0,
          serverWidth: pdfServer.width,
          serverHeight: pdfServer.height,
          failures: [`error: ${outcome.error ?? 'unknown error'}`],
        });
        continue;
      }
      const row = evaluatePdf(outcome.engine.name, outcome.reply, outcome.bytes, outcome.reply.ms, pdfServer);
      pdfRows.set(outcome.engine.name, row);
      if (outcome.engine.name === 'chromium') samplePdf = outcome.bytes;
    }
    pdfLoopMs = Date.now() - pdfStart;

    const finishedEngines = engines;
    for (const engine of finishedEngines) {
      await engine.browser.close().catch(() => undefined);
    }
    engines = [];

    await mkdir(SAMPLES_DIR, { recursive: true });
    const sampleFailures: string[] = [];
    for (const sample of SAMPLE_PNGS) {
      const bytes = samplePngs.get(sample.file);
      if (!bytes) {
        sampleFailures.push(`sample: ${sample.file} was not produced`);
        continue;
      }
      await writeFile(join(SAMPLES_DIR, sample.file), bytes);
    }
    const pdfSampleFile = join(SAMPLES_DIR, SAMPLE_PDF.file);
    if (samplePdf === undefined) {
      sampleFailures.push(`sample: ${SAMPLE_PDF.file} was not produced`);
    } else {
      await writeFile(pdfSampleFile, samplePdf);
      pdfOpen = await openPdfInChromium(pdfSampleFile);
    }

    console.log('');
    console.log('PNG (local vs captura del servidor en Chromium con --disable-lcd-text):');
    for (const example of exampleNames) {
      const parts: string[] = [];
      let ok = true;
      for (const spec of ENGINE_SPECS) {
        const rows = (pngRows.get(spec.name) ?? []).filter((row) => row.example === example);
        const failed = rows.filter((row) => row.failures.length > 0);
        if (rows.length === 0 || failed.length > 0) ok = false;
        const worst = rows.reduce((max, row) => Math.max(max, row.diffPercent), 0);
        parts.push(`${spec.name}: ${rows.length === 0 ? 'sin datos' : failed.length > 0 ? 'FALLA' : `${(worst * 100).toFixed(2)}%`}`);
      }
      console.log(`${example.padEnd(24)} ${ok ? 'OK  ' : 'FALLA'}  ${parts.join('  ')}`);
    }

    console.log('');
    console.log('Resumen por motor:');
    const engineSummaries: string[] = [];
    for (const spec of ENGINE_SPECS) {
      const rows = pngRows.get(spec.name) ?? [];
      const failed = rows.filter((row) => row.failures.length > 0);
      const okRows = rows.filter((row) => row.failures.length === 0);
      const worst = rows.reduce<PngRow | undefined>((best, row) => (best === undefined || row.diffPercent > best.diffPercent ? row : best), undefined);
      const maxWidthDelta = rows.reduce((max, row) => Math.max(max, Math.abs(row.localWidth - row.serverWidth)), 0);
      const maxHeightDelta = rows.reduce((max, row) => Math.max(max, Math.abs(row.localHeight - row.serverHeight)), 0);
      const rasterMs = rows.map((row) => row.msRaster).filter((ms) => ms > 0);
      const compareMs = rows.map((row) => row.msCompare).filter((ms) => ms > 0);
      const line = `${spec.name}: PNG ${okRows.length}/${rows.length} OK, peor ${worst ? `${(worst.diffPercent * 100).toFixed(2)}% (${worst.example} ${worst.theme} ${worst.scale}x ${worst.background})` : '-'}, Δtamaño máx ${maxWidthDelta}×${maxHeightDelta} px, raster mediana ${formatMs(median(rasterMs))} máx ${formatMs(Math.max(...rasterMs, 0))} suma ${formatMs(rasterMs.reduce((sum, ms) => sum + ms, 0))}, comparación mediana ${formatMs(median(compareMs))} suma ${formatMs(compareMs.reduce((sum, ms) => sum + ms, 0))}`;
      engineSummaries.push(line);
      console.log(`  ${line}`);
    }

    console.log('');
    console.log('Letra (Lato incrustada vs Arial del sistema):');
    const letterFailuresAll: string[] = [];
    const finishedByName = new Map(finishedEngines.map((engine) => [engine.name, engine]));
    for (const spec of ENGINE_SPECS) {
      const engine = finishedByName.get(spec.name);
      if (!engine) continue;
      const failures = letterFailures(engine.letter);
      for (const failure of failures) letterFailuresAll.push(`letter ${spec.name}: ${failure}`);
      const check = engine.letter;
      console.log(
        `  ${spec.name}: Lato ancho ${check.lato.inkWidth}px tinta ${check.lato.ink}px, sistema ancho ${check.system.inkWidth}px tinta ${check.system.ink}px, Δancho ${Math.abs(check.lato.inkWidth - check.system.inkWidth)}px, distintos ${check.differingPixels}/${check.totalPixels} px  ${failures.length === 0 ? 'OK' : 'FALLA'}`,
      );
    }

    console.log('');
    console.log('WebP:');
    const webpFailuresAll: string[] = [];
    for (const spec of ENGINE_SPECS) {
      const rows = webpRows.get(spec.name) ?? [];
      const failed = rows.filter((row) => row.failures.length > 0);
      for (const row of failed) {
        for (const failure of row.failures) webpFailuresAll.push(`webp ${spec.name} ${row.example} ${row.background}: ${failure}`);
      }
      const supported = rows.filter((row) => row.supported);
      const skipped = rows.filter((row) => !row.supported && row.failures.length === 0);
      const exact = supported.filter((row) => row.failures.length === 0);
      const mime = rows.find((row) => row.reply)?.reply?.mime ?? '-';
      console.log(
        `  ${spec.name}: ${supported.length}/${rows.length} soportado (${mime}), ${exact.length} sin píxeles distintos${skipped.length > 0 ? `, ${skipped.length} omitido(s) porque el navegador no escribe WebP` : ''}  ${failed.length === 0 ? 'OK' : 'FALLA'}`,
      );
    }

    console.log('');
    console.log('PDF:');
    const pdfFailuresAll: string[] = [];
    for (const spec of ENGINE_SPECS) {
      const row = pdfRows.get(spec.name);
      if (!row) {
        pdfFailuresAll.push(`pdf ${spec.name}: no result`);
        console.log(`  ${spec.name}: sin datos  FALLA`);
        continue;
      }
      for (const failure of row.failures) pdfFailuresAll.push(`pdf ${spec.name}: ${failure}`);
      const info = row.info;
      const reply = row.reply;
      const detail = info && reply
        ? `exportLocally, MediaBox ${info.widthPt}×${info.heightPt} pt, imagen ${info.widthPx}×${info.heightPx} px vs PNG servidor ${row.serverWidth}×${row.serverHeight} px, ${(row.diffPercent * 100).toFixed(2)}% distintos (${row.diffPixels}/${row.comparedPixels}), inflado ${info.inflatedLength} B = ${info.widthPx * info.heightPx * 3} B, ${row.bytes} B, ${formatMs(row.ms)}`
        : `${row.bytes} B, ${formatMs(row.ms)}`;
      console.log(`  ${spec.name}: ${detail}  ${row.failures.length === 0 ? 'OK' : 'FALLA'}`);
    }
    if (pdfOpen) {
      for (const failure of pdfOpen.failures) pdfFailuresAll.push(`pdf chromium open: ${failure}`);
      console.log(
        `  abierto en Chromium: HTTP ${String(pdfOpen.status)} ${pdfOpen.contentType}, descargas ${pdfOpen.downloads}, color ${pdfOpen.nonGray} px, blanco ${pdfOpen.white} px  ${pdfOpen.ok ? 'OK' : 'FALLA'}`,
      );
    } else {
      pdfFailuresAll.push('pdf chromium open: not opened');
    }

    if (server !== undefined) {
      await closeServer(server).catch(() => undefined);
      server = undefined;
    }
    for (const sample of SAMPLE_PNGS) console.log(`Muestra: ${join(SAMPLES_DIR, sample.file)}`);
    console.log(`Muestra: ${pdfSampleFile}`);

    const pngFailuresAll: string[] = [];
    for (const spec of ENGINE_SPECS) {
      for (const row of pngRows.get(spec.name) ?? []) {
        for (const failure of row.failures) {
          pngFailuresAll.push(`png ${spec.name} ${row.example} ${row.theme} ${row.scale}x ${row.background}: ${failure}`);
        }
      }
    }
    const allFailures = [...pngFailuresAll, ...letterFailuresAll, ...webpFailuresAll, ...pdfFailuresAll, ...sampleFailures];
    totalFailures = allFailures.length;
    console.log('');
    if (allFailures.length > 0) {
      console.log('FALLOS:');
      for (const failure of allFailures) console.log(`  ${failure}`);
    }
    console.log(
      `Fases: referencias servidor ${refsDoneAt === undefined ? 'en curso' : formatMs(refsDoneAt - refStartedAt)}, PNG ${formatMs(pngLoopMs)}, WebP ${formatMs(webpLoopMs)}, PDF ${formatMs(pdfLoopMs)}`,
    );
    console.log(`Tiempo total: ${formatMs(Date.now() - startedAt)}`);
    if (totalFailures > 0) {
      console.error(`Exportación con ${totalFailures} fallo(s).`);
      return 1;
    }
    console.log('Exportación OK: PNG, WebP y PDF coinciden con el servidor en Chromium, Firefox y WebKit.');
    return 0;
  } finally {
    for (const engine of engines) await engine.browser.close().catch(() => undefined);
    engines = [];
    for (const ready of readyQueues.values()) ready.close();
    queue?.cancel();
    await closeReferenceBrowser().catch(() => undefined);
    await queue?.done.catch(() => undefined);
    if (server) await closeServer(server).catch(() => undefined);
    await rm(refDir, { recursive: true, force: true });
  }
}

export async function runExportCheck(): Promise<number> {
  return main();
}

const entry = process.argv[1];
if (entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)) {
  runExportCheck().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.stack ?? err.message : String(err));
      process.exitCode = 1;
    },
  );
}
