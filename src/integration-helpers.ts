import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { ENGINE_EXAMPLES } from './test-utils/engine-package.js';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const EXAMPLES = ['flow', 'gantt', 'sequence', 'er', 'state', 'chart'] as const;
export type ExampleName = (typeof EXAMPLES)[number];

export const SAMPLES = {
  flowOak: 'flow\ntitle "Mini"\n\na "A"\nb "B"\n\na -> b\n',
  brokenOak: 'flow\n  a -> \n',
  danglingOak: 'flow\n\na "A"\na -> fantasma\n',
  flowMmd: 'flowchart LR\n  A[Inicio] --> B[Fin]\n',
  lossyMmd: 'flowchart LR\n  A[Inicio] ==> B[Fin]\n  style A fill:#f00\n  click A ayuda\n',
  d2: 'web: Web\napi: API\nweb -> api: llama\n',
  structurizr: 'workspace "Mini" {\n  model {\n    u = person "Usuario"\n    s = softwareSystem "Tienda"\n    u -> s "Compra en"\n  }\n}\n',
  invalidJsonSyntax: '{\n  "type": "flow",\n  "nodes": [\n',
  invalidSchemaJson: '{\n  "type": "flow",\n  "direction": "sideways",\n  "nodes": [{ "id": "a" }],\n  "edges": []\n}\n',
} as const;

/** A tiny repository for discover / drift: two modules under src/ and a Postgres client. */
export const MINI_REPO: Readonly<Record<string, string>> = {
  'repo/package.json': JSON.stringify({ name: 'shop', dependencies: { pg: '^8.0.0' } }),
  'repo/src/api/server.ts': "import { query } from '../db/client.js';\n\nexport const start = (): unknown => query();\n",
  'repo/src/db/client.ts': "import pg from 'pg';\n\nexport const query = (): unknown => new pg.Pool();\n",
};

/** A module added after the map was drawn: it imports the API. */
export const MINI_REPO_WEB = { path: 'repo/src/web/app.ts', text: "import { start } from '../api/server.js';\n\nstart();\n" } as const;

export function exampleText(name: ExampleName): Promise<string> {
  return readFile(join(ENGINE_EXAMPLES, `${name}.json`), 'utf8');
}

/** A fresh temp folder with copies of the given examples plus extra files (relative path → text). */
export async function makeWorkspace(examples: readonly ExampleName[], files: Readonly<Record<string, string>> = {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'oak-it-'));
  await Promise.all(examples.map((name) => copyFile(join(ENGINE_EXAMPLES, `${name}.json`), join(dir, `${name}.json`))));
  for (const [rel, text] of Object.entries(files)) {
    const abs = join(dir, rel);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, text, 'utf8');
  }
  return dir;
}

export function removeWorkspace(dir: string | undefined): Promise<void> {
  return dir ? rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) : Promise.resolve();
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function runNode(script: string, args: readonly string[], cwd: string, timeout = 60_000): Promise<RunResult> {
  return new Promise((done) => {
    execFile(process.execPath, [resolve(REPO, script), ...args], { cwd, timeout, windowsHide: true, maxBuffer: 32 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0;
      done({ code, stdout, stderr });
    });
  });
}

/** Each copy of the repository has its own build. */
const BUILD = join(tmpdir(), `open-arch-kit-it-build-${createHash('sha256').update(REPO).digest('hex').slice(0, 12)}`);
const BUILD_LOCK = `${BUILD}.lock`;
const BUILD_STAMP = `${BUILD}.ok`;
const FRESH_MS = 120_000;

async function freshBuild(): Promise<boolean> {
  try {
    return Date.now() - (await stat(BUILD_STAMP)).mtimeMs < FRESH_MS;
  } catch {
    return false;
  }
}

async function lock(): Promise<void> {
  for (;;) {
    try {
      await mkdir(BUILD_LOCK);
      return;
    } catch {
      const age = await stat(BUILD_LOCK).then((s) => Date.now() - s.mtimeMs, () => 0);
      if (age > FRESH_MS) await rm(BUILD_LOCK, { recursive: true, force: true });
      await delay(300);
    }
  }
}

/**
 * Compiles src into dist once for every integration file running in parallel.
 * Returns why it could not build (after retrying while other files are mid-edit), or undefined on success.
 */
export async function buildDist(attempts = 4, wait = 15_000): Promise<string | undefined> {
  await lock();
  try {
    if (await freshBuild()) return undefined;
    let last = '';
    for (let i = 0; i < attempts; i++) {
      const res = await runNode('node_modules/typescript/bin/tsc', ['-p', '.'], REPO, 180_000);
      if (res.code === 0) {
        await writeFile(BUILD_STAMP, new Date().toISOString(), 'utf8');
        return undefined;
      }
      last = (res.stdout + res.stderr).trim().split('\n').slice(0, 5).join('\n');
      if (i < attempts - 1) await delay(wait);
    }
    return `tsc -p . failed ${attempts} times: ${last}`;
  } finally {
    await rm(BUILD_LOCK, { recursive: true, force: true });
  }
}

/** fetch helpers bound to a running live server. */
export function liveClient(base: () => string): { api: (path: string, init?: RequestInit) => Promise<Response>; send: (method: string, path: string, body: unknown) => Promise<Response> } {
  const api = (path: string, init?: RequestInit): Promise<Response> => fetch(new URL(path, base()), init);
  return { api, send: (method, path, body) => api(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) };
}
