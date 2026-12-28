// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PreviewMeta } from './schemas';
import { json, notFound, stubFetch } from '../test/setup-dom';
import { ApiError, panelDataUrl, resetPanelDataCache } from './client';
import { createFromTemplate, listTemplates, templatePreview, type Template } from './templates';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

const previewMock = vi.hoisted(() =>
  vi.fn<(file: string, text: string, page?: string, signal?: AbortSignal, use?: 'canvas' | 'thumbnail') => Promise<{ html: string; meta: PreviewMeta | undefined }>>(),
);

vi.mock('../drawing/index', () => ({ drawing: { preview: previewMock, convert: vi.fn(), sheet: vi.fn(), start: vi.fn() } }));

const FLOW: Template = { id: 'aprobacion', title: 'Aprobación', description: 'Flujo de aprobación', type: 'flow', format: 'oak', content: 'flow\n' };

beforeEach(() => {
  previewMock.mockReset();
  resetPanelDataCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('listTemplates', () => {
  it('parses the list of the page language and skips invalid entries', async () => {
    const calls = stubFetch(() => json([FLOW, { id: 'x' }, { ...FLOW, id: 'otro', format: 'yaml' }]));
    expect(await listTemplates()).toEqual([FLOW]);
    expect(calls.map((call) => call.url)).toEqual([panelDataUrl('templates/es.json')]);

    resetPanelDataCache();
    document.documentElement.lang = 'en';
    const english = stubFetch(() => json([FLOW]));
    expect(await listTemplates()).toEqual([FLOW]);
    expect(english.map((call) => call.url)).toEqual([panelDataUrl('templates/en.json')]);
    document.documentElement.lang = '';
  });

  it('reports a new version when the data file is gone', async () => {
    stubFetch(() => notFound());
    await expect(listTemplates()).rejects.toThrow(panelTexts().preview.newVersion);
  });

  it('returns [] when the body is not a list', async () => {
    stubFetch(() => json({ templates: [] }));
    expect(await listTemplates()).toEqual([]);
  });

  it('throws ApiError on a server error', async () => {
    stubFetch(() => json({ error: 'falló' }, 500));
    await expect(listTemplates()).rejects.toMatchObject({ status: 500, message: 'falló' });
  });
});

describe('createFromTemplate', () => {
  it('posts the name and the template id and returns the path', async () => {
    const calls = stubFetch(() => json({ path: 'plan.oak' }, 201));
    expect(await createFromTemplate('plan', 'aprobacion')).toBe('plan.oak');
    expect(calls).toEqual([{ url: '/api/new', method: 'POST', body: { name: 'plan', template: 'aprobacion' } }]);
  });

  it('passes the server message on conflict', async () => {
    stubFetch(() => json({ error: 'Ya existe plan.oak.' }, 409));
    const err: unknown = await createFromTemplate('plan', 'aprobacion').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, message: 'Ya existe plan.oak.' });
  });

  it('rejects an invalid answer', async () => {
    stubFetch(() => json({ ok: true }, 201));
    await expect(createFromTemplate('plan', 'aprobacion')).rejects.toThrow();
  });
});

describe('templatePreview', () => {
  it('renders the content under a file named after the template', async () => {
    previewMock.mockResolvedValue({ html: '<html>ok</html>', meta: undefined });
    expect(await templatePreview(FLOW)).toBe('<html>ok</html>');
    expect(previewMock).toHaveBeenCalledWith('aprobacion.oak', 'flow\n', undefined, undefined, 'thumbnail');
  });

  it('leaves out the web-font links, so a dozen thumbnails do not fetch the fonts a dozen times', async () => {
    const fonts =
      '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
      '<link href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap" rel="stylesheet">';
    previewMock.mockResolvedValue({ html: `<html><head>${fonts}<style>.a{}</style></head><body>ok</body></html>`, meta: undefined });
    expect(await templatePreview(FLOW)).toBe('<html><head><style>.a{}</style></head><body>ok</body></html>');
  });
});
