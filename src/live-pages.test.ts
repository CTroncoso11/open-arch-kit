import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { closeBrowser } from './browser.js';
import { AgentCommentsResultSchema, AgentEditResultSchema, PanelStateSchema } from './canvas.js';
import { drawSource, sheetOf } from './draw-source.js';
import { failureOf } from 'oak-format/engine/failure.js';
import { exampleText, liveClient, makeWorkspace, removeWorkspace } from './integration-helpers.js';
import { startLive, type LiveServer } from './live.js';
import { insideRoot } from './live-source.js';

const SpecErrorSchema = z.object({ error: z.string(), errors: z.array(z.object({ line: z.number() })).min(1) });
const FilesSchema = z.object({ files: z.array(z.object({ path: z.string(), kind: z.string(), format: z.string(), title: z.string(), valid: z.boolean(), pages: z.number().optional() })) });

const BOOK = {
  type: 'pages',
  title: 'Libro',
  pages: [
    {
      id: 'uno',
      name: 'Uno',
      diagram: {
        type: 'flow',
        nodes: [{ id: 'a' }, { id: 'b' }],
        edges: [{ from: 'a', to: 'b' }],
        comments: [
          { id: 'c1', x: 1, y: 2, on: 'a', by: 'Ana', text: '¿Va aquí?' },
          { id: 'c0', x: 5, y: 5, text: 'Listo', resolved: true },
        ],
      },
    },
    { id: 'dos', name: 'Dos', diagram: { file: 'chart.json' } },
  ],
};
const BOOK_TEXT = JSON.stringify(BOOK, null, 2) + '\n';
const ESCAPE = JSON.stringify({ type: 'pages', pages: [{ id: 'fuera', name: 'Fuera', diagram: { file: '../fuera.json' } }] });

let dir = '';
let live: LiveServer;
const { api, send } = liveClient(() => live.url);
const drawBook = (page?: string, text = BOOK_TEXT) => {
  const abs = join(dir, 'book.json');
  return drawSource({ file: abs, text, ...(page === undefined ? {} : { page }) }, insideRoot(dir)(abs));
};

beforeAll(async () => {
  dir = await makeWorkspace(['chart'], { 'book.json': BOOK_TEXT, 'escape.json': ESCAPE, 'flow.json': await exampleText('flow') });
  live = await startLive({ dir, port: 0, discovery: join(tmpdir(), `oak-live-pages-test-${process.pid}.json`) });
});

afterAll(async () => {
  await live?.close();
  await closeBrowser();
  await removeWorkspace(dir);
});

describe('pages documents in the live panel', () => {
  it('lists a pages file with its kind, title and number of pages', async () => {
    const { files } = FilesSchema.parse(await (await api('/api/files')).json());
    expect(files.find((f) => f.path === 'book.json')).toEqual({ path: 'book.json', kind: 'pages', format: 'json', title: 'Libro', valid: true, pages: 2 });
    expect(files.find((f) => f.path === 'flow.json')?.pages).toBeUndefined();
  });

  it('draws the first page by default and the chosen page, inline or from a file', async () => {
    const first = await drawBook();
    expect(first.meta).toMatchObject({ kind: 'flow', nodes: 2, edges: 1 });
    expect(first.html).toContain('data-oak="flow"');
    const second = await drawBook('dos');
    expect(second.meta.kind).toBe('chart');
    expect((await drawBook('nadie')).meta.kind).toBe('flow');
  });

  it('places a schema error of a page on its line of the pages file', async () => {
    const text = BOOK_TEXT.replace('"type": "flow",', '"type": "flow",\n        "direction": "sideways",');
    const failure = await drawBook('dos', text).catch((err: unknown) => failureOf(err));
    expect(failure).toHaveProperty('status', 422);
    const line = text.split('\n').findIndex((l) => l.includes('sideways')) + 1;
    expect(SpecErrorSchema.parse(failure).errors.map((e) => e.line)).toContain(line);
  });

  it('refuses a page that points outside the watched folder', async () => {
    const abs = join(dir, 'escape.json');
    const failure = await drawSource({ file: abs, text: ESCAPE }, insideRoot(dir)(abs)).catch((err: unknown) => failureOf(err));
    expect(failure).toHaveProperty('status', 403);
  });

  it('renders the whole document with tabs and exports one page', async () => {
    const html = await (await api('/api/render?file=book.json')).text();
    expect(html).toContain('oak-tabs');
    expect(html.match(/class="oak-panel/g)).toHaveLength(2);
    const abs = join(dir, 'book.json');
    const out = await sheetOf({ file: abs, text: BOOK_TEXT, page: 'dos' }, insideRoot(dir)(abs), false);
    expect(out.name).toBe('book-dos');
    expect(out.spec.type).toBe('chart');
    expect(out.rendered.svg).toContain('<svg');
  });
});

describe('agent routes on pages and comments', () => {
  const report = (page?: string): Promise<Response> =>
    send('PUT', '/api/panel', { clientId: 'tab', file: 'book.json', page, selection: ['a'], viewport: {}, dirty: false });

  it('reports the open page and the comments of the open file', async () => {
    expect((await report('uno')).status).toBe(200);
    const state = PanelStateSchema.parse(await (await api('/api/panel')).json());
    expect(state.panel?.page).toBe('uno');
    expect(state.elements).toEqual([{ id: 'a', element: { id: 'a' } }]);
    expect(state.comments.map((e) => [e.comment.id, e.page, e.path])).toEqual([
      ['c1', 'uno', 'pages.0.diagram.comments.0'],
      ['c0', 'uno', 'pages.0.diagram.comments.1'],
    ]);
  });

  it('lists comments of a file on demand', async () => {
    const out = AgentCommentsResultSchema.parse(await (await send('POST', '/api/agent/comments', {})).json());
    expect(out.file).toBe('book.json');
    expect(out.comments[0]?.comment).toMatchObject({ id: 'c1', on: 'a', by: 'Ana', resolved: false, replies: [] });
  });

  it('edits a page of the open document with the given summary and validates every page', async () => {
    const res = await send('POST', '/api/agent/edit', {
      summary: 'respondió el comentario c1',
      ops: [{ op: 'add', to: 'pages.0.diagram.comments.0.replies', item: { by: 'agente', at: '2026-12-14T10:00:00Z', text: 'Sí' } }],
    });
    expect(res.status).toBe(200);
    expect(AgentEditResultSchema.parse(await res.json())).toMatchObject({ file: 'book.json', changed: true, summary: 'respondió el comentario c1' });
    expect(await readFile(join(dir, 'book.json'), 'utf8')).toContain('"text": "Sí"');
    const bad = await send('POST', '/api/agent/edit', { ops: [{ op: 'add', to: 'pages.0.diagram.edges', item: { from: 'a', to: 'fantasma' } }] });
    expect(bad.status).toBe(422);
  });

  it('screenshots the open page', async () => {
    await report('dos');
    const res = await send('POST', '/api/agent/screenshot', {});
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
  }, 60_000);
});
