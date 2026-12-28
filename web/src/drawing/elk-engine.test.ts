import type { ElkNode } from '@openedges/elk-layout';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { deepGraphText } from 'oak-format/engine/test-utils/deep-graph.js';
import { elkWasmResponse } from '../test/elk-wasm';

const graph = (algorithm = 'layered'): ElkNode => ({
  id: 'root',
  layoutOptions: { 'elk.algorithm': algorithm, 'elk.hierarchyHandling': 'INCLUDE_CHILDREN' },
  children: ['a', 'b'].map((id) => ({ id, width: 80, height: 40 })),
  edges: [{ id: 'e', sources: ['a'], targets: ['b'] }],
});

const stubFetch = (answer: () => Promise<Response>) => {
  const fetchMock = vi.fn(answer);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

describe('browser layout engine', () => {
  let engine: typeof import('./elk-engine');

  beforeEach(async () => {
    vi.resetModules();
    engine = await import('./elk-engine');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('is fetched by the first graph, not before, and one time for all of them', async () => {
    const fetchMock = stubFetch(async () => elkWasmResponse());
    const seen: boolean[] = [];
    engine.watchEngineLoading((loading) => seen.push(loading));
    expect(fetchMock).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([engine.browserElk(graph()), engine.browserElk(graph())]);
    expect(await engine.browserElk(graph())).toEqual(first);
    expect(second).toEqual(first);
    expect(first.children?.[1]?.x).toBeGreaterThan(80);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([true, false]);
    expect(engine.takeLoadProblem()).toBeUndefined();
  });

  it('works with a server that does not know the type of the file', async () => {
    stubFetch(async () => elkWasmResponse('application/octet-stream; charset=utf-8'));
    expect((await engine.browserElk(graph())).children).toHaveLength(2);
  });

  it('draws a good graph after one that breaks the engine and after one that is too deep', async () => {
    const fetchMock = stubFetch(async () => elkWasmResponse());
    const good = await engine.browserElk(graph());
    await expect(engine.browserElk(graph('nope'))).rejects.toThrow(serverTexts().render.layoutStopped);
    expect(await engine.browserElk(graph())).toEqual(good);
    vi.spyOn(JSON, 'stringify').mockReturnValueOnce(deepGraphText());
    await expect(engine.browserElk(graph())).rejects.toThrow(RangeError);
    expect(await engine.browserElk(graph())).toEqual(good);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(engine.takeLoadProblem()).toBeUndefined();
  });

  it.each<[string, () => Promise<Response>, unknown]>([
    ['without network', () => Promise.reject(new TypeError('Failed to fetch')), { type: 'offline' }],
    ['when the download takes too long', () => Promise.reject(new DOMException('', 'TimeoutError')), { type: 'offline' }],
    ['when the file is of another version', async () => new Response(null, { status: 404 }), { type: 'missing' }],
    ['when the server fails', async () => new Response(null, { status: 500, statusText: 'Boom' }), { type: 'failed', failure: { status: 500, error: '500 Boom' } }],
    ['when the file was cut', async () => new Response('\0asm', { headers: { 'content-type': 'application/wasm' } }), { type: 'offline' }],
  ])('says why it did not load %s, and tries again for the next graph', async (_name, answer, problem) => {
    stubFetch(answer);
    await expect(engine.browserElk(graph())).rejects.toThrow(serverTexts().render.layoutStopped);
    expect(engine.takeLoadProblem()).toEqual(problem);
    expect(engine.takeLoadProblem()).toBeUndefined();
    stubFetch(async () => elkWasmResponse());
    expect((await engine.browserElk(graph())).children).toHaveLength(2);
  });

  it.each([
    ['has no WebAssembly', undefined],
    ['does not know what the engine needs', { validate: () => false }],
  ])('says that the browser is too old when it %s, without a download', async (_name, webAssembly) => {
    const fetchMock = stubFetch(async () => elkWasmResponse());
    vi.stubGlobal('WebAssembly', webAssembly);
    await expect(engine.browserElk(graph())).rejects.toThrow(serverTexts().render.layoutStopped);
    expect(engine.takeLoadProblem()).toEqual({ type: 'unsupported' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
