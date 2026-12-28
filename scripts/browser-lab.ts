import { existsSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build, type Plugin } from 'esbuild';
import type { Browser, Page } from 'playwright';
import { EXAMPLE_DIRS, EXAMPLES } from '../src/test-utils/examples.js';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const WEB_DIST = join(ROOT, 'node_modules', '.oak-swarm', 'web-dist');

/** The port of `--port`, or the usual one of the check. */
export function portOf(usual: number): number {
  const { port } = parseArgs({ strict: false, options: { port: { type: 'string' } } }).values;
  return typeof port === 'string' ? Number(port) : usual;
}

export interface ExampleCase {
  name: string;
  file: string;
  text: string;
}

/** Every example file, sorted by name, with its text. */
export function exampleCases(): ExampleCase[] {
  return EXAMPLES
    .filter(([name]) => extname(name) !== '')
    .map(([name, path]) => ({ name, file: name, text: readFileSync(path, 'utf8') }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The path of an example by its name, or the one it would have here; it also resolves the `{ file }` references between examples. */
export function exampleFile(name: string): string {
  const paths = EXAMPLE_DIRS.flatMap((dir) => inside(dir, name) ?? []);
  const path = paths.find((candidate) => existsSync(candidate)) ?? paths[0];
  if (path === undefined) throw new Error(`"${name}" is outside the examples.`);
  return path;
}

export const MIME: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export function textResponse(res: ServerResponse, status: number, text: string, type = 'text/plain; charset=utf-8'): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(text);
}

export function inside(base: string, file: string): string | undefined {
  const abs = resolve(base, file);
  if (abs === base || abs.startsWith(base + sep)) return abs;
  return undefined;
}

export async function serveStatic(res: ServerResponse, url: URL, method: string): Promise<void> {
  const pathname = decodeURIComponent(url.pathname);
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const abs = inside(WEB_DIST, rel);
  if (!abs) return textResponse(res, 404, 'not found');
  try {
    const body = await readFile(abs);
    res.writeHead(200, {
      'content-type': MIME[extname(abs).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(method === 'HEAD' ? undefined : body);
  } catch {
    textResponse(res, 404, 'not found');
  }
}

export async function pageBundle(entry: string, plugins: readonly Plugin[] = []): Promise<string> {
  if (!existsSync(entry)) throw new Error(`No está la página de pruebas en ${entry}.`);
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    logLevel: 'silent',
    plugins: [...plugins],
  });
  const output = result.outputFiles?.[0];
  if (!output) throw new Error(`No se pudo construir la página de pruebas ${entry}.`);
  return output.text;
}

export interface LabRoute {
  path: string;
  script: string;
  html: string;
  bundle: string;
}

/** Serves the page itself, before static files; true when it wrote the response. */
export type ExtraRoute = (url: URL, method: string, res: ServerResponse) => Promise<boolean> | boolean;

export interface LabServerOptions {
  port: number;
  routes: readonly LabRoute[];
  extra?: ExtraRoute;
}

export function startServer(options: LabServerOptions): Promise<Server> {
  const base = `http://127.0.0.1:${options.port}`;
  const server = createServer((req, res) => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', base);
    const handle = async (): Promise<void> => {
      if (method !== 'GET' && method !== 'HEAD') return textResponse(res, 405, 'method not allowed');
      for (const route of options.routes) {
        if (url.pathname === route.path || url.pathname === `${route.path}/`) {
          return textResponse(res, 200, route.html, 'text/html; charset=utf-8');
        }
        if (url.pathname === route.script) {
          return textResponse(res, 200, method === 'HEAD' ? '' : route.bundle, 'text/javascript; charset=utf-8');
        }
      }
      if (options.extra && (await options.extra(url, method, res))) return;
      return serveStatic(res, url, method);
    };
    handle().catch((err: unknown) => {
      if (res.headersSent) res.destroy();
      else textResponse(res, 500, err instanceof Error ? err.message : String(err));
    });
  });
  return new Promise<Server>((resolveServer, reject) => {
    server.once('error', reject);
    server.listen(options.port, '127.0.0.1', () => resolveServer(server));
  });
}

export async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
}

export async function bindPage(browser: Browser, url: string, ready: () => boolean): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  await context.route(/^https:\/\/fonts\.(?:googleapis|gstatic)\.com\//, (route) => route.abort());
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(ready);
  if (errors.length > 0) {
    await context.close().catch(() => undefined);
    throw new Error(`Errores en la página de pruebas: ${errors.join('; ')}`);
  }
  return page;
}
