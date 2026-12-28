import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { exportDiagram, type DiagramExport } from './api.js';
import { closeBrowser } from './browser.js';
import { lookOf } from './cli-options.js';
import { convertSource } from './draw-source.js';
import { failureOf } from 'oak-format/engine/failure.js';
import { EXAMPLES, exampleText, makeWorkspace, removeWorkspace, type ExampleName } from './integration-helpers.js';
import { decodePng, muxWebm } from './live-motion.js';
import { startLive, type LiveServer } from './live.js';
import { loadSource } from './source.js';
import { localTemplates, TEMPLATES } from './templates.js';


let dir = '';
let outDir = '';
let live: LiveServer;

const api = (path: string, init?: RequestInit): Promise<Response> => fetch(new URL(path, live.url), init);
const send = (method: string, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
  api(path, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

beforeAll(async () => {
  dir = await makeWorkspace(EXAMPLES, { 'import.mmd': 'flowchart LR\n  a --> b\n' });
  outDir = await mkdtemp(join(tmpdir(), 'oak-live-export-'));
  live = await startLive({ dir, port: 0, discovery: false });
});

afterAll(async () => {
  await live?.close();
  await closeBrowser();
  await removeWorkspace(dir);
  await rm(outDir, { recursive: true, force: true });
});

const specOf = async (name: ExampleName): Promise<unknown> => {
  const spec: unknown = JSON.parse(await exampleText(name));
  return spec;
};

async function exported(out: DiagramExport, format: keyof DiagramExport['files']): Promise<Buffer> {
  const path = out.files[format];
  if (path === undefined) throw new Error(`no ${String(format)} file`);
  return readFile(path);
}

describe('export options', () => {
  it('themes the SVG through a class on its root and draws the backdrop when solid', async () => {
    const out = await exportDiagram(await specOf('flow'), outDir, 'dark-solid', ['svg'], { theme: 'dark', background: 'solid' });
    const svg = (await exported(out, 'svg')).toString('utf8');
    expect(svg).toMatch(/^<svg[^>]*class="oak-theme-dark"/);
    expect(svg).toContain('<rect class="oak-bg"');
    expect(svg).toContain('.oak-theme-dark {');
  });

  it('keeps today\'s SVG without options: no classes, no backdrop', async () => {
    const out = await exportDiagram(await specOf('flow'), outDir, 'plain', ['svg']);
    const svg = (await exported(out, 'svg')).toString('utf8');
    expect(svg).not.toMatch(/^<svg[^>]*class=/);
    expect(svg).not.toContain('<rect class="oak-bg"');
  });

  it('themes the SVG with print and transparent options', async () => {
    const out = await exportDiagram(await specOf('flow'), outDir, 'print-transparent', ['svg'], { theme: 'print', background: 'transparent' });
    expect((await exported(out, 'svg')).toString('utf8')).toMatch(/^<svg[^>]*class="oak-theme-print oak-bg-transparent"/);
  });

  it('scales the PNG and keeps a transparent background transparent', async () => {
    const spec = await specOf('chart');
    const at = async (scale: number, background: 'transparent' | 'solid') => {
      const out = await exportDiagram(spec, outDir, `chart-${scale}-${background}`, ['png'], { scale, background });
      return decodePng(await exported(out, 'png'));
    };
    const one = await at(1, 'transparent');
    const three = await at(3, 'solid');
    expect(three.width).toBe(one.width * 3);
    expect(one.data[3]).toBe(0);
    expect(three.data[3]).toBe(255);
  });

  it('rejects options out of range', () => {
    expect(() => lookOf({ scale: '4' })).toThrow();
    expect(() => lookOf({ theme: 'neon' })).toThrow();
  });

  it('exports PDF', { timeout: 60_000 }, async () => {
    const out = await exportDiagram(await specOf('chart'), outDir, 'chart-pdf', ['pdf']);
    expect((await exported(out, 'pdf')).subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('animated export', () => {
  it('svg-animated carries the dash-flow animation with a reduced-motion opt-out', async () => {
    const out = await exportDiagram(await specOf('flow'), outDir, 'flow-animated', ['svg-animated']);
    const svg = (await exported(out, 'svg-animated')).toString('utf8');
    expect(svg).toMatch(/^<svg[^>]*class="oak-animated"/);
    expect(svg).toContain('@keyframes oak-flow');
    expect(svg).toContain('prefers-reduced-motion: reduce');
  });

  it('GIF: a looping animation of 2 s', { timeout: 60_000 }, async () => {
    const out = await exportDiagram(await specOf('state'), outDir, 'state', ['gif'], { scale: 1 });
    const gif = await exported(out, 'gif');
    expect(gif.subarray(0, 6).toString('ascii')).toBe('GIF89a');
    expect(gif.includes(Buffer.from('NETSCAPE2.0'))).toBe(true);
    expect(gif.at(-1)).toBe(0x3b);
  });

  it('WebM: VP8 with its duration in the header', { timeout: 60_000 }, async () => {
    const out = await exportDiagram(await specOf('state'), outDir, 'state-dark', ['webm'], { theme: 'dark' });
    const webm = await exported(out, 'webm');
    expect(webm.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
    expect(webm.includes(Buffer.from('V_VP8'))).toBe(true);
    const at = webm.indexOf(Buffer.from([0x44, 0x89, 0x88]));
    expect(webm.readDoubleBE(at + 3)).toBe(2000);
  });
});

describe('muxWebm', () => {
  it('starts a cluster at every key frame', () => {
    const chunk = (ms: number, key: boolean) => ({ data: Buffer.from([1, 2, 3]), timestamp: ms * 1000, key });
    const out = muxWebm([chunk(0, true), chunk(50, false), chunk(1000, true)], 4, 2, 1050);
    expect(out.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
    expect(out.toString('hex').split('1f43b675')).toHaveLength(3);
    expect(out.toString('latin1')).toContain('open-arch-kit');
  });
});

describe('templates', () => {
  const PathSchema = z.object({ path: z.string() });

  it('localTemplates lists TEMPLATES', () => {
    expect(localTemplates()).toEqual(TEMPLATES);
  });

  it.runIf(TEMPLATES.length > 0)('POST /api/new with a template writes its content with its extension', async () => {
    const template = TEMPLATES[0];
    if (!template) return;
    const res = await send('POST', '/api/new', { name: 'Desde plantilla', template: template.id });
    expect(res.status).toBe(201);
    const { path } = PathSchema.parse(await res.json());
    expect(path).toBe(`Desde plantilla.${template.format}`);
    expect(await readFile(join(dir, path), 'utf8')).toBe(template.content.replace(/^title .*$/m, 'title "Desde plantilla"'));
    const again = await send('POST', '/api/new', { name: 'Desde plantilla', template: template.id });
    expect(PathSchema.parse(await again.json()).path).toBe(`Desde plantilla (2).${template.format}`);
  });

  it.each(TEMPLATES.map((t) => [t.id]))('the %s template keeps a name with quotes as its title', async (id) => {
    const { path } = PathSchema.parse(await (await send('POST', '/api/new', { name: `Plan 'b' ${id}`, template: id })).json());
    const loaded = loadSource(await readFile(join(dir, path), 'utf8'), path.endsWith('.oak') ? 'oak' : 'json');
    expect(loaded.errors).toEqual([]);
    expect(loaded.data).toMatchObject({ title: `Plan 'b' ${id}` });
  });

  it('answers 404 for an unknown template and writes nothing', async () => {
    const res = await send('POST', '/api/new', { name: 'fantasma', template: 'no-existe' });
    expect(res.status).toBe(404);
    expect(existsSync(join(dir, 'fantasma.json')) || existsSync(join(dir, 'fantasma.oak'))).toBe(false);
  });

  it('still creates from a starter type', async () => {
    const res = await send('POST', '/api/new', { name: 'Inicial', type: 'flow', format: 'oak' });
    expect(PathSchema.parse(await res.json()).path).toBe('Inicial.oak');
  });
});

async function nextEvent(name: string, act: () => Promise<void>): Promise<unknown> {
  const abort = new AbortController();
  const res = await api('/api/events', { signal: abort.signal });
  const reader = res.body?.getReader();
  if (!reader) throw new Error('sin cuerpo');
  await reader.read();
  await act();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error('el stream terminó');
      buffer += decoder.decode(value, { stream: true });
      const match = new RegExp(`event: ${name}\\ndata: (.*)\\n\\n`).exec(buffer);
      if (match?.[1]) return JSON.parse(match[1]);
    }
  } finally {
    abort.abort();
  }
}

describe('POST /api/agent/view', () => {
  it('broadcasts a named view event with the file and ids', async () => {
    let status = 0;
    const event = await nextEvent('view', async () => {
      const res = await send('POST', '/api/agent/view', { file: './flow.json', ids: ['a', 'b'] });
      status = res.status;
      expect(await res.json()).toEqual({ ok: true });
    });
    expect(status).toBe(200);
    expect(event).toEqual({ file: 'flow.json', ids: ['a', 'b'] });
  });

  it('needs a file when no panel tab reported one', async () => {
    expect((await send('POST', '/api/agent/view', { ids: [] })).status).toBe(409);
    expect((await send('POST', '/api/agent/view', { file: '../fuera.json' })).status).toBe(403);
  });
});

describe('convertSource from excalidraw', () => {
  it('accepts excalidraw as a source format', () => {
    const scene = { type: 'excalidraw', version: 2, elements: [{ id: 'r1', type: 'rectangle', x: 0, y: 0, width: 100, height: 50 }] };
    let failure: ReturnType<typeof failureOf> | undefined;
    let text: string | undefined;
    try {
      text = convertSource({ text: JSON.stringify(scene), from: 'excalidraw', to: 'oak' }).text;
    } catch (err) {
      failure = failureOf(err);
    }
    if (failure !== undefined) {
      expect([400, 422]).toContain(failure.status);
      if (failure.status === 400) expect(failure.error).not.toMatch(/\bfrom\b/);
    } else {
      expect(typeof text).toBe('string');
    }
  });
});
