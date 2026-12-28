// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ask as Ask, AskDeps, AssistResult } from '../../../src/assist/ask.ts';
import { ApiError } from '../api/client';
import type { Drawing } from '../drawing/client';
import type { exportLocally as ExportLocally } from '../export/local/index';
import { setupDom, stubFetch, json } from '../test/setup-dom';
import type { Progress } from './progress';

const ask = vi.hoisted(() => vi.fn<typeof Ask>());
const drawing = vi.hoisted(() => ({ preview: vi.fn<Drawing['preview']>(), validate: vi.fn<Drawing['validate']>() }));
const exportLocally = vi.hoisted(() => vi.fn<typeof ExportLocally>());
const chat = vi.hoisted(() => vi.fn<AskDeps['chat']>());
const picture = { type: 'image', media: 'image/jpeg', data: 'AA==' } as const;
vi.mock('../../../src/assist/ask.ts', () => ({ ask }));
vi.mock('./transport', () => ({ chatOf: () => chat }));
vi.mock('./guide', () => ({ loadGuideBook: vi.fn(async (format: string) => ({ format, core: '', chapters: [], index: '' })) }));
vi.mock('../drawing/index', () => ({ drawing }));
vi.mock('../export/local/index', () => ({ exportLocally }));
vi.mock('../components/assist/pictures', () => ({ pictureOf: async () => picture }));

import { runAsk } from './run';

setupDom();

const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
const RESULT: AssistResult = { text: 'x', summary: 'Listo.', changed: true, errors: [], end: 'done', usage };
const INPUT = { file: 'd.oak', text: 'flow right\n', prompt: 'hola', images: [], selection: [], past: [] };
const AUTH = { provider: 'anthropic', model: 'm', key: 'k' } as const;
const DOC = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };

let controller: AbortController;
/** What the conversation can do with the things of this browser. */
async function withDeps<T>(use: (deps: AskDeps) => Promise<T>): Promise<T> {
  let used: T | undefined;
  ask.mockImplementationOnce(async (_input, deps) => {
    used = await use(deps);
    return RESULT;
  });
  await runAsk(INPUT, AUTH, { signal: controller.signal, onProgress: () => undefined });
  if (used === undefined) throw new Error('not used');
  return used;
}

beforeEach(() => {
  controller = new AbortController();
  for (const mock of [ask, drawing.preview, drawing.validate, exportLocally]) mock.mockReset();
});
afterEach(() => void vi.useRealTimers());

describe('runAsk', () => {
  it('asks with the format of the file, and gives what was done with the answer', async () => {
    ask.mockImplementationOnce(async (_input, _deps, { onEvent, signal } = {}) => {
      onEvent?.({ type: 'step', id: 1, kind: 'read', state: 'done' });
      expect(signal).toBe(controller.signal);
      return RESULT;
    });
    const onProgress = vi.fn<(progress: Progress) => void>();
    const finished = await runAsk(INPUT, AUTH, { signal: controller.signal, onProgress });
    expect(ask.mock.calls[0]?.[0]).toEqual({ ...INPUT, format: 'oak' });
    expect(finished).toMatchObject({ result: RESULT, steps: [{ id: 1, kind: 'read', state: 'done' }] });
  });

  it('shows what was done before it failed', async () => {
    ask.mockImplementationOnce(async (_input, _deps, { onEvent } = {}) => {
      onEvent?.({ type: 'usage', usage });
      throw new Error('sin red');
    });
    const onProgress = vi.fn<(progress: Progress) => void>();
    await expect(runAsk(INPUT, AUTH, { signal: controller.signal, onProgress })).rejects.toThrow('sin red');
    expect(onProgress).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ usage }));
  });

  it('refuses a format that is only read before it asks anybody', async () => {
    await expect(runAsk({ ...INPUT, file: 'd.mmd' }, AUTH, { signal: controller.signal, onProgress: () => undefined })).rejects.toThrow('d.mmd es de solo lectura');
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('what the conversation can use in the browser', () => {
  it('reads the places of the elements from the drawing, without taking the turn of the canvas', async () => {
    const group = (cls: string, id: string): string => `<g class="${cls}" data-id="${id}" data-x="1" data-y="2" data-w="3" data-h="4">`;
    drawing.preview.mockResolvedValueOnce({ html: `<svg>${group('oak-zone', 'z')}${group('oak-node', 'a')}</svg>`, meta: { title: '' } as never, problems: [] });
    const box = { x: 1, y: 2, w: 3, h: 4 };
    expect(await withDeps((deps) => deps.boxes(DOC, 'p2'))).toEqual({ a: box, z: box });
    expect(drawing.preview).toHaveBeenCalledWith('copy.json', JSON.stringify(DOC), 'p2', controller.signal, 'thumbnail');
  });

  it('has no places for a diagram that cannot be drawn, and stops when the person stops it', async () => {
    drawing.preview.mockRejectedValueOnce(new ApiError(422, 'roto'));
    expect(await withDeps((deps) => deps.boxes(DOC, undefined))).toEqual({});
    drawing.preview.mockRejectedValueOnce(new DOMException('', 'AbortError'));
    await expect(withDeps((deps) => deps.boxes(DOC, undefined))).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('checks a text also after the person stops it', async () => {
    drawing.validate.mockResolvedValue([]);
    controller.abort();
    expect(await withDeps((deps) => deps.validate('flow right\n', 'oak'))).toEqual([]);
    expect(drawing.validate).toHaveBeenCalledWith('flow right\n', 'oak');
  });

  it('looks at the page of the copy as a small image', async () => {
    exportLocally.mockResolvedValueOnce({ blob: new Blob(['x']) });
    expect(await withDeps(async (deps) => deps.look?.('flow right\n', 'p1'))).toEqual(picture);
    expect(exportLocally).toHaveBeenCalledWith({ file: 'd.oak', text: 'flow right\n', page: 'p1', format: 'png', options: { scale: 1 }, signal: controller.signal });
  });

  it('finds icons, technologies, brands and shapes with the files of the panel', async () => {
    stubFetch(({ url }) => (url.includes('brands.json') ? json({ vendors: ['cloud-sql'], brands: [['postgresql', 'PostgreSQL'], ['redis', 'Redis']] }) : new Response(null, { status: 404 })));
    const found = await withDeps((deps) => deps.find('base de datos'));
    expect(found).toContain('Íconos locales (icon): db, warehouse');
    expect(found).toContain('- si:postgresql  PostgreSQL');
    expect(found).toMatch(/^- gcp\.cloudsql /m);
    expect(found).toMatch(/Formas \(shape\):\n- \w/);
    expect(await withDeps((deps) => deps.find('zzqqxx'))).toMatch(/^Nada para "zzqqxx"\. Prueba con otra palabra \(español o inglés\)\.\n\nFormas \(shape\): \(ninguna\)$/);
  });
});
