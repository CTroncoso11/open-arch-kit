import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { startLive } from '../../../src/live.js';
import { serveStatic } from '../../../src/live-static.js';
import { closeServer, ROOT } from '../../browser-lab.js';

/* The real editor, built from the code of now, with its real server on a folder of the review. */

/** It stays between two reviews: the build takes longer than many cases. */
const BUILT = join(ROOT, 'out', 'review', 'web');
const STAMP = join(BUILT, 'stamp.txt');
const SOURCES = ['src', 'assets', 'node_modules/oak-format/lib', 'web/src', 'web/build', 'web/public', 'web/index.html', 'web/vite.config.ts', 'package-lock.json', 'web/package-lock.json'];

function* filesOf(path: string): Generator<string> {
  if (!existsSync(path)) return;
  if (!statSync(path).isDirectory()) {
    yield path;
    return;
  }
  for (const name of readdirSync(path).sort()) yield* filesOf(join(path, name));
}

function sourceStamp(): string {
  const hash = createHash('sha256');
  for (const source of SOURCES) {
    for (const file of filesOf(join(ROOT, source))) if (!/\.test\.tsx?$/.test(file)) hash.update(file).update(readFileSync(file));
  }
  return hash.digest('hex');
}

/** Folder of the built editor. */
export async function builtEditor(): Promise<string> {
  const stamp = sourceStamp();
  if (existsSync(STAMP) && readFileSync(STAMP, 'utf8') === stamp) return BUILT;
  rmSync(BUILT, { recursive: true, force: true });
  let said = '';
  const vite = spawn(process.execPath, [join(ROOT, 'web', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', join(ROOT, 'web'), '--outDir', BUILT, '--logLevel', 'error'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  for (const stream of [vite.stdout, vite.stderr]) stream.on('data', (chunk: Buffer) => (said += chunk.toString()));
  const code = await new Promise<number | null>((resolve, reject) => vite.once('error', reject).once('close', resolve));
  if (code !== 0) throw new Error(`The editor does not build:\n${said.slice(-2000)}`);
  writeFileSync(STAMP, stamp);
  return BUILT;
}

function passTo(target: URL, req: IncomingMessage, res: ServerResponse): void {
  const passed = request(target, { method: req.method, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  passed.once('error', () => res.destroy());
  res.once('close', () => passed.destroy());
  req.pipe(passed);
}

export interface OpenEditor {
  url: string;
  /** Folder of the files that the editor shows. */
  dir: string;
  close(): Promise<void>;
}

/** The editor `web` on a free port and on an empty folder. `startLive` only knows the panel of `dist`, so this server gives the built one and passes the rest. */
export async function openEditor(web: string, dir: string): Promise<OpenEditor> {
  mkdirSync(dir, { recursive: true });
  const live = await startLive({ dir, port: 0, discovery: false });
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', live.url);
    if (url.pathname.startsWith('/api/')) return passTo(url, req, res);
    serveStatic(req, res, url.pathname, web).catch(() => {
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    dir,
    close: async () => {
      await closeServer(server);
      await live.close();
    },
  };
}
