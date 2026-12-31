import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { HttpError } from 'oak-format/engine/failure.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { WEB_DIR } from './root.js';
import { WASM_TYPE, WASM_VARY, packedWasm } from './packed-wasm.js';

const STATIC_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.txt': 'text/plain',
};

/** Which build of the panel is served: its page names each file by its content. An open tab that loaded another one asks to load again. */
export async function panelBuild(webDir = WEB_DIR): Promise<string | null> {
  const page = await readFile(resolve(webDir, 'index.html')).catch(() => undefined);
  return page ? createHash('sha256').update(page).digest('hex').slice(0, 16) : null;
}

/** The built panel. */
export async function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string, webDir = WEB_DIR): Promise<void> {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const abs = resolve(webDir, rel);
  if (abs !== webDir && !abs.startsWith(webDir + sep)) throw new HttpError(404, serverTexts().live.notFound);
  const immutable = rel.startsWith('assets/') || rel.startsWith('data/');
  const packed = immutable ? await packedWasm(abs, req.headers['accept-encoding']) : undefined;
  let body: Buffer;
  try {
    body = packed?.body ?? (await readFile(abs));
  } catch {
    if (rel === 'index.html') throw new HttpError(503, serverTexts().live.noBuild);
    throw new HttpError(404, serverTexts().live.notFound);
  }
  const ext = extname(abs);
  res.writeHead(200, {
    'content-type': ext === '.wasm' ? WASM_TYPE : `${STATIC_TYPES[ext] ?? 'application/octet-stream'}; charset=utf-8`,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-store',
    ...(ext === '.wasm' ? WASM_VARY : {}),
    ...(packed ? { 'content-encoding': packed.encoding } : {}),
  });
  res.end(body);
}
