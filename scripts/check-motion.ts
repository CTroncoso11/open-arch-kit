import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from 'playwright';
import { exportDiagram } from '../src/api.js';
import { closeBrowser } from '../src/browser.js';
import { exampleFile } from './browser-lab.js';
import { sheetOf } from '../src/draw-source.js';
import { applyMotion } from 'oak-format/engine/motion/index.js';
import { diagramPageHtml } from 'oak-format/engine/page.js';
import { lookHtml } from 'oak-format/engine/theme.js';
import type { DiagramSpec, RenderedDiagram } from 'oak-format/engine/types.js';

const PORT = 4960;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const WEB_E = join(ROOT, 'node_modules', '.oak-swarm', 'web-e');
const MOTION_FORMATS = ['gif', 'webp-animated', 'webm', 'mp4'] as const;
const EXAMPLE_NAMES = ['flow.json', 'wireframe.json'] as const;
const MIME: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

type EngineName = 'chromium' | 'firefox' | 'webkit';
type MotionFormat = (typeof MOTION_FORMATS)[number];

interface EngineSpec {
  name: EngineName;
  type: BrowserType;
}

const ENGINES: readonly EngineSpec[] = [
  { name: 'chromium', type: chromium },
  { name: 'firefox', type: firefox },
  { name: 'webkit', type: webkit },
];

interface FrameInput {
  html: string;
  fps: number;
  seconds: number;
  scale: 1 | 2 | 3;
  transparent: boolean;
}

interface FrameMeasurement {
  count: number;
  width: number;
  height: number;
  ms: number;
}

interface ExportInput {
  format: MotionFormat;
  html: string;
  loopMs: number;
  scale: 1 | 2 | 3;
  transparent: boolean;
}

interface ExportMeasurement {
  ms: number;
  size: number;
  type: string;
  base64: string;
}

interface MotionLabApi {
  warm(): Promise<boolean>;
  measureFrames(input: FrameInput): Promise<FrameMeasurement>;
  frameDifference(html: string): Promise<number>;
  runExport(input: ExportInput): Promise<ExportMeasurement>;
}

interface Example {
  name: string;
  spec: DiagramSpec;
  rendered: RenderedDiagram;
  html: string;
}

interface BrowserExport {
  engine: EngineName;
  example: string;
  format: MotionFormat;
  ms: number;
  size: number;
  frames: number | undefined;
  type: string;
  file: string;
}

interface CliExport {
  example: string;
  format: MotionFormat;
  size: number;
  frames: number | undefined;
  file: string;
}

const PAGE_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Oak motion lab</title></head><body><script type="module" src="/__motion/page.js"></script></body></html>';

const PAGE_SOURCE = `
import { fontFaceCss } from './web/src/export/local/fonts';
import { frames } from './web/src/export/local/frames';
import { exportMotion } from './web/src/export/local/motion';

async function warm() {
  await fontFaceCss();
  return true;
}

async function measureFrames(input) {
  const started = performance.now();
  const generator = frames(input.html, { fps: input.fps, seconds: input.seconds }, { scale: input.scale, transparent: input.transparent });
  let count = 0;
  let width = 0;
  let height = 0;
  for await (const image of generator) {
    count++;
    width = image.width;
    height = image.height;
  }
  return { count, width, height, ms: performance.now() - started };
}

async function frameDifference(html) {
  let first;
  let index = 0;
  let changed = 0;
  for await (const image of frames(html, { fps: 20, seconds: 2 }, { scale: 1, transparent: false })) {
    if (index === 0) {
      first = image.data.slice();
    } else {
      for (let i = 0; i < image.data.length; i++) if (image.data[i] !== first[i]) changed++;
      break;
    }
    index++;
  }
  return changed;
}

async function runExport(input) {
  const started = performance.now();
  const blob = await exportMotion(input.format, input.html, input.loopMs, { scale: input.scale, transparent: input.transparent });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { ms: performance.now() - started, size: bytes.length, type: blob.type, base64: btoa(binary) };
}

globalThis.__oakMotion = { warm, measureFrames, frameDifference, runExport };
`;

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function inside(base: string, file: string): string | undefined {
  const abs = resolve(base, file);
  if (abs === base || abs.startsWith(base + sep)) return abs;
  return undefined;
}

function textResponse(res: ServerResponse, status: number, text: string, type = 'text/plain; charset=utf-8'): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(text);
}

async function serveStatic(res: ServerResponse, url: URL): Promise<void> {
  const pathname = decodeURIComponent(url.pathname);
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const abs = inside(WEB_E, rel);
  if (!abs) return textResponse(res, 404, 'not found');
  try {
    const body = await readFile(abs);
    res.writeHead(200, { 'content-type': MIME[extname(abs).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    textResponse(res, 404, 'not found');
  }
}

function startServer(pageBundle: string, workerBundle: string): Promise<Server> {
  const server = createServer((req, res) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') return textResponse(res, 405, 'method not allowed');
    const url = new URL(req.url ?? '/', BASE);
    const handle = async (): Promise<void> => {
      if (url.pathname === '/__motion' || url.pathname === '/__motion/') return textResponse(res, 200, PAGE_HTML, 'text/html; charset=utf-8');
      if (url.pathname === '/__motion/page.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        res.end(pageBundle);
        return;
      }
      if (url.pathname === '/__motion/motion.worker.ts' || url.pathname === '/__motion/motion.worker.js') {
        res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
        res.end(workerBundle);
        return;
      }
      await serveStatic(res, url);
    };
    handle().catch((err: unknown) => {
      if (res.headersSent) res.destroy();
      else textResponse(res, 500, errorMessage(err));
    });
  });
  return new Promise<Server>((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolveServer(server));
  });
}

async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
}

async function bundlePage(): Promise<string> {
  const result = await esbuild.build({
    stdin: { contents: PAGE_SOURCE, resolveDir: ROOT, sourcefile: 'motion-page.ts', loader: 'ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
  });
  const output = result.outputFiles?.[0];
  if (!output) throw new Error('could not bundle the motion page');
  return output.text;
}

async function bundleWorker(): Promise<string> {
  const result = await esbuild.build({
    entryPoints: [join(ROOT, 'web', 'src', 'export', 'local', 'motion.worker.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
  });
  const output = result.outputFiles?.[0];
  if (!output) throw new Error('could not bundle the motion worker');
  return output.text;
}

async function loadExamples(): Promise<Example[]> {
  const out: Example[] = [];
  for (const name of EXAMPLE_NAMES) {
    const file = exampleFile(name);
    const text = await readFile(file, 'utf8');
    const source = await sheetOf({ file, text }, exampleFile, false);
    const movingSvg = applyMotion(source.rendered.svg, { hover: false });
    const html = lookHtml(diagramPageHtml(source.spec, { ...source.rendered, svg: movingSvg }), { animated: true });
    out.push({ name, spec: source.spec, rendered: source.rendered, html });
  }
  return out;
}

function waitForLab(page: Page): Promise<void> {
  return page.waitForFunction('Boolean(globalThis.__oakMotion)');
}

function apiCall<A, R>(page: Page, method: keyof MotionLabApi, input: A): Promise<R> {
  return page.evaluate(
    async (payload: { method: keyof MotionLabApi; input: A }) => {
      const api = (globalThis as typeof globalThis & { __oakMotion?: Record<string, (value: unknown) => Promise<unknown>> }).__oakMotion;
      const call = api?.[payload.method];
      if (!call) throw new Error('the motion lab is not ready');
      return call(payload.input);
    },
    { method, input },
  ) as Promise<R>;
}

function warmLab(page: Page): Promise<boolean> {
  return page.evaluate(async () => {
    const api = (globalThis as typeof globalThis & { __oakMotion?: MotionLabApi }).__oakMotion;
    if (!api) throw new Error('the motion lab is not ready');
    return api.warm();
  });
}

function measureFrames(page: Page, input: FrameInput): Promise<FrameMeasurement> {
  return apiCall<FrameInput, FrameMeasurement>(page, 'measureFrames', input);
}

function runExport(page: Page, input: ExportInput): Promise<ExportMeasurement> {
  return apiCall<ExportInput, ExportMeasurement>(page, 'runExport', input);
}

function frameDifference(page: Page, html: string): Promise<number> {
  return page.evaluate(async (value: string) => {
    const api = (globalThis as typeof globalThis & { __oakMotion?: MotionLabApi }).__oakMotion;
    if (!api) throw new Error('the motion lab is not ready');
    return api.frameDifference(value);
  }, html);
}

function ffprobeFrames(file: string): Promise<number | undefined> {
  return new Promise((resolveResult) => {
    execFile(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'default=nw=1:nk=1', file],
      { windowsHide: true },
      (err, stdout) => {
        if (err) return resolveResult(undefined);
        const value = Number.parseInt(String(stdout).trim().split(/\s+/)[0] ?? '', 10);
        resolveResult(Number.isFinite(value) ? value : undefined);
      },
    );
  });
}

function fallbackFrames(format: MotionFormat, bytes: Uint8Array): number | undefined {
  if (format === 'gif') {
    let count = 0;
    for (let i = 0; i + 2 < bytes.length; i++) {
      if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 0x04) count++;
    }
    return count > 0 ? count : undefined;
  }
  if (format === 'webp-animated') {
    let count = 0;
    for (let i = 0; i + 3 < bytes.length; i++) {
      if (bytes[i] === 0x41 && bytes[i + 1] === 0x4e && bytes[i + 2] === 0x4d && bytes[i + 3] === 0x46) count++;
    }
    return count > 0 ? count : undefined;
  }
  return undefined;
}

async function countFrames(file: string, format: MotionFormat, bytes: Uint8Array): Promise<number | undefined> {
  return (await ffprobeFrames(file)) ?? fallbackFrames(format, bytes);
}

function formatMs(ms: number): string {
  return `${Math.round(ms)} ms`;
}

async function main(): Promise<number> {
  if (!existsSync(join(WEB_E, 'index.html'))) {
    throw new Error(`No está el panel construido en ${WEB_E}. Construye con: npm --prefix web run build -- --outDir ../node_modules/.oak-swarm/web-e`);
  }
  const [pageBundle, workerBundle] = await Promise.all([bundlePage(), bundleWorker()]);
  const examples = await loadExamples();
  const byName = new Map(examples.map((example) => [example.name, example]));
  const flow = byName.get('flow.json');
  const wireframe = byName.get('wireframe.json');
  if (!flow || !wireframe) throw new Error('missing flow.json or wireframe.json');
  const tempDir = await mkdtemp(join(tmpdir(), 'oak-check-motion-'));
  const server = await startServer(pageBundle, workerBundle);
  const browsers: Browser[] = [];
  const frameRows: Array<{ engine: EngineName; example: string; frames: number; measurement: FrameMeasurement }> = [];
  const browserExports: BrowserExport[] = [];
  const cliExports: CliExport[] = [];
  let failed = false;

  try {
    console.log(`Panel: ${WEB_E}`);
    console.log(`Puerto: ${PORT}`);
    for (const spec of ENGINES) {
      const browser = await spec.type.launch();
      browsers.push(browser);
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', reducedMotion: 'reduce' });
      await context.route(/^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//, (route) => route.abort());
      const page = await context.newPage();
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      await page.goto(`${BASE}/__motion`, { waitUntil: 'domcontentloaded' });
      await waitForLab(page);
      await warmLab(page);
      await measureFrames(page, { html: flow.html, fps: 10, seconds: 0.1, scale: 1, transparent: false });
      const changed = await frameDifference(page, flow.html);
      if (changed === 0) throw new Error(`${spec.name}: frames did not move with prefers-reduced-motion: reduce`);
      console.log(`\n${spec.name} ${browser.version()} (reduced motion active, frame difference ${changed} px)`);

      const framePlans: Array<{ example: Example; fps: number; seconds: number }> = [
        { example: flow, fps: 20, seconds: 2 },
        { example: wireframe, fps: 20, seconds: 2 },
      ];
      if (spec.name === 'chromium') {
        framePlans.push({ example: flow, fps: 20, seconds: 20 }, { example: wireframe, fps: 20, seconds: 20 });
      }
      for (const plan of framePlans) {
        const frames = Math.round(plan.fps * plan.seconds);
        const measurement = await measureFrames(page, {
          html: plan.example.html,
          fps: plan.fps,
          seconds: plan.seconds,
          scale: 1,
          transparent: false,
        });
        frameRows.push({ engine: spec.name, example: plan.example.name, frames, measurement });
        console.log(
          `frames ${plan.example.name} ${frames}: ${formatMs(measurement.ms)} (${measurement.count} × ${measurement.width}×${measurement.height})`,
        );
      }

      const exportFormats: readonly MotionFormat[] = spec.name === 'chromium' ? MOTION_FORMATS : ['gif'];
      for (const example of examples) {
        for (const format of exportFormats) {
          try {
            const result = await runExport(page, { format, html: example.html, loopMs: 0, scale: 1, transparent: false });
            const bytes = Buffer.from(result.base64, 'base64');
            const file = join(tempDir, `${spec.name}-${example.name}-${format}.${format === 'webp-animated' ? 'webp' : format}`);
            await writeFile(file, bytes);
            const frames = await countFrames(file, format, new Uint8Array(bytes));
            browserExports.push({ engine: spec.name, example: example.name, format, ms: result.ms, size: result.size, frames, type: result.type, file });
            console.log(`export ${example.name} ${format}: ${formatMs(result.ms)}, ${result.size} bytes, ${frames ?? '?'} frames`);
          } catch (err) {
            console.log(`export ${example.name} ${format}: FAILED ${errorMessage(err)}`);
          }
        }
      }
      if (pageErrors.length > 0) console.log(`page errors: ${pageErrors.join('; ')}`);
    }
  } finally {
    for (const browser of browsers) await browser.close().catch(() => undefined);
    await closeServer(server);
  }

  try {
    console.log('\nCLI');
    for (const example of examples) {
      const dir = join(tempDir, 'cli');
      const base = example.name.replace(/\.[^.]+$/, '');
      const out = await exportDiagram(example.spec, dir, base, [...MOTION_FORMATS], { scale: 1, background: 'solid' });
      for (const format of MOTION_FORMATS) {
        const file = out.files[format];
        if (!file) continue;
        const bytes = await readFile(file);
        const frames = await countFrames(file, format, new Uint8Array(bytes));
        cliExports.push({ example: example.name, format, size: bytes.length, frames, file });
        console.log(`cli ${example.name} ${format}: ${bytes.length} bytes, ${frames ?? '?'} frames`);
      }
    }
    await closeBrowser();

    console.log('\nComparison with CLI:');
    for (const browserExport of browserExports) {
      const cli = cliExports.find((item) => item.example === browserExport.example && item.format === browserExport.format);
      if (!cli) continue;
      const delta = cli.size === 0 ? 0 : ((browserExport.size - cli.size) / cli.size) * 100;
      console.log(
        `${browserExport.engine} ${browserExport.example} ${browserExport.format}: browser ${browserExport.size} B / ${browserExport.frames ?? '?'} frames, CLI ${cli.size} B / ${cli.frames ?? '?'} frames, ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} %`,
      );
    }
  } catch (err) {
    failed = true;
    console.error(`CLI comparison failed: ${errorMessage(err)}`);
  } finally {
    await closeBrowser().catch(() => undefined);
    await rm(tempDir, { recursive: true, force: true });
  }

  const slowChromium = frameRows.filter((row) => row.engine === 'chromium' && row.frames === 40 && row.measurement.ms > 10_000);
  const slowGif = browserExports.filter((row) => row.engine === 'chromium' && row.format === 'gif' && row.ms > 10_000);
  if (slowChromium.length > 0 || slowGif.length > 0) {
    console.log('\nSLOW in Chromium (over 10 s):');
    for (const row of slowChromium) console.log(`  frames ${row.example} 40: ${formatMs(row.measurement.ms)}`);
    for (const row of slowGif) console.log(`  gif ${row.example}: ${formatMs(row.ms)}`);
    failed = true;
  }
  return failed ? 1 : 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err instanceof Error ? err.stack ?? err.message : String(err));
    process.exitCode = 1;
  },
);
