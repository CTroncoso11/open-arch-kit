import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { type ServerResponse } from 'node:http';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { chromium, firefox, webkit, type Browser, type BrowserType, type Page } from 'playwright';
import { drawSource } from '../src/draw-source.js';
import { failureOf, type Failure } from 'oak-format/engine/failure.js';
import { langFrom, type Lang } from 'oak-format/engine/i18n/lang.js';
import { bindPage, closeServer, exampleCases, exampleFile, pageBundle, portOf, ROOT, startServer, textResponse, WEB_DIST } from './browser-lab.js';
import type { CaseOutcome, CaseRun, HeapMemory, ParityApi, ParityCase, RunInput } from './draw-parity-page.js';

const PORT = portOf(4957);
const BASE = `http://127.0.0.1:${PORT}`;
const LANGS: readonly Lang[] = ['es', 'en'];
const PERF = process.argv.includes('--perf');
const IMAGES = process.argv.includes('--images');

const INVALID_CASES: readonly ParityCase[] = [
  {
    name: 'invalid/json-syntax.json',
    file: 'roto.json',
    text: '{\n  "type": "flow"\n  "nodes": []\n}\n',
  },
  {
    name: 'invalid/json-bad-id.json',
    file: 'mal-id.json',
    text: '{\n  "type": "flow",\n  "nodes": [\n    { "id": "ok" },\n    { "id": "mal id" }\n  ],\n  "edges": []\n}\n',
  },
  {
    name: 'invalid/oak-unknown-tech.oak',
    file: 'tecnologia.oak',
    text: '# comentario\nflow right\n\nstart inicio\na "Hola" [tech: nopes]\ninicio -> a\n',
  },
  {
    name: 'invalid/oak-dangling.oak',
    file: 'colgante.oak',
    text: 'flow\n\nstart inicio\na "Hola"\ninicio -> a\na -> fantasma\n',
  },
  {
    name: 'invalid/oak-parse.oak',
    file: 'sobra.oak',
    text: 'flow right\n\na "Hola" sobra\n',
  },
  {
    name: 'invalid/mermaid-roto.mmd',
    file: 'roto.mmd',
    text: '\nnotadiagram here\n',
  },
  {
    name: 'invalid/structurizr-empty.dsl',
    file: 'modelo.dsl',
    text: 'workspace {',
  },
  {
    name: 'invalid/json-dangling.json',
    file: 'colgante.json',
    text: '{\n  "type": "flow",\n  "nodes": [{ "id": "a", "label": "A" }],\n  "edges": [{ "from": "a", "to": "fantasma" }]\n}\n',
  },
  {
    name: 'invalid/json-unknown-icon.json',
    file: 'icono.json',
    text: '{\n  "type": "flow",\n  "nodes": [{ "id": "a", "icon": "si:noexiste" }],\n  "edges": []\n}\n',
  },
  {
    name: 'invalid/unsupported.txt',
    file: 'x.txt',
    text: '{\n  "type": "flow",\n  "nodes": [],\n  "edges": []\n}\n',
  },
];

/** A grid of `cols` by `rows` boxes, with an arrow between rows every four boxes. */
function gridCase(cols: number, rows: number): ParityCase {
  const nodes = Array.from({ length: cols * rows }, (_, i) => ({ id: `n${i}`, label: `Node ${i}` }));
  const edges: { from: string; to: string }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols - 1; c++) edges.push({ from: `n${r * cols + c}`, to: `n${r * cols + c + 1}` });
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c += 4) edges.push({ from: `n${r * cols + c}`, to: `n${(r + 1) * cols + c}` });
  }
  return {
    name: `generated/${cols * rows}-nodes.json`,
    file: 'grid.json',
    text: JSON.stringify({ type: 'flow', title: `Generated ${cols * rows} nodes`, nodes, edges }),
  };
}

const chain = Array.from({ length: 9 }, (_, i) => ({ id: `n${i}`, label: `Step ${i}` }));
const chainEdges = chain.slice(1).map(({ id }, i) => ({ from: `n${i}`, to: id, label: `to ${i}` }));

/** Layouts that depend most on the engine and on the numbers of each platform. */
const LAYOUT_CASES: readonly ParityCase[] = [
  {
    name: 'generated/aspect.json',
    file: 'aspect.json',
    text: JSON.stringify({ type: 'flow', direction: 'right', aspect: 1.6, nodes: chain, edges: [...chainEdges, { from: 'n6', to: 'n1' }] }),
  },
  {
    name: 'generated/group-to-inside.json',
    file: 'group.json',
    text: JSON.stringify({
      type: 'state',
      states: [
        { id: 'begin', kind: 'start' },
        { id: 'open', label: 'Open', states: [{ id: 'draft', label: 'Draft' }, { id: 'review', label: 'Review' }] },
        { id: 'closed', label: 'Closed' },
      ],
      transitions: [
        { from: 'begin', to: 'open' },
        { from: 'open', to: 'draft', label: 'reset' },
        { from: 'draft', to: 'review' },
        { from: 'review', to: 'open', label: 'again' },
        { from: 'open', to: 'closed' },
      ],
    }),
  },
  {
    name: 'generated/decimal-sizes.json',
    file: 'decimals.json',
    text: JSON.stringify({ type: 'flow', nodes: chain.map((node, i) => ({ ...node, w: 120.1 + i * 7.37, h: 48.3 + i * 3.19 })), edges: [...chainEdges, { from: 'n0', to: 'n5' }] }),
  },
  gridCase(20, 10),
];

function assetsDir(): string {
  const dir = join(WEB_DIST, 'assets');
  if (!existsSync(dir)) throw new Error(`No está el panel construido en ${WEB_DIST}. Construye con: npm --prefix web run build -- --outDir ../node_modules/.oak-swarm/web-dist`);
  return dir;
}

function workerUrlOf(): string {
  const dir = assetsDir();
  const files = readdirSync(dir).filter((name) => name.endsWith('.js'));
  for (const name of files) {
    const source = readFileSync(join(dir, name), 'utf8');
    for (const match of source.matchAll(/new Worker\(new URL\(\s*['"`]([^'"`]+)['"`]/g)) {
      const raw = match[1];
      if (!raw || !raw.includes('worker')) continue;
      const base = basename(raw);
      if (existsSync(join(dir, base))) return `/assets/${base}`;
    }
  }
  const candidates = files.filter((name) => /^worker-.*\.js$/.test(name));
  if (candidates.length === 1 && candidates[0]) return `/assets/${candidates[0]}`;
  throw new Error('No se encontró el worker de dibujo en el panel construido.');
}

function dataBaseOf(): string {
  const dir = join(WEB_DIST, 'data');
  if (!existsSync(dir)) throw new Error('No se encontraron los datos de iconos del panel construido.');
  const found = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, 'icons')))
    .map((entry) => entry.name);
  if (found.length !== 1 || !found[0]) throw new Error(`Se esperaba un directorio de datos de iconos y hay ${found.length}.`);
  return `/data/${found[0]}`;
}

const PARITY_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Oak drawing parity</title></head><body><script type="module" src="/__parity/page.js"></script></body></html>';

async function serveSource(res: ServerResponse, url: URL): Promise<void> {
  const file = url.searchParams.get('file') ?? '';
  try {
    const body = await readFile(exampleFile(file), 'utf8');
    textResponse(res, 200, body);
  } catch {
    textResponse(res, 404, 'not found');
  }
}

type Expected = { type: 'done'; html: string; meta: unknown } | { type: 'failed'; failure: Failure };

async function nodeOutcome(item: ParityCase, lang: Lang): Promise<Expected> {
  langFrom(() => lang);
  try {
    const out = await drawSource(
      {
        file: exampleFile(item.file),
        text: item.text,
        ...(item.page === undefined ? {} : { page: item.page }),
      },
      exampleFile,
    );
    return { type: 'done', html: out.html, meta: out.meta };
  } catch (err) {
    return { type: 'failed', failure: failureOf(err) };
  }
}

function firstDiff(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  for (let i = 0; i < limit; i++) if (a.charCodeAt(i) !== b.charCodeAt(i)) return i;
  return limit;
}

function snippet(text: string, at: number): string {
  return JSON.stringify(text.slice(Math.max(0, at - 60), at + 100));
}

function describeOutcome(outcome: CaseOutcome): string {
  switch (outcome.type) {
    case 'done':
      return `vista previa de ${outcome.result.html.length} bytes`;
    case 'failed':
      return `fallo ${outcome.failure.status}: ${outcome.failure.error}`;
    case 'offline':
      return 'sin conexión';
    case 'error':
      return `error: ${outcome.message}`;
  }
}

function compareOutcome(expected: Expected, actual: CaseOutcome): string | undefined {
  if (expected.type === 'done') {
    if (actual.type !== 'done') return `se esperaba dibujo y hubo ${describeOutcome(actual)}`;
    if (actual.result.html !== expected.html) {
      const at = firstDiff(expected.html, actual.result.html);
      return `HTML distinto en el byte ${at} (Node ${expected.html.length} B, navegador ${actual.result.html.length} B): Node ${snippet(expected.html, at)} navegador ${snippet(actual.result.html, at)}`;
    }
    if (!isDeepStrictEqual(actual.result.meta, expected.meta)) {
      return `meta distinta: Node ${JSON.stringify(expected.meta)} navegador ${JSON.stringify(actual.result.meta)}`;
    }
    return undefined;
  }
  if (actual.type !== 'failed') return `se esperaba fallo ${expected.failure.status} y hubo ${describeOutcome(actual)}`;
  if (!isDeepStrictEqual(actual.failure, expected.failure)) {
    return `fallo distinto: Node ${JSON.stringify(expected.failure)} navegador ${JSON.stringify(actual.failure)}`;
  }
  return undefined;
}

async function runPage(page: Page, input: RunInput): Promise<CaseRun[]> {
  return page.evaluate(async (payload: RunInput) => {
    const api = (globalThis as { __oakParity?: ParityApi }).__oakParity;
    if (!api) throw new Error('La página de paridad no está lista.');
    return api.run(payload);
  }, input);
}

async function measureIframe(page: Page, html: string): Promise<number> {
  return page.evaluate(async (source: string) => {
    const api = (globalThis as { __oakParity?: ParityApi }).__oakParity;
    if (!api) throw new Error('La página de paridad no está lista.');
    return api.iframeLoad(source);
  }, html);
}

async function pageMemory(page: Page): Promise<HeapMemory | null> {
  return page.evaluate(() => {
    const api = (globalThis as { __oakParity?: ParityApi }).__oakParity;
    return api?.memory() ?? null;
  });
}

async function disposePage(page: Page): Promise<void> {
  await page.evaluate(() => {
    (globalThis as { __oakParity?: ParityApi }).__oakParity?.dispose();
  });
}

interface ProcessRow {
  pid: number;
  name: string;
  executablePath: string;
  commandLine: string;
  workingSet: number;
}

function processRows(): ProcessRow[] {
  if (process.platform !== 'win32') return [];
  const script =
    "Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '*ms-playwright*' } | Select-Object ProcessId,Name,ExecutablePath,CommandLine,WorkingSetSize | ConvertTo-Json -Compress";
  let output = '';
  try {
    output = execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim();
  } catch {
    return [];
  }
  if (!output) return [];
  const parsed: unknown = JSON.parse(output);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.flatMap((raw): ProcessRow[] => {
    if (typeof raw !== 'object' || raw === null) return [];
    const record = raw as Record<string, unknown>;
    if (typeof record.ProcessId !== 'number' || typeof record.WorkingSetSize !== 'number') return [];
    return [
      {
        pid: record.ProcessId,
        name: typeof record.Name === 'string' ? record.Name : '',
        executablePath: typeof record.ExecutablePath === 'string' ? record.ExecutablePath : '',
        commandLine: typeof record.CommandLine === 'string' ? record.CommandLine : '',
        workingSet: record.WorkingSetSize,
      },
    ];
  });
}

interface TabMemory {
  jsHeap: HeapMemory | null;
  processBytes: number | undefined;
  processLabel: string;
}

async function tabMemoryOf(engine: string, browser: Browser, page: Page): Promise<TabMemory> {
  const jsHeap = await pageMemory(page);
  const rows = processRows();
  const ours = rows.filter((row) => row.executablePath.toLowerCase().includes(engine));
  let selected: ProcessRow[] = [];
  let label = 'procesos del navegador';
  if (engine === 'chromium') {
    label = 'proceso renderer';
    try {
      const session = await browser.newBrowserCDPSession();
      const info = (await session.send('SystemInfo.getProcessInfo')) as { processInfo: { id: number; type: string }[] };
      await session.detach();
      const ids = new Set(info.processInfo.filter((item) => item.type === 'renderer').map((item) => item.id));
      selected = ours.filter((row) => ids.has(row.pid));
    } catch {
      selected = [];
    }
    if (selected.length === 0) selected = ours;
  } else if (engine === 'firefox') {
    label = 'procesos de contenido';
    selected = ours.filter((row) => row.name.toLowerCase() === 'firefox.exe' && row.commandLine.includes('-isForBrowser'));
  } else if (engine === 'webkit') {
    label = 'proceso web';
    selected = ours.filter((row) => row.name.toLowerCase() === 'webkitwebprocess.exe');
  }
  if (selected.length === 0) selected = ours;
  const processBytes = selected.length > 0 ? selected.reduce((sum, row) => sum + row.workingSet, 0) : undefined;
  return { jsHeap, processBytes, processLabel: label };
}

interface EnginePerf {
  engine: string;
  examples: Map<string, { ms: number; warmMs?: number; iframeMs?: number }>;
  thousand: { ms: number; warmMs?: number; equal: boolean; difference?: string } | undefined;
  memory: TabMemory | undefined;
}

interface EngineResult {
  engine: string;
  results: Map<string, CaseRun>;
  elapsedMs: number;
  errors: string[];
}

async function runEngine(
  engine: string,
  browserType: BrowserType,
  workerUrl: string,
  dataBase: string,
  cases: readonly ParityCase[],
): Promise<EngineResult> {
  const started = Date.now();
  const browser = await browserType.launch();
  let page: Page | undefined;
  const results = new Map<string, CaseRun>();
  const errors: string[] = [];
  try {
    page = await bindPage(browser, `${BASE}/__parity`, () => {
      const api = (globalThis as { __oakParity?: ParityApi }).__oakParity;
      return api !== undefined;
    });
    for (const lang of LANGS) {
      const runs = await runPage(page, { workerUrl, dataBase, lang, cases });
      for (const run of runs) results.set(`${lang}\u0000${run.name}`, run);
    }
  } finally {
    if (page) await page.context().close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
  return { engine, results, elapsedMs: Date.now() - started, errors };
}

async function runPerf(
  engine: string,
  browserType: BrowserType,
  workerUrl: string,
  dataBase: string,
  validCases: readonly ParityCase[],
  thousand: { item: ParityCase; expected: Expected },
): Promise<EnginePerf> {
  const browser = await browserType.launch();
  let page: Page | undefined;
  const perf: EnginePerf = { engine, examples: new Map(), thousand: undefined, memory: undefined };
  try {
    page = await bindPage(browser, `${BASE}/__parity`, () => {
      const api = (globalThis as { __oakParity?: ParityApi }).__oakParity;
      return api !== undefined;
    });
    const timed = await runPage(page, { workerUrl, dataBase, lang: 'es', cases: validCases, repeats: 2, keepWorker: true, jobTimeoutMs: 120_000 });
    for (const run of timed) {
      const entry = { ms: run.ms, iframeMs: 0, ...(run.warmMs === undefined ? {} : { warmMs: run.warmMs }) };
      if (run.outcome.type === 'done') entry.iframeMs = await measureIframe(page, run.outcome.result.html);
      perf.examples.set(run.name, entry);
    }
    perf.memory = await tabMemoryOf(engine, browser, page);
    const [run] = await runPage(page, { workerUrl, dataBase, lang: 'es', cases: [thousand.item], repeats: 2, jobTimeoutMs: 120_000 });
    if (!run) {
      perf.thousand = { ms: 0, equal: false, difference: 'sin resultado' };
    } else {
      const difference = compareOutcome(thousand.expected, run.outcome);
      perf.thousand = {
        ms: run.ms,
        ...(run.warmMs === undefined ? {} : { warmMs: run.warmMs }),
        equal: difference === undefined,
        ...(difference === undefined ? {} : { difference }),
      };
    }
    await disposePage(page);
  } finally {
    if (page) await page.context().close().catch(() => undefined);
    await browser.close().catch(() => undefined);
  }
  return perf;
}

function formatMs(ms: number | undefined): string {
  return ms === undefined ? '-' : `${Math.round(ms)} ms`;
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

async function main(): Promise<number> {
  if (IMAGES) {
    const { runExportCheck } = await import('./check-export.js');
    return runExportCheck();
  }
  if (!existsSync(join(WEB_DIST, 'index.html'))) {
    throw new Error(`No está el panel construido en ${WEB_DIST}. Construye con: npm --prefix web run build -- --outDir ../node_modules/.oak-swarm/web-dist`);
  }
  const workerUrl = workerUrlOf();
  const dataBase = dataBaseOf();
  const bundle = await pageBundle(join(ROOT, 'scripts', 'draw-parity-page.ts'));
  const examples = exampleCases();
  const cases = [...examples, ...LAYOUT_CASES, ...INVALID_CASES];
  const expected = new Map<string, Expected>();
  for (const lang of LANGS) {
    for (const item of cases) {
      const outcome = await nodeOutcome(item, lang);
      if (outcome.type === 'failed' && !INVALID_CASES.includes(item)) throw new Error(`Node no dibuja ${item.name}: ${outcome.failure.error}`);
      expected.set(`${lang}\u0000${item.name}`, outcome);
    }
  }

  let thousand: { item: ParityCase; nodeMs: number; expected: Expected } | undefined;
  if (PERF) {
    const item = gridCase(40, 25);
    langFrom(() => 'es');
    const started = performance.now();
    const expectedThousand = await nodeOutcome(item, 'es');
    thousand = { item, nodeMs: performance.now() - started, expected: expectedThousand };
  }

  const server = await startServer({
    port: PORT,
    routes: [{ path: '/__parity', script: '/__parity/page.js', html: PARITY_HTML, bundle }],
    extra: async (url, _method, res) => {
      if (url.pathname !== '/api/source') return false;
      await serveSource(res, url);
      return true;
    },
  });
  const specs: readonly { name: string; type: BrowserType }[] = [
    { name: 'chromium', type: chromium },
    { name: 'firefox', type: firefox },
    { name: 'webkit', type: webkit },
  ];
  const engines: EngineResult[] = [];
  const perfResults = new Map<string, EnginePerf>();
  let failureCount = 0;
  try {
    const settled = await Promise.allSettled(
      specs.map(async (spec) => {
        try {
          return await runEngine(spec.name, spec.type, workerUrl, dataBase, cases);
        } catch (err) {
          throw new Error(`${spec.name}: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
        }
      }),
    );
    const launchErrors: string[] = [];
    for (const entry of settled) {
      if (entry.status === 'fulfilled') engines.push(entry.value);
      else launchErrors.push(entry.reason instanceof Error ? entry.reason.message : String(entry.reason));
    }
    if (launchErrors.length > 0) {
      for (const message of launchErrors) console.error(`ERROR ${message}`);
      failureCount += launchErrors.length;
    }
    if (PERF && engines.length > 0 && thousand) {
      const valid = cases.filter((item) => !item.name.startsWith('invalid/'));
      for (const spec of specs) {
        try {
          perfResults.set(spec.name, await runPerf(spec.name, spec.type, workerUrl, dataBase, valid, thousand));
        } catch (err) {
          console.error(`ERROR perf ${spec.name}: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
          failureCount++;
        }
      }
    }
  } finally {
    await closeServer(server);
  }

  const engineNames = specs.map((spec) => spec.name);
  const doneEngines = new Map(engines.map((result) => [result.engine, result]));
  console.log(`Panel: ${WEB_DIST}`);
  console.log(`Worker: ${workerUrl}  datos: ${dataBase}  motor: Node ${process.version}`);
  for (const item of cases) {
    const parts: string[] = [];
    let caseOk = true;
    for (const engineName of engineNames) {
      const result = doneEngines.get(engineName);
      if (!result) {
        caseOk = false;
        parts.push(`${engineName}: sin ejecución`);
        continue;
      }
      const failures: string[] = [];
      for (const lang of LANGS) {
        const expectedOutcome = expected.get(`${lang}\u0000${item.name}`);
        const actualRun = result.results.get(`${lang}\u0000${item.name}`);
        if (!expectedOutcome) {
          failures.push(`${lang}: falta el resultado de Node`);
          continue;
        }
        if (!actualRun) {
          failures.push(`${lang}: sin resultado del navegador`);
          continue;
        }
        const difference = compareOutcome(expectedOutcome, actualRun.outcome);
        if (difference) failures.push(`${lang}: ${difference}`);
      }
      if (failures.length > 0) {
        caseOk = false;
        parts.push(`${engineName}: FALLA ${failures.join(' | ')}`);
      } else {
        parts.push(`${engineName}: OK`);
      }
    }
    if (!caseOk) failureCount++;
    console.log(`${item.name.padEnd(34)} ${caseOk ? 'OK  ' : 'FALLA'}  ${parts.join('  ')}`);
  }

  for (const result of engines) {
    if (result.errors.length > 0) console.error(`ERROR ${result.engine}: ${result.errors.join('; ')}`);
    console.log(`Motor ${result.engine}: ${result.elapsedMs} ms`);
  }

  if (PERF && perfResults.size > 0) {
    console.log('');
    console.log('Medidas (es, primera vista y repetición sin cambios de layout):');
    for (const spec of specs) {
      const perf = perfResults.get(spec.name);
      if (!perf) continue;
      const rows = [...perf.examples.entries()];
      console.log(`perf ${perf.engine} ejemplos:`);
      for (const [name, entry] of rows) {
        console.log(
          `perf ${perf.engine} ${name} worker=${formatMs(entry.ms)} warm=${formatMs(entry.warmMs)} iframe=${formatMs(entry.iframeMs)}`,
        );
      }
      const firsts = rows.map(([, entry]) => entry.ms);
      const warms = rows.flatMap(([, entry]) => (entry.warmMs === undefined ? [] : [entry.warmMs]));
      const iframes = rows.flatMap(([, entry]) => (entry.iframeMs === undefined ? [] : [entry.iframeMs]));
      console.log(
        `perf ${perf.engine} mediana worker=${formatMs(median(firsts))} warm=${formatMs(median(warms))} iframe=${formatMs(median(iframes))}`,
      );
      if (perf.memory) {
        const heap = perf.memory.jsHeap ? `${(perf.memory.jsHeap.used / 1024 / 1024).toFixed(1)} MB` : 'no';
        const proc = perf.memory.processBytes === undefined ? 'no' : `${(perf.memory.processBytes / 1024 / 1024).toFixed(1)} MB (${perf.memory.processLabel})`;
        console.log(`perf ${perf.engine} memoria heap=${heap} proceso=${proc}`);
      }
      if (perf.thousand) {
        console.log(
          `perf ${perf.engine} 1000-nodos worker=${formatMs(perf.thousand.ms)} warm=${formatMs(perf.thousand.warmMs)} node=${formatMs(thousand?.nodeMs)} igual=${perf.thousand.equal}${perf.thousand.difference ? ` ${perf.thousand.difference}` : ''}`,
        );
        if (!perf.thousand.equal) failureCount++;
      }
    }
  }

  const totalFailures = failureCount + engines.reduce((sum, result) => sum + result.errors.length, 0);
  if (totalFailures > 0) {
    console.error(`Paridad con ${totalFailures} diferencia(s).`);
    return 1;
  }
  console.log('Paridad OK: ejemplos, páginas y textos inválidos coinciden con Node en los tres motores y los dos idiomas.');
  return 0;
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
