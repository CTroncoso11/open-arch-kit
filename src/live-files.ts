import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { HttpError } from 'oak-format/engine/failure.js';
import { isErrno, isRecord, SKIP } from './live-http.js';
import { classifyPages, isPagesInput } from './live-pages.js';
import { canRead } from 'oak-format/engine/read-diagram.js';
import { formatOf, loadSource, type SourceFormat } from './source.js';
import { uiLang, type Lang } from 'oak-format/engine/i18n/lang.js';
import { DIAGRAM_TYPES, type DiagramType } from 'oak-format/engine/types.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export type FileKind = DiagramType | 'pages';

export interface LiveFile {
  path: string;
  kind: FileKind;
  format: SourceFormat;
  title: string;
  valid: boolean;
  /** Number of pages of a pages document. */
  pages?: number;
}

export { SKIP };
const DIAGRAM_KINDS = new Set<string>(DIAGRAM_TYPES);
/** How many folders deep the files list looks. */
const MAX_DEPTH = 3;
const hiddenFolder = (name: string): boolean => SKIP.has(name) || name.startsWith('.');

function classify(data: unknown): Omit<LiveFile, 'path' | 'format'> | undefined {
  if (!isRecord(data)) return undefined;
  if (isPagesInput(data)) return classifyPages(data);
  const title = typeof data.title === 'string' ? data.title : '';
  if (typeof data.type === 'string' && DIAGRAM_KINDS.has(data.type)) {
    return { kind: data.type as FileKind, title, valid: canRead(data) };
  }
  return undefined;
}

async function walk(dir: string, depth: number): Promise<string[]> {
  if (depth > MAX_DEPTH) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (e) => {
      if (e.isDirectory()) return hiddenFolder(e.name) ? [] : walk(join(dir, e.name), depth + 1);
      return e.isFile() && formatOf(e.name) ? [join(dir, e.name)] : [];
    }),
  );
  return nested.flat();
}

function guessKind(text: string): FileKind {
  const first = /^\s*([a-z]+)/m.exec(text.replace(/^\s*(#|%%).*$/gm, ''))?.[1] ?? '';
  return DIAGRAM_KINDS.has(first) ? (first as DiagramType) : 'flow';
}

/** How the files list shows a source, or undefined when it is not a diagram (package.json, tsconfig.json…). */
function entryOf(path: string, format: SourceFormat, text: string): LiveFile | undefined {
  const loaded = loadSource(text, format);
  const c = loaded.errors.length === 0 ? classify(loaded.data) : undefined;
  if (c) return { path, format, ...c };
  if (format !== 'json' || loaded.errors.length > 0) return { path, format, kind: guessKind(text), title: serverTexts().live.withErrors, valid: false };
  return undefined;
}

/** The files list entry of `rel` (a path relative to the root, with `/`) holding `text`; undefined when the list leaves it out (missing, not a diagram, too deep or in a skipped folder). */
export function listedEntry(rel: string, text: string | undefined): LiveFile | undefined {
  const folders = rel.split('/').slice(0, -1);
  const format = formatOf(rel);
  if (text === undefined || !format || folders.length > MAX_DEPTH || folders.some(hiddenFolder)) return undefined;
  return entryOf(rel, format, text);
}

/** The diagrams and pages documents under `root` (three levels deep), sorted by path. */
export async function listFiles(root: string): Promise<LiveFile[]> {
  const files = await walk(root, 0);
  const out: LiveFile[] = [];
  for (let at = 0; at < files.length; at += READS_AT_ONCE) {
    const found = await Promise.all(files.slice(at, at + READS_AT_ONCE).map((file) => readEntry(root, file)));
    out.push(...found.filter((entry) => entry !== undefined));
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

const READS_AT_ONCE = 16;
/** What the list said of each file, while it does not change: to read a big folder again takes seconds. */
const known = new Map<string, { stamp: string; lang: Lang; entry: LiveFile | undefined }>();
const MAX_KNOWN = 2000;

async function readEntry(root: string, file: string): Promise<LiveFile | undefined> {
  const format = formatOf(file);
  if (!format) return undefined;
  const path = relative(root, file).split(sep).join('/');
  const key = `${root}\0${path}`;
  try {
    const { mtimeMs, ctimeMs, size, ino } = await stat(file);
    const stamp = `${mtimeMs} ${ctimeMs} ${size} ${ino}`;
    const lang = uiLang();
    const last = known.get(key);
    if (last?.stamp === stamp && last.lang === lang) return last.entry && { ...last.entry };
    const entry = entryOf(path, format, await readFile(file, 'utf8'));
    known.delete(key);
    const [oldest] = known.keys();
    if (known.size >= MAX_KNOWN && oldest !== undefined) known.delete(oldest);
    // One that has just changed can change again within the same tick of the clock.
    if (Date.now() - mtimeMs > 1000) known.set(key, { stamp, lang, entry: entry && { ...entry } });
    return entry;
  } catch (err) {
    // It went away since the folder was read.
    if (isErrno(err, 'ENOENT')) return undefined;
    throw err;
  }
}

/** Refuses to overwrite a file the files list would not show: a JSON file that is not a diagram (package.json…). */
export function assertDiagramText(abs: string, text: string): void {
  const format = formatOf(abs);
  if (!format || !entryOf(abs, format, text)) throw new HttpError(403, serverTexts().live.notADiagramToWrite);
}

/** The text of `abs`, or undefined when it does not exist yet. */
export async function readIfExists(abs: string): Promise<string | undefined> {
  try {
    return await readFile(abs, 'utf8');
  } catch (err) {
    if (isErrno(err, 'ENOENT')) return undefined;
    throw err;
  }
}

export async function readExisting(abs: string): Promise<string> {
  const text = await readIfExists(abs);
  if (text === undefined) throw new HttpError(404, serverTexts().live.noFile);
  return text;
}

/** Runs the work on one file one request at a time, so a read → change → write never interleaves with another one. */
export class FileLocks {
  private readonly tails = new Map<string, Promise<void>>();

  run<T>(abs: string, work: () => Promise<T>): Promise<T> {
    const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
    const result = (this.tails.get(key) ?? Promise.resolve()).then(work);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }
}
