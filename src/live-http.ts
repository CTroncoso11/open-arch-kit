import type { IncomingMessage, ServerResponse } from 'node:http';
import { relative, resolve, sep } from 'node:path';
import { failureOf, HttpError } from 'oak-format/engine/failure.js';
import { formatOf } from './source.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export type Route = (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>;
export type Routes = Record<string, Route>;

const MAX_BODY = 5 * 1024 * 1024;
/**
 * Most JSON values (objects, arrays, strings, numbers…) a request body may hold. Validation makes one issue object per
 * bad array item without a cap, so a 5 MB array of small values would take close to 1 GB; a diagram is far below this.
 */
export const MAX_BODY_VALUES = 100_000;

/** Whether `value` holds more than `max` JSON values, counted without recursion and stopping early. */
export function tooManyValues(value: unknown, max = MAX_BODY_VALUES): boolean {
  const stack: unknown[] = [value];
  let count = 0;
  while (stack.length > 0) {
    const next = stack.pop();
    if (++count > max) return true;
    const items: unknown[] = Array.isArray(next) ? next : typeof next === 'object' && next !== null ? Object.values(next) : [];
    for (const item of items) {
      if (count + stack.length > max) return true;
      stack.push(item);
    }
  }
  return false;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function isErrno(err: unknown, code: string): boolean {
  return err instanceof Error && 'code' in err && err.code === code;
}

export function inside(root: string, rel: string): string {
  const abs = resolve(root, rel);
  if (abs !== root && !abs.startsWith(root + sep)) throw new HttpError(403, serverTexts().live.outsideFolder);
  return abs;
}

/** Folders the files list, the watcher and the file routes leave out (dot folders too: .git, .claude, .vscode…). */
export const SKIP: ReadonlySet<string> = new Set(['node_modules', 'dist', 'out', '.git']);

const hiddenPart = (part: string): boolean => part.startsWith('.') || SKIP.has(part);

/** A diagram source inside `root` that the panel may read or write: a known format, outside dot and skipped folders. */
export function servedFile(root: string, rel: string): string {
  const abs = inside(root, rel);
  if (relative(root, abs).split(sep).some(hiddenPart)) throw new HttpError(403, serverTexts().live.notAPanelDiagram);
  if (!formatOf(abs)) throw new HttpError(403, serverTexts().live.onlyDiagrams);
  return abs;
}

export function send(res: ServerResponse, status: number, type: string, body: string, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', ...headers });
  res.end(body);
}

export const json = (res: ServerResponse, status: number, body: unknown): void => send(res, status, 'application/json', JSON.stringify(body));

export function sendFailure(res: ServerResponse, err: unknown): void {
  const { status, ...body } = failureOf(err);
  json(res, status, body);
}

/** Reads a JSON body; an oversized one is drained (not kept) before the 413, so the connection stays usable. */
export function readBody(req: IncomingMessage, maxBytes = MAX_BODY): Promise<unknown> {
  // Read now: the events of the request run outside its language.
  const t = serverTexts().live;
  return new Promise((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= maxBytes) chunks.push(chunk);
    });
    req.on('error', fail);
    req.on('end', () => {
      if (size > maxBytes) return fail(new HttpError(413, t.bodyTooBig));
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return fail(new HttpError(400, t.invalidBody));
      }
      if (tooManyValues(body)) return fail(new HttpError(413, t.tooManyValues));
      ok(body);
    });
  });
}

/** A single-valued request header; repeated headers count as absent. */
export function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name.toLowerCase()];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}
