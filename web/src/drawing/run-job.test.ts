import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Analysis, Problem } from 'oak-format/engine/analysis/types.js';
import { HttpError } from 'oak-format/engine/failure.js';
import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import type { IconEntry, IconShard } from 'oak-format/engine/model/icons/shards.js';
import { shardOf } from 'oak-format/engine/model/icons/shards.js';
import { elkWasmResponse } from '../test/elk-wasm';
import type { ExportFormat } from '../api/schemas';
import type { Job, JobOutcome, JobResult } from './protocol';

const analyze = vi.hoisted(() => vi.fn<(text: string, format?: 'json' | 'oak') => Analysis>());

vi.mock('oak-format/engine/analysis/analyze.js', () => ({ analyze }));
vi.mock('oak-format/engine/platform/index.js', async () => ({ platform: (await import('./platform.ts')).platform }));

import { platform as browserPlatform, setIconLoader } from './platform.ts';
import { runJob } from './run-job';

const FLOW = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
const textOf = (value: unknown): string => JSON.stringify(value);

function brandEntry(slug: string): IconEntry {
  return {
    icon: { kind: 'brand', id: `si-${slug}`, hex: '#000000', path: 'M0 0', title: slug },
    symbols: { [`si-${slug}`]: `<symbol id="si-${slug}"/>` },
  };
}

function done(outcome: JobOutcome): Extract<JobOutcome, { type: 'done' }> {
  if (outcome.type !== 'done') throw new Error(`Expected done, got ${outcome.type}`);
  return outcome;
}

function failed(outcome: JobOutcome): Extract<JobOutcome, { type: 'failed' }> {
  if (outcome.type !== 'failed') throw new Error(`Expected failed, got ${outcome.type}`);
  return outcome;
}

const preview = (diagram: unknown): Extract<Job, { kind: 'preview' }> => ({ kind: 'preview', file: 'flow.json', text: textOf(diagram), fileRefs: 'refuse' });

describe('runJob without the layout engine', () => {
  beforeEach(() => void analyze.mockReturnValue({ problems: [] }));

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<[JobOutcome['type'], () => Promise<Response>]>([
    ['offline', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['missing', async () => new Response(null, { status: 404 })],
  ])('ends any job that draws as %s', async (type, answer) => {
    vi.stubGlobal('fetch', vi.fn(answer));
    expect(await runJob(preview(FLOW))).toEqual({ type });
    expect(await runJob(preview({ type: 'pages', pages: [{ id: 'p', name: 'One', diagram: FLOW }] }))).toEqual({ type });
    expect(await runJob({ kind: 'validate', text: textOf(FLOW), format: 'json' })).toEqual({ type });
  });

  it('does not ask for it for a diagram that needs no layout', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const sequence = { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b', label: 'hi' }] };
    expect(done(await runJob(preview(sequence))).result.kind).toBe('preview');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('runJob', () => {
  beforeAll(async () => {
    analyze.mockReturnValue({ problems: [] });
    vi.stubGlobal('fetch', async () => elkWasmResponse());
    done(await runJob(preview(FLOW)));
    vi.unstubAllGlobals();
  });

  let shards: Record<number, IconShard>;
  let load: ReturnType<typeof vi.fn<(shard: number) => Promise<IconShard>>>;

  beforeEach(() => {
    shards = {};
    load = vi.fn(async (shard: number): Promise<IconShard> => shards[shard] ?? {});
    setIconLoader(load);
    langFrom(() => 'es');
    analyze.mockReset();
    analyze.mockReturnValue({ problems: [] });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('holds a very big drawing only when it is told to, and says why', async () => {
    const many = Array.from({ length: 300 }, (_, i) => i % 7);
    const chart = { type: 'chart', kind: 'bar', categories: many.map((_, i) => `C${i}`), series: many.map((_, i) => ({ name: `S${i}`, values: many })) };
    const problems: Problem[] = [{ line: 1, col: 1, endCol: 2, message: 'big', path: 'series', fixes: [], isNotice: true }];
    analyze.mockReturnValue({ problems });
    const held = { type: 'big', message: expect.stringContaining('90.000'), problems };
    expect(await runJob({ ...preview(chart), holdsBig: true })).toEqual(held);
    const paged = { type: 'pages', pages: [{ id: 'a', name: 'A', diagram: FLOW }, { id: 'b', name: 'B', diagram: chart }] };
    expect(await runJob({ ...preview(paged), holdsBig: true, page: 'b' })).toEqual(held);
    expect((await runJob({ ...preview(paged), holdsBig: true, page: 'a' })).type).toBe('done');
    expect((await runJob(preview(chart))).type).toBe('done');
  });

  it('draws a diagram whose icon comes from its technology in two passes', async () => {
    shards[shardOf('si:nodedotjs')] = { 'si:nodedotjs': brandEntry('nodedotjs') };
    const outcome = await runJob({
      kind: 'preview',
      file: 'flow.json',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', tech: 'nodejs' }], edges: [] }),
      fileRefs: 'refuse',
    });
    const result = done(outcome).result;
    expect(result.kind).toBe('preview');
    if (result.kind !== 'preview') throw new Error('Expected preview');
    expect(result.html).toContain('href="#si-nodedotjs"');
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(shardOf('si:nodedotjs'));
  });

  it('reports a missing icon as 422 with the same validation text as Node', async () => {
    const icon = 'si:noexiste';
    const outcome = await runJob({
      kind: 'preview',
      file: 'flow.json',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', icon }], edges: [] }),
      fileRefs: 'refuse',
    });
    const failure = failed(outcome).failure;
    expect(failure.status).toBe(422);
    expect(failure.errors?.[0]?.message).toBe(dslTexts().spec.unknownIcon(icon));
    expect(failure.error).toContain(dslTexts().spec.unknownIcon(icon));
    expect(load).toHaveBeenCalledWith(shardOf(icon));
  });

  it('answers validation errors in the interface language', async () => {
    langFrom(() => 'en');
    const outcome = await runJob({
      kind: 'preview',
      file: 'flow.json',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', icon: 'si:noexiste' }] }),
      fileRefs: 'refuse',
    });
    const failure = failed(outcome).failure;
    expect(failure.status).toBe(422);
    expect(failure.error).toContain('unknown icon');
  });

  it('returns offline when an icon file cannot be loaded and does not remember the name as missing', async () => {
    let offline = true;
    shards[shardOf('si:nodedotjs')] = { 'si:nodedotjs': brandEntry('nodedotjs') };
    setIconLoader(async (shard) => {
      if (offline) throw new TypeError('offline');
      return shards[shard] ?? {};
    });
    const job: Job = {
      kind: 'preview',
      file: 'flow.json',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', tech: 'nodejs' }], edges: [] }),
      fileRefs: 'refuse',
    };
    const first = await runJob(job);
    expect(first).toEqual({ type: 'offline' });
    expect(browserPlatform.icons.pending()).toEqual(['si:nodedotjs']);
    offline = false;
    const second = await runJob(job);
    expect(done(second).result.kind).toBe('preview');
    expect(browserPlatform.icons.pending()).toEqual([]);
  });

  it('reports an icon file 404 as a missing worker file instead of offline', async () => {
    setIconLoader(async () => {
      throw new HttpError(404, '404 Not Found');
    });
    const outcome = await runJob({
      kind: 'preview',
      file: 'flow.json',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', icon: 'si:nodedotjs' }], edges: [] }),
      fileRefs: 'refuse',
    });
    expect(outcome).toEqual({ type: 'missing' });
  });

  it('reports a malformed icon file as a failure instead of offline', async () => {
    const malformed = [JSON.parse('null') as IconShard, JSON.parse('{"si:nodedotjs":{}}') as IconShard];
    for (const data of malformed) {
      setIconLoader(async () => data);
      const outcome = await runJob({
        kind: 'preview',
        file: 'flow.json',
        text: textOf({ type: 'flow', nodes: [{ id: 'a', icon: 'si:nodedotjs' }], edges: [] }),
        fileRefs: 'refuse',
      });
      const failure = failed(outcome).failure;
      expect(failure.status).toBe(500);
      expect(failure.error).toBe(panelTexts().api.status(500));
    }
  });

  it('reports icon server errors and invalid responses as failures instead of offline', async () => {
    for (const error of [new HttpError(500, '500 Boom'), new SyntaxError('Unexpected token')]) {
      setIconLoader(async () => {
        throw error;
      });
      const outcome = await runJob({
        kind: 'preview',
        file: 'flow.json',
        text: textOf({ type: 'flow', nodes: [{ id: 'a', icon: 'si:nodedotjs' }], edges: [] }),
        fileRefs: 'refuse',
      });
      const failure = failed(outcome).failure;
      expect(failure.status).toBe(500);
      expect(failure.error).toBe(error.message);
    }
  });

  it('clears stale pending icon names at the start of each job', async () => {
    setIconLoader(async () => {
      throw new TypeError('offline');
    });
    const withIcon = await runJob({
      kind: 'preview',
      file: 'flow.json',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', tech: 'nodejs' }], edges: [] }),
      fileRefs: 'refuse',
    });
    expect(withIcon).toEqual({ type: 'offline' });
    expect(browserPlatform.icons.pending()).toEqual(['si:nodedotjs']);
    const outcome = await runJob({ kind: 'preview', file: 'flow.json', text: textOf(FLOW), fileRefs: 'refuse' });
    expect(done(outcome).result.kind).toBe('preview');
  });

  it('fails with 500 after more than five passes', async () => {
    const icons = browserPlatform.icons;
    vi.spyOn(icons, 'pending').mockReturnValue(['si:loop']);
    vi.spyOn(icons, 'loadPending').mockResolvedValue();
    const outcome = await runJob({ kind: 'preview', file: 'flow.json', text: textOf(FLOW), fileRefs: 'refuse' });
    const failure = failed(outcome).failure;
    expect(failure.status).toBe(500);
  });

  it('fetches a referenced page file, draws it and asks again in the next job', async () => {
    const page = textOf({ type: 'pages', pages: [{ id: 'p', name: 'One', diagram: { file: 'other.json' } }] });
    const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === `/api/source?file=${encodeURIComponent('notes/other.json')}`) return new Response(textOf(FLOW), { status: 200 });
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const job: Job = { kind: 'preview', file: 'notes/book.json', text: page, fileRefs: 'fetch' };
    const first = done(await runJob(job)).result;
    expect(first.kind).toBe('preview');
    if (first.kind === 'preview') expect(first.html).toContain('<svg');
    const second = done(await runJob(job)).result;
    expect(second.kind).toBe('preview');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/source?file=${encodeURIComponent('notes/other.json')}`);
  });

  it('names the referenced file when its diagram has an error', async () => {
    const page = textOf({ type: 'pages', pages: [{ id: 'p', name: 'One', diagram: { file: 'broken.json' } }] });
    const broken = textOf({ type: 'flow', nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'fantasma' }] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(broken, { status: 200 })),
    );
    const outcome = await runJob({ kind: 'preview', file: 'book.json', text: page, fileRefs: 'fetch' });
    const failure = failed(outcome).failure;
    expect(failure.status).toBe(422);
    expect(failure.error).toContain('broken.json');
  });

  it('shows the referenced file path as written, not its folder', async () => {
    const page = textOf({ type: 'pages', pages: [{ id: 'p', name: 'One', diagram: { file: './broken.json' } }] });
    const broken = textOf({ type: 'flow', nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'fantasma' }] });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(broken, { status: 200 })),
    );
    const outcome = await runJob({ kind: 'preview', file: 'notes/book.json', text: page, fileRefs: 'fetch' });
    const failure = failed(outcome).failure;
    expect(failure.status).toBe(422);
    expect(failure.error).toContain('./broken.json:1:');
    expect(failure.error).not.toContain('notes/');
  });

  it('sends an absolute referenced file path intact to the source route', async () => {
    const page = textOf({ type: 'pages', pages: [{ id: 'p', name: 'One', diagram: { file: '/shared/other.json' } }] });
    const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === `/api/source?file=${encodeURIComponent('/shared/other.json')}`) return new Response(textOf(FLOW), { status: 200 });
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const outcome = await runJob({ kind: 'preview', file: 'notes/book.json', text: page, fileRefs: 'fetch' });
    expect(done(outcome).result.kind).toBe('preview');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/source?file=${encodeURIComponent('/shared/other.json')}`);
  });

  it('reports a missing referenced file as a validation failure with diagnostics', async () => {
    const page = textOf({ type: 'pages', pages: [{ id: 'p', name: 'One', diagram: { file: 'missing.json' } }] });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: serverTexts().live.noFile }), {
            status: 404,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    );
    const outcome = await runJob({ kind: 'preview', file: 'notes/book.json', text: page, fileRefs: 'fetch' });
    const failure = failed(outcome).failure;
    expect(failure.status).toBe(422);
    expect(failure.errors?.length ?? 0).toBeGreaterThan(0);
    expect(failure.errors?.[0]?.message).toContain('missing.json');
    expect(failure.error).toContain('L1:1');
    expect(failure.error).not.toContain('notes/missing.json');
  });

  it('refuses file references in the cloud with the same failure as the route', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const page = textOf({ type: 'pages', pages: [{ id: 'p', name: 'One', diagram: { file: 'other.json' } }] });
    const outcome = await runJob({ kind: 'preview', file: 'book.json', text: page, fileRefs: 'refuse' });
    const failure = failed(outcome).failure;
    expect(failure).toEqual({ status: 400, error: dslTexts().files.noCloudRefs });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('with the analysis of the text', () => {
    const PROBLEM: Problem = { line: 1, col: 5, endCol: 9, message: 'mal', path: 'edges.0.to', fixes: [{ kind: 'remove', edits: [{ from: 4, to: 8, insert: '' }] }] };
    const NOTICE: Problem = { line: 1, col: 1, endCol: 2, message: 'aviso', path: '', fixes: [], isNotice: true };
    const BROKEN = textOf({ ...FLOW, edges: [{ from: 'a', to: 'ghost' }] });
    const job = (text: string, more: Partial<Extract<Job, { kind: 'preview' }>> = {}): Job => ({ kind: 'preview', file: 'flow.json', text, fileRefs: 'refuse', ...more });

    const drawn = async (asked: Job): Promise<Extract<JobResult, { kind: 'preview' }>> => {
      const { result } = done(await runJob(asked));
      if (result.kind !== 'preview') throw new Error('Expected preview');
      return result;
    };

    it('gives the notices with a whole drawing', async () => {
      analyze.mockReturnValue({ problems: [NOTICE], drawable: FLOW });
      const result = await drawn(job(textOf(FLOW)));
      expect(result.problems).toEqual([NOTICE]);
      expect(result).not.toHaveProperty('isPartial');
    });

    it('draws what is right of a text with errors', async () => {
      analyze.mockReturnValue({ problems: [PROBLEM], drawable: { ...FLOW, edges: [] } });
      expect(await drawn(job(BROKEN))).toMatchObject({ isPartial: true, problems: [PROBLEM], meta: { nodes: 2, edges: 0 } });
      expect(analyze).toHaveBeenCalledWith(BROKEN, 'json');
    });

    it('fails with all the problems when nothing can be drawn', async () => {
      analyze.mockReturnValue({ problems: [NOTICE, PROBLEM] });
      const outcome = failed(await runJob(job(`${BROKEN} `)));
      expect(outcome.problems).toEqual([NOTICE, PROBLEM]);
      expect(outcome.failure).toEqual({ status: 422, error: 'L1:5  edges.0.to: mal', errors: [PROBLEM] });
    });

    it('makes neither a small image nor an export of a text with errors', async () => {
      analyze.mockReturnValue({ problems: [PROBLEM], drawable: { ...FLOW, edges: [] } });
      expect(failed(await runJob(job(BROKEN, { still: true }))).failure.status).toBe(422);
      const sheet: Job = { kind: 'sheet', file: 'flow.json', text: BROKEN, fileRefs: 'refuse', format: 'svg', options: {} };
      expect(failed(await runJob(sheet)).failure.status).toBe(422);
      expect(analyze).not.toHaveBeenCalled();
    });

    it('is only for the formats that the editor writes', async () => {
      expect((await drawn(job('flowchart LR\n  a --> b\n', { file: 'a.mmd' }))).problems).toEqual([]);
      expect(analyze).not.toHaveBeenCalled();
    });

    it('is made once for the pages of a text, and again for another text, format or language', async () => {
      const pages = textOf({ type: 'pages', pages: ['p', 'q'].map((id) => ({ id, name: id, diagram: FLOW })) });
      await runJob(job(pages, { page: 'p' }));
      await runJob(job(pages, { page: 'q' }));
      expect(analyze).toHaveBeenCalledTimes(1);
      await runJob(job(pages, { file: 'flow.oak' }));
      expect(analyze).toHaveBeenLastCalledWith(pages, 'oak');
      await runJob(job(`${pages} `));
      langFrom(() => 'en');
      await runJob(job(`${pages} `));
      expect(analyze).toHaveBeenCalledTimes(4);
    });

    it('is made once when an icon arrives for the drawing', async () => {
      shards[shardOf('si:nodedotjs')] = { 'si:nodedotjs': brandEntry('nodedotjs') };
      const { html } = await drawn(job(textOf({ type: 'flow', nodes: [{ id: 'a', tech: 'nodejs' }], edges: [] })));
      expect(html).toContain('href="#si-nodedotjs"');
      expect(load).toHaveBeenCalledTimes(1);
      expect(analyze).toHaveBeenCalledTimes(1);
    });

    it('waits for the icons that it asks for, and says only then that one does not exist', async () => {
      shards[shardOf('si:nodedotjs')] = { 'si:nodedotjs': brandEntry('nodedotjs') };
      analyze.mockImplementation(() => ({ problems: ['si:nodedotjs', 'si:noexiste'].filter((name) => !browserPlatform.icons.resolve(name)).map((message) => ({ ...PROBLEM, message })), drawable: FLOW }));
      const waits = job(textOf({ ...FLOW, title: 'icons' }));
      expect((await drawn(waits)).problems.map(({ message }) => message)).toEqual(['si:noexiste']);
      expect(analyze).toHaveBeenCalledTimes(2);
      await runJob(waits);
      expect(analyze).toHaveBeenCalledTimes(2);
    });
  });

  it('converts text', async () => {
    const result = done(await runJob({ kind: 'convert', text: textOf(FLOW), file: 'flow.json', to: 'oak' })).result;
    expect(result.kind).toBe('convert');
    if (result.kind === 'convert') expect(result.text).toContain('flow');
  });

  it('builds the sheet with the chosen look, standalone SVG and loop length', async () => {
    const result = done(
      await runJob({
        kind: 'sheet',
        file: 'flow.json',
        text: textOf({ ...FLOW, title: 'Demo' }),
        fileRefs: 'refuse',
        format: 'svg',
        options: { theme: 'dark', background: 'solid' },
      }),
    ).result;
    expect(result.kind).toBe('sheet');
    if (result.kind !== 'sheet') throw new Error('Expected sheet');
    expect(result.name).toBe('flow');
    expect(result.loopMs).toBe(0);
    expect(result.svg).toContain('oak-theme-dark');
    expect(result.svg).toContain('<style>');
    expect(result.html).toContain('oak-theme-dark');
    expect(result.html).toContain('Demo');
  });

  it('animates the standalone SVG and reports the loop length with a preset', async () => {
    const result = done(
      await runJob({
        kind: 'sheet',
        file: 'flow.json',
        text: textOf(FLOW),
        fileRefs: 'refuse',
        format: 'svg-animated',
        options: { motion: 'build' },
      }),
    ).result;
    expect(result.kind).toBe('sheet');
    if (result.kind !== 'sheet') throw new Error('Expected sheet');
    expect(result.svg).toContain('oak-march');
    expect(result.loopMs).toBeGreaterThan(0);
  });

  it('puts the moving drawing in the HTML of animated frame formats', async () => {
    const result = done(
      await runJob({
        kind: 'sheet',
        file: 'flow.json',
        text: textOf(FLOW),
        fileRefs: 'refuse',
        format: 'gif',
        options: { motion: 'build' },
      }),
    ).result;
    expect(result.kind).toBe('sheet');
    if (result.kind !== 'sheet') throw new Error('Expected sheet');
    expect(result.html).toContain('oak-march');
    expect(result.loopMs).toBeGreaterThan(0);
  });

  it('validates a source and returns its diagnostics', async () => {
    const valid = done(await runJob({ kind: 'validate', text: textOf(FLOW), format: 'json' })).result;
    expect(valid).toEqual({ kind: 'validate', errors: [] });
    const broken = textOf({ type: 'flow', nodes: [{ id: 'a' }], edges: [{ from: 'a', to: 'fantasma' }] });
    const invalid = done(await runJob({ kind: 'validate', text: broken, format: 'json' })).result;
    expect(invalid.kind).toBe('validate');
    if (invalid.kind !== 'validate') throw new Error('Expected validation');
    expect(invalid.errors).toHaveLength(1);
    expect(invalid.errors[0]?.message).toContain('fantasma');
    expect(invalid.errors[0]?.line).toBeGreaterThan(0);
  });

  it('validates with the ways out of the analysis, once for each problem, and without the notices', async () => {
    const text = textOf({ type: 'flow', nodes: [{ id: 'a' }, { id: 'c' }], edges: [{ from: 'a', to: 'fantasma' }] });
    const known: Problem = { line: 1, col: 1, endCol: 400, message: 'nadie se llama fantasma', path: 'edges.0.to', fixes: [{ kind: 'use', word: 'a', edits: [] }] };
    analyze.mockReturnValue({ problems: [known, { ...known, line: 2, message: 'solo un aviso', isNotice: true }] });
    expect(done(await runJob({ kind: 'validate', text, format: 'json' })).result).toEqual({ kind: 'validate', errors: [known] });
  });

  it('loads pending icons before validating and reports icons that do not exist', async () => {
    shards[shardOf('si:nodedotjs')] = { 'si:nodedotjs': brandEntry('nodedotjs') };
    const found = done(
      await runJob({
        kind: 'validate',
        text: textOf({ type: 'flow', nodes: [{ id: 'a', tech: 'nodejs' }], edges: [] }),
        format: 'json',
      }),
    ).result;
    expect(found).toEqual({ kind: 'validate', errors: [] });
    expect(load).toHaveBeenCalledWith(shardOf('si:nodedotjs'));

    const missing = done(
      await runJob({
        kind: 'validate',
        text: textOf({ type: 'flow', nodes: [{ id: 'a', icon: 'si:noexiste' }], edges: [] }),
        format: 'json',
      }),
    ).result;
    expect(missing.kind).toBe('validate');
    if (missing.kind !== 'validate') throw new Error('Expected validation');
    expect(missing.errors[0]?.message).toBe(dslTexts().spec.unknownIcon('si:noexiste'));
  });

  it('returns offline when an icon needed for validation cannot be loaded', async () => {
    setIconLoader(async () => {
      throw new TypeError('offline');
    });
    const outcome = await runJob({
      kind: 'validate',
      text: textOf({ type: 'flow', nodes: [{ id: 'a', tech: 'nodejs' }], edges: [] }),
      format: 'json',
    });
    expect(outcome).toEqual({ type: 'offline' });
  });

  describe('a sheet with actions', () => {
    const SCENE = {
      ...FLOW,
      format: 2,
      packets: { pedido: { color: 'amber' } },
      animate: {
        steps: [
          { label: 'Sale', actions: [{ do: 'send', packet: 'pedido', path: ['a', 'b'], overMs: 1000, then: [{ do: 'set', on: 'b', look: { opacity: 0.5 }, overMs: 60 }] }] },
          { ids: ['b'], holdMs: 2000 },
        ],
      },
    };
    const sheet = async (format: ExportFormat, diagram: unknown = SCENE) => {
      const { result } = done(await runJob({ kind: 'sheet', file: 'flow.json', text: textOf(diagram), fileRefs: 'refuse', format, options: {} }));
      if (result.kind !== 'sheet') throw new Error('Expected sheet');
      return result;
    };

    it('plays its scene without a preset, and tells the player its steps', async () => {
      const result = await sheet('svg-animated');
      expect(result.timeline).toEqual({ totalMs: 3060, loop: true, steps: [{ startMs: 0, holdMs: 1060, label: 'Sale' }, { startMs: 1060, holdMs: 2000 }] });
      expect(result.scene).toBe(true);
      expect(result.brief).toBeUndefined();
    });

    it('moves on the canvas only what never stops, and a small image is still', async () => {
      const text = JSON.stringify({ format: 2, type: 'flow', definitions: { packets: { mail: {} } }, nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b', carry: 'mail' }] });
      const preview = async (still?: true): Promise<string> => {
        const outcome = await runJob({ kind: 'preview', file: 'x.json', text, ...(still ? { still } : {}), fileRefs: 'refuse' });
        if (outcome.type !== 'done' || outcome.result.kind !== 'preview') throw new Error(JSON.stringify(outcome));
        return outcome.result.html;
      };
      expect(await preview()).toContain('oak-packets');
      expect(await preview(true)).not.toContain('oak-packets');
    });

    it('says what the frames of a file show badly', async () => {
      const result = await sheet('gif');
      expect(result.loopMs).toBe(3060);
      expect(result.brief).toEqual([{ kind: 'set', step: 0, ms: 60 }]);
      expect(result.html).toContain('@keyframes');
    });

    it('says nothing new of a diagram without a scene', async () => {
      const result = await sheet('gif', FLOW);
      expect(Object.keys(result).sort()).toEqual(['html', 'kind', 'loopMs', 'name', 'svg']);
    });
  });
});
