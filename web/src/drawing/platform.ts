import chartCss from 'oak-format/assets/types/chart.css?raw';
import classCss from 'oak-format/assets/types/class.css?raw';
import erCss from 'oak-format/assets/types/er.css?raw';
import ganttCss from 'oak-format/assets/types/gantt.css?raw';
import gitgraphCss from 'oak-format/assets/types/gitgraph.css?raw';
import libraryCss from 'oak-format/assets/types/library.css?raw';
import mindmapCss from 'oak-format/assets/types/mindmap.css?raw';
import paintCss from 'oak-format/assets/types/paint.css?raw';
import sequenceCss from 'oak-format/assets/types/sequence.css?raw';
import shapesCss from 'oak-format/assets/types/shapes.css?raw';
import stateCss from 'oak-format/assets/types/state.css?raw';
import tableCss from 'oak-format/assets/types/table.css?raw';
import wireframeCss from 'oak-format/assets/types/wireframe.css?raw';
import themeCss from 'oak-format/assets/theme.css?raw';
import defsSvg from 'oak-format/assets/defs.svg?raw';
import { HttpError } from 'oak-format/engine/failure.js';
import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import type { DrawLang } from 'oak-format/engine/model/kinds.js';
import type { IconShard } from 'oak-format/engine/model/icons/shards.js';
import type { Platform, ThemeFiles } from 'oak-format/engine/platform/types.js';
import { setAmbientLang } from 'oak-format/engine/words.js';
import { fetchOk } from './fetch-ok';
import { iconStore, type IconStore } from 'oak-format/engine/icon-reader.js';

interface BrowserFiles {
  read(path: string): string;
  resolve(base: string, file: string): string;
  /** Clears the files of the previous job so references are read again. */
  begin(): void;
  has(path: string): boolean;
  request(path: string): void;
  /** Remembers the path written in the source for a loaded file, so errors show it. */
  alias(written: string, resolved: string): void;
  pending(): string[];
  loadPending(): Promise<void>;
}

interface BrowserPlatform extends Platform {
  icons: IconStore;
  files: BrowserFiles;
}

const TYPE_CSS = [
  chartCss,
  classCss,
  erCss,
  ganttCss,
  gitgraphCss,
  libraryCss,
  mindmapCss,
  paintCss,
  sequenceCss,
  shapesCss,
  stateCss,
  tableCss,
  wireframeCss,
];

const themeFiles: ThemeFiles = { css: [themeCss, ...TYPE_CSS].join('\n'), defs: defsSvg };

let dataBase = '';

async function fetchShard(shard: number): Promise<IconShard> {
  const res = await fetchOk(`${dataBase}/icons/${shard}.json`);
  const body: unknown = await res.json();
  return body as IconShard;
}

let loadShard: (shard: number) => Promise<IconShard> = fetchShard;
let liveIcons: IconStore = iconStore((shard) => loadShard(shard));

/** Points the static files at the build's data path. */
export function setDataBase(base: string): void {
  dataBase = base.replace(/\/+$/, '');
}

/** Replaces the shard loader and starts with an empty icon cache (tests). */
export function setIconLoader(load: (shard: number) => Promise<IconShard>): void {
  loadShard = load;
  liveIcons = iconStore((shard) => loadShard(shard));
}

let drawingLang: DrawLang | undefined;
let busy = false;
setAmbientLang(() => drawingLang);

interface Thenable {
  then(onFulfilled: () => void, onRejected: () => void): unknown;
}

function isThenable<T>(value: T): value is T & Thenable {
  if (typeof value !== 'object' || value === null || !('then' in value)) return false;
  return typeof value.then === 'function';
}

function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      const last = parts[parts.length - 1];
      if (last !== undefined && last !== '..') parts.pop();
      else parts.push('..');
    } else {
      parts.push(part);
    }
  }
  return parts.join('/');
}

function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(path);
}

function rootOf(path: string): string {
  if (/^[A-Za-z]:[\\/]/.test(path)) return `${path.slice(0, 2)}/`;
  if (path.startsWith('\\\\') || path.startsWith('//')) return '//';
  if (path.startsWith('/') || path.startsWith('\\')) return '/';
  return '';
}

function resolveBrowserPath(base: string, file: string): string {
  if (isAbsolutePath(file)) return file;
  const dir = base.replace(/\\/g, '/');
  const joined = dir === '' ? file : `${dir}/${file}`;
  const root = rootOf(joined);
  if (root === '') return normalizePath(joined);
  const rest = joined.replace(/\\/g, '/').slice(root.length);
  return root + normalizePath(rest);
}

async function fetchSource(path: string): Promise<string> {
  const res = await fetchOk(`/api/source?file=${encodeURIComponent(path)}`);
  return res.text();
}

const fileTexts = new Map<string, string>();
const fileErrors = new Map<string, Error>();
const aliases = new Map<string, string>();
const pendingFiles = new Set<string>();

const browserFiles: BrowserFiles = {
  read(path) {
    const resolved = aliases.get(path) ?? path;
    const text = fileTexts.get(resolved);
    if (text !== undefined) return text;
    const error = fileErrors.get(resolved);
    if (error !== undefined) throw new Error(dslTexts().files.unreadable(path, error.message));
    throw new Error(`File not loaded: ${path}`);
  },
  resolve: resolveBrowserPath,
  begin() {
    fileTexts.clear();
    fileErrors.clear();
    aliases.clear();
    pendingFiles.clear();
  },
  has: (path) => fileTexts.has(path) || fileErrors.has(path),
  request(path) {
    pendingFiles.add(path);
  },
  alias(written, resolved) {
    aliases.set(written, resolved);
  },
  pending: () => [...pendingFiles],
  async loadPending() {
    for (const path of [...pendingFiles]) {
      let text: string;
      try {
        text = await fetchSource(path);
      } catch (err) {
        if (err instanceof HttpError && err.status === 404) {
          fileErrors.set(path, err);
          pendingFiles.delete(path);
          continue;
        }
        throw err;
      }
      fileTexts.set(path, text);
      pendingFiles.delete(path);
    }
  },
};

/** The browser implementation of `Platform`: bundled theme, static icons, ELK in WebAssembly and `{ file }` loading. */
export const platform: BrowserPlatform = {
  theme: () => themeFiles,
  get icons() {
    return liveIcons;
  },
  // The page only draws in its workers, so what runs the engine stays out of the code that it loads.
  elk: async (graph) => (await import('./elk-engine')).browserElk(graph),
  lang: {
    run<T>(lang: DrawLang, draw: () => T): T {
      if (busy) throw new Error('The drawing language is already in use.');
      busy = true;
      drawingLang = lang;
      const release = (): void => {
        drawingLang = undefined;
        busy = false;
      };
      let result: T;
      try {
        result = draw();
      } catch (err) {
        release();
        throw err;
      }
      if (isThenable(result)) result.then(release, release);
      else release();
      return result;
    },
    current: () => drawingLang,
  },
  files: browserFiles,
};
