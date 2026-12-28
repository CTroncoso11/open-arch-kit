import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import { stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { cloudTexts } from '../../src/i18n/cloud.js';
import { WASM_TYPE, WASM_VARY, packedWasm } from '../../src/packed-wasm.js';
import { VIEW_FILE } from './embed/view-page.js';
const IMMUTABLE = 'public, max-age=31536000, immutable';
const NO_STORE = 'no-store';

const immutablePath = (path: string): boolean => path.startsWith('/assets/') || path.startsWith('/data/');
/** What programs ask for: a page in its place would be read as an answer. */
const NOT_PAGES = ['/api/', '/sync/', '/.well-known/', '/oauth/', '/mcp'];
/** A sandboxed frame has an opaque origin, so its scripts and fonts need CORS. */
const crossOriginPath = (path: string): boolean => path.startsWith('/assets/') || path.startsWith('/fonts/');
/** A missing file here is a 404: index.html in its place would be read as a script or a letter file. */
const filesOnly = (path: string): boolean => immutablePath(path) || path.startsWith('/fonts/');

/** The file of the panel under `path`, or undefined when there is none. */
async function panelFile(root: string, path: string): Promise<string | undefined> {
  if (path.includes('\0')) return undefined;
  const file = resolve(root, path);
  if (!file.startsWith(root + sep)) return undefined;
  const found = await stat(file).catch(() => undefined);
  return found?.isFile() ? path : undefined;
}

/** The built panel, with index.html for any other GET outside /api and /sync (single-page app). */
export async function panelStatic(app: FastifyInstance, webDir: string): Promise<void> {
  const root = resolve(webDir);
  await app.register(fastifyStatic, { root, serve: false, cacheControl: false, dotfiles: 'ignore' });
  app.get<{ Params: { '*': string } }>('/*', async (req, reply) => {
    const wanted = req.params['*'];
    const path = `/${wanted}`;
    if (NOT_PAGES.some((start) => path.startsWith(start))) return reply.callNotFound();
    /** The view page is served only at /e/<token>, with its meta tags and its own policy. */
    if (resolve(root, wanted) === resolve(root, VIEW_FILE)) return reply.header('cache-control', NO_STORE).status(404).send();
    const file = await panelFile(root, wanted);
    if (file) {
      reply.header('cache-control', immutablePath(path) ? IMMUTABLE : NO_STORE);
      if (crossOriginPath(path)) reply.header('access-control-allow-origin', '*');
      if (file.endsWith('.wasm')) reply.headers(WASM_VARY);
      const packed = immutablePath(path) ? await packedWasm(resolve(root, file), req.headers['accept-encoding']) : undefined;
      return packed ? reply.type(WASM_TYPE).header('content-encoding', packed.encoding).send(packed.body) : reply.sendFile(file);
    }
    reply.header('cache-control', NO_STORE);
    if (filesOnly(path)) return reply.status(404).send();
    if (await panelFile(root, 'index.html')) return reply.sendFile('index.html');
    return reply.status(503).type('text/plain; charset=utf-8').send(cloudTexts().http.noPanelBuild);
  });
}