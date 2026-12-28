import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, type Browser, type BrowserType, type FrameLocator, type Page } from 'playwright';
import { createCloudApp } from '../cloud/src/app.js';
import { portOf } from './browser-lab.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** The built panel to check: it has to be built again after each change. */
const WEB_DIST = process.env.OAK_WEB_DIR ? resolve(process.env.OAK_WEB_DIR) : join(ROOT, 'node_modules', '.oak-swarm', 'web-dist');
const PORT = portOf(4958);
const BASE = `http://127.0.0.1:${PORT}`;
const UNDO_CAPTURE_WAIT_MS = 900;

const FLOW = {
  type: 'flow',
  title: 'Pedido',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Procesar' },
    { id: 'c', label: 'Entregar' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
};

interface CookiePair {
  name: string;
  value: string;
}

class CloudClient {
  private readonly cookies = new Map<string, string>();

  constructor(private readonly base: string) {}

  cookiePairs(): CookiePair[] {
    return [...this.cookies].map(([name, value]) => ({ name, value }));
  }

  async login(name: string): Promise<void> {
    const res = await fetch(`${this.base}/api/cloud/auth/local`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`POST /api/cloud/auth/local → ${res.status}: ${text}`);
    for (const line of res.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }

  async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (this.cookies.size > 0) headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

interface NodeBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CanvasState {
  ready: boolean;
  nodeIds: string[];
  nodes: Record<string, NodeBox>;
  edgeCount: number;
  edges: string[];
  labels: Record<string, string>;
  svg: string;
}

function delay(ms: number): Promise<void> {
  return new Promise((ok) => setTimeout(ok, ms));
}

async function waitUntil<T>(check: () => Promise<T | undefined | false>, timeoutMs: number, label: string): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Tiempo agotado: ${label}`);
    await delay(50);
  }
}

function canvasState(page: Page): Promise<CanvasState> {
  return page.evaluate(() => {
    const active = Array.from(document.querySelectorAll('iframe')).find((frame) => frame.getAttribute('aria-hidden') !== 'true');
    const doc = active?.contentDocument;
    const svg = doc?.querySelector('svg[data-oak]');
    if (!doc || !svg) {
      return { ready: false, nodeIds: [], nodes: {}, edgeCount: 0, edges: [], labels: {}, svg: '' };
    }
    const nodes: Record<string, { x: number; y: number; w: number; h: number }> = {};
    const labels: Record<string, string> = {};
    const nodeIds: string[] = [];
    for (const group of Array.from(svg.querySelectorAll('g.oak-node[data-id]'))) {
      const id = group.getAttribute('data-id') ?? '';
      if (!id) continue;
      nodeIds.push(id);
      nodes[id] = {
        x: Number(group.getAttribute('data-x')),
        y: Number(group.getAttribute('data-y')),
        w: Number(group.getAttribute('data-w')),
        h: Number(group.getAttribute('data-h')),
      };
      labels[id] = (group.textContent ?? '').trim();
    }
    const edgeEls = Array.from(svg.querySelectorAll('g.oak-edge')).filter((edge) => edge.closest('g.oak-ghosts, g.oak-ov') === null);
    const edges = edgeEls.map((edge) => `${edge.getAttribute('data-from') ?? ''}->${edge.getAttribute('data-to') ?? ''}`);
    const copy = svg.cloneNode(true) as SVGSVGElement;
    for (const el of Array.from(copy.querySelectorAll('g.oak-ov, g.oak-ghosts, .oak-march'))) el.remove();
    for (const el of Array.from(copy.querySelectorAll('[pathLength]'))) el.removeAttribute('pathLength');
    for (const el of [copy, ...Array.from(copy.querySelectorAll('.oak-sel, .oak-moving, .oak-on, .oak-both, .oak-focus'))]) {
      el.classList.remove('oak-sel', 'oak-moving', 'oak-on', 'oak-both', 'oak-focus');
    }
    for (const el of [copy, ...Array.from(copy.querySelectorAll('[class]'))]) {
      if ((el.getAttribute('class') ?? '').trim() === '') el.removeAttribute('class');
    }
    for (const el of Array.from(copy.querySelectorAll('[style]'))) {
      const kept = (el.getAttribute('style') ?? '')
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .filter((decl) => {
          const name = (decl.split(':')[0] ?? '').trim().toLowerCase();
          return name !== 'transform-box' && name !== 'transform-origin';
        })
        .join(';');
      if (kept) el.setAttribute('style', kept);
      else el.removeAttribute('style');
    }
    return {
      ready: true,
      nodeIds,
      nodes,
      edgeCount: edgeEls.length,
      edges,
      labels,
      svg: copy.outerHTML,
    };
  });
}

async function waitQuiet(pages: readonly Page[], stableMs = 350, timeoutMs = 15_000): Promise<string> {
  const end = Date.now() + timeoutMs;
  let lastA = '';
  let lastB = '';
  let stableSince = Date.now();
  for (;;) {
    const [a, b] = await Promise.all(pages.map((page) => canvasState(page)));
    if (Date.now() > end) {
      const sa = a?.svg ?? '';
      const sb = b?.svg ?? '';
      let where = '';
      if (sa !== sb) {
        const at = firstDiff(sa, sb);
        where = `; difieren en ${at}: ${JSON.stringify(sa.slice(Math.max(0, at - 50), at + 90))} vs ${JSON.stringify(sb.slice(Math.max(0, at - 50), at + 90))}`;
      }
      throw new Error(`Los dos tableros no quedaron iguales a tiempo (${sa.length} vs ${sb.length} bytes)${where}`);
    }
    if (a?.ready && b?.ready && a.svg !== '' && a.svg === b.svg) {
      if (a.svg === lastA && b.svg === lastB) {
        if (Date.now() - stableSince >= stableMs) return a.svg;
      } else {
        lastA = a.svg;
        lastB = b.svg;
        stableSince = Date.now();
      }
    } else {
      lastA = a?.svg ?? '';
      lastB = b?.svg ?? '';
      stableSince = Date.now();
    }
    await delay(60);
  }
}

async function settle(
  pages: readonly Page[],
  condition: (state: CanvasState) => boolean,
  label: string,
  stableMs = 350,
): Promise<CanvasState> {
  let states: CanvasState[];
  try {
    states = await waitUntil(async () => {
      const current = await Promise.all(pages.map((page) => canvasState(page)));
      if (!current.every((s) => s.ready && condition(s))) return undefined;
      return current;
    }, 20_000, label);
  } catch (err) {
    const current = await Promise.all(pages.map((page) => canvasState(page)));
    let extra = '';
    const [a, b] = current;
    if (a && b && a.svg !== b.svg) {
      const at = firstDiff(a.svg, b.svg);
      extra = ` diff=${at} a=${JSON.stringify(a.svg.slice(Math.max(0, at - 50), at + 90))} b=${JSON.stringify(b.svg.slice(Math.max(0, at - 50), at + 90))}`;
    }
    const detail = current.map((s) => `nodos=${s.nodeIds.join(',')} bordes=${s.edgeCount} svg=${s.svg.length}`).join(' | ');
    throw new Error(`${err instanceof Error ? err.message : String(err)} (${detail})${extra}`);
  }
  await waitQuiet(pages, stableMs);
  return states[0] as CanvasState;
}

function frameOf(page: Page): FrameLocator {
  return page.frameLocator('iframe:not([aria-hidden])');
}

async function addNode(page: Page, title: string): Promise<void> {
  const tile = page.locator(`[data-palette-grid] button[title="${title}"]`).first();
  await tile.waitFor({ state: 'visible', timeout: 10_000 });
  await tile.click();
}

async function addNodeBySearch(page: Page, query: string): Promise<void> {
  const input = page.locator('[data-palette-search]');
  await input.fill(query);
  await input.press('Enter');
  await input.fill('');
}

async function clearSelection(pages: readonly Page[]): Promise<void> {
  await Promise.all(
    pages.map(async (page) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if ((await page.locator('button[aria-label="Bring to front"]').count()) === 0) return;
        const point = await page.evaluate(() => {
          const active = Array.from(document.querySelectorAll('iframe')).find((frame) => frame.getAttribute('aria-hidden') !== 'true');
          const doc = active?.contentDocument;
          const rect = active?.getBoundingClientRect();
          if (!doc || !rect) return undefined;
          for (let y = 12; y < rect.height - 12; y += 24) {
            for (let x = 12; x < rect.width - 12; x += 24) {
              const top = document.elementFromPoint(rect.x + x, rect.y + y);
              if (top !== active) continue;
              const hit = doc.elementFromPoint(x, y);
              if (!hit) continue;
              if (hit.closest('g.oak-node, g.oak-edge, g.oak-elabel, g.oak-zone, g.oak-lane, .oak-ov, .oak-shape')) continue;
              return { x: rect.x + x, y: rect.y + y };
            }
          }
          return undefined;
        });
        if (point) await page.mouse.click(point.x, point.y);
        else await page.keyboard.press('Escape');
        await delay(80);
      }
    }),
  );
}

async function moveNode(page: Page, id: string, dx: number, dy: number): Promise<void> {
  const node = frameOf(page).locator(`g.oak-node[data-id="${id}"]`);
  await node.waitFor({ state: 'visible', timeout: 10_000 });
  const box = await node.boundingBox();
  if (!box) throw new Error(`Nodo ${id} sin caja en ${page.url()}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 10 });
  await page.mouse.up();
}

async function connectNodes(page: Page, from: string, to: string): Promise<void> {
  const source = frameOf(page).locator(`g.oak-node[data-id="${from}"]`);
  await source.click();
  const handle = frameOf(page).locator(`g.qadd[data-id="${from}"][data-side="right"]`);
  await handle.waitFor({ state: 'attached', timeout: 5000 });
  const handleBox = await handle.boundingBox();
  const targetBox = await frameOf(page).locator(`g.oak-node[data-id="${to}"]`).boundingBox();
  if (!handleBox || !targetBox) throw new Error(`No se pudieron medir ${from} → ${to}`);
  const sx = handleBox.x + handleBox.width / 2;
  const sy = handleBox.y + handleBox.height / 2;
  const tx = targetBox.x + targetBox.width / 2;
  const ty = targetBox.y + targetBox.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(tx, ty, { steps: 12 });
  await page.mouse.up();
}

async function renameNode(page: Page, id: string, label: string): Promise<void> {
  const node = frameOf(page).locator(`g.oak-node[data-id="${id}"]`);
  await node.dblclick();
  const editor = page.locator('[data-inplace] textarea');
  await editor.waitFor({ state: 'visible', timeout: 5000 });
  await editor.fill(label);
  await editor.press('Enter');
  await editor.waitFor({ state: 'detached', timeout: 5000 });
}

async function undo(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: 'Undo (Ctrl+Z)' });
  await button.click();
}

function isDrawingRoute(pathname: string): boolean {
  return (
    pathname === '/api/preview' ||
    pathname === '/api/convert' ||
    pathname === '/api/export' ||
    /^\/api\/cloud\/docs\/[^/]+\/export$/.test(pathname)
  );
}

interface PeerPage {
  name: string;
  browser: Browser;
  page: Page;
  calls: string[];
}

async function openPeer(
  name: string,
  type: BrowserType,
  cookies: readonly CookiePair[],
  docId: string,
): Promise<PeerPage> {
  const browser = await type.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'en-US' });
    await context.addCookies(cookies.map((cookie) => ({ ...cookie, url: BASE })));
    await context.route(/^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//, (route) => route.abort());
    const page = await context.newPage();
    const calls: string[] = [];
    page.on('request', (request) => {
      const pathname = new URL(request.url()).pathname;
      if (isDrawingRoute(pathname)) calls.push(`${request.method()} ${pathname}`);
    });
    await page.goto(`${BASE}/index.html?lang=en#/d/${docId}`, { waitUntil: 'domcontentloaded' });
    await waitUntil(async () => {
      const state = await canvasState(page);
      return state.ready && state.nodeIds.length === 3 && state.edgeCount === 2;
    }, 20_000, `${name}: documento abierto`);
    return { name, browser, page, calls };
  } catch (err) {
    await browser.close().catch(() => undefined);
    throw err;
  }
}

function firstDiff(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  for (let i = 0; i < limit; i++) if (a.charCodeAt(i) !== b.charCodeAt(i)) return i;
  return limit;
}

async function main(): Promise<number> {
  if (!existsSync(join(WEB_DIST, 'index.html'))) {
    throw new Error(`No está el panel construido en ${WEB_DIST}. Construye con: npm --prefix web run build -- --outDir ../node_modules/.oak-swarm/web-dist`);
  }
  let app: Awaited<ReturnType<typeof createCloudApp>> | undefined;
  const browsers: Browser[] = [];
  const peers: PeerPage[] = [];
  try {
    app = await createCloudApp({
      mode: 'local',
      port: PORT,
      host: '127.0.0.1',
      dataDir: null,
      logger: false,
      roomGraceMs: 0,
      webDir: WEB_DIST,
    });
    const client = new CloudClient(BASE);
    await client.login('Peers');
    const { id } = await client.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Pedido', format: 'json', content: FLOW });
    const cookies = client.cookiePairs();
    const specs: readonly { name: string; type: BrowserType }[] = [
      { name: 'chromium', type: chromium },
      { name: 'webkit', type: webkit },
    ];
    const settled = await Promise.allSettled(specs.map((spec) => openPeer(spec.name, spec.type, cookies, id)));
    const launchErrors: string[] = [];
    for (const entry of settled) {
      if (entry.status === 'fulfilled') {
        peers.push(entry.value);
        browsers.push(entry.value.browser);
      } else {
        launchErrors.push(entry.reason instanceof Error ? entry.reason.message : String(entry.reason));
      }
    }
    if (launchErrors.length > 0 || peers.length !== 2) {
      for (const message of launchErrors) console.error(`ERROR ${message}`);
      console.error('No se abrieron los dos navegadores.');
      return 1;
    }
    const [chrome, web] = peers;
    if (!chrome || !web) throw new Error('Faltan peers');
    const pages = [chrome.page, web.page];
    const initial = await settle(pages, (state) => state.nodeIds.length === 3 && state.edgeCount === 2, 'estado inicial');
    const initialIds = new Set(initial.nodeIds);

    await Promise.all([addNode(chrome.page, 'Note'), addNode(web.page, 'Empty box')]);
    const added = await settle(pages, (state) => state.nodeIds.length === 5, 'agregar nodos');
    const newIds = added.nodeIds.filter((nodeId) => !initialIds.has(nodeId)).sort();
    if (newIds.length !== 2) throw new Error(`Se esperaban 2 nodos nuevos y hay ${newIds.length}`);
    await clearSelection(pages);

    await moveNode(chrome.page, 'b', 0, 180);
    const movedB = await settle(
      pages,
      (state) => state.nodes.b?.x !== added.nodes.b?.x || state.nodes.b?.y !== added.nodes.b?.y,
      'mover nodo en chromium',
    );
    await moveNode(web.page, 'c', 0, 180);
    const moved = await settle(
      pages,
      (state) => state.nodes.c?.x !== added.nodes.c?.x || state.nodes.c?.y !== added.nodes.c?.y,
      'mover nodo en webkit',
    );
    if (moved.nodes.b?.x !== movedB.nodes.b?.x || moved.nodes.b?.y !== movedB.nodes.b?.y) {
      throw new Error('Se perdió el movimiento de b');
    }
    await clearSelection(pages);

    const edgesBefore = moved.edgeCount;
    await Promise.all([connectNodes(chrome.page, 'a', 'c'), connectNodes(web.page, 'c', 'a')]);
    const connected = await settle(pages, (state) => state.edgeCount === edgesBefore + 2, 'conectar nodos');
    const wantedEdges = ['a->c', 'c->a'];
    for (const edge of wantedEdges) {
      if (!connected.edges.includes(edge)) throw new Error(`No quedó la conexión ${edge}: ${connected.edges.join(', ')}`);
    }
    await clearSelection(pages);

    await Promise.all([renameNode(chrome.page, 'a', 'Order received'), renameNode(web.page, 'b', 'Order priced')]);
    const renamed = await settle(
      pages,
      (state) => (state.labels.a ?? '').includes('Order received') && (state.labels.b ?? '').includes('Order priced'),
      'renombrar nodos',
    );

    await delay(UNDO_CAPTURE_WAIT_MS);
    await Promise.all([addNodeBySearch(chrome.page, 'process'), addNodeBySearch(web.page, 'decision')]);
    const temp = await settle(pages, (state) => state.nodeIds.length === 7, 'agregar nodos temporales');
    if (temp.nodeIds.length !== 7) throw new Error(`Se esperaban 7 nodos y hay ${temp.nodeIds.length}`);
    await Promise.all([undo(chrome.page), undo(web.page)]);
    await settle(pages, (state) => state.nodeIds.length === 5, 'deshacer nodos temporales');
    const finalSvg = await waitQuiet(pages, 500);
    const finalState = await canvasState(chrome.page);
    if (
      finalState.nodeIds.length !== 5 ||
      finalState.edgeCount !== edgesBefore + 2 ||
      !finalState.edges.includes(wantedEdges[0] ?? '') ||
      !finalState.edges.includes(wantedEdges[1] ?? '')
    ) {
      throw new Error(
        `El documento final no conserva las ediciones esperadas: nodos=${finalState.nodeIds.join(',')} bordes=${finalState.edgeCount}/${finalState.edges.join(',')} esperados=${edgesBefore + 2}/${wantedEdges.join(',')} etiquetas=${JSON.stringify(finalState.labels)}`,
      );
    }
    if (!(renamed.labels.a ?? '').includes('Order received')) throw new Error('Se perdió el renombre de a');
    if (!(finalState.labels.b ?? '').includes('Order priced')) throw new Error('Se perdió el renombre de b');
    if (finalState.svg !== finalSvg) throw new Error('El SVG cambió al leerlo de nuevo');
    if (chrome.svg !== web.svg) throw new Error('Incoherencia interna');

    const calls = [...chrome.calls, ...web.calls];
    console.log(`Peers: chromium + webkit, documento ${id}`);
    console.log(`Ediciones: 2 nodos nuevos, 2 movimientos, 2 conexiones, 2 renombres, 2 deshacer (temporales)`);
    console.log(`SVG final: ${finalSvg.length} bytes (idéntico en chromium y webkit)`);
    console.log(`Nodos: ${finalState.nodeIds.length}, conexiones: ${finalState.edgeCount}`);
    if (calls.length > 0) {
      console.error(`Rutas de dibujo llamadas: ${calls.join(', ')}`);
      return 1;
    }
    console.log('Rutas de dibujo llamadas: ninguna');
    return 0;
  } catch (err) {
    if (peers.length === 2) {
      const [chrome, web] = peers;
      if (chrome && web) {
        const states = await Promise.allSettled([canvasState(chrome.page), canvasState(web.page)]);
        const values = states.flatMap((entry) => (entry.status === 'fulfilled' ? [entry.value] : []));
        if (values.length === 2 && values[0] && values[1] && values[0].svg !== values[1].svg) {
          const at = firstDiff(values[0].svg, values[1].svg);
          console.error(`Los SVG difieren en el byte ${at} (${values[0].svg.length} vs ${values[1].svg.length} bytes).`);
          console.error(`chromium: ${JSON.stringify(values[0].svg.slice(Math.max(0, at - 80), at + 120))}`);
          console.error(`webkit:   ${JSON.stringify(values[1].svg.slice(Math.max(0, at - 80), at + 120))}`);
        }
      }
    }
    console.error(err instanceof Error ? err.stack ?? err.message : String(err));
    return 1;
  } finally {
    await Promise.allSettled(browsers.map((browser) => browser.close()));
    if (app) await app.close().catch((err: unknown) => console.error(`Error al cerrar el servidor: ${String(err)}`));
  }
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
