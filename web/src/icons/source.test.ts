// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IconLibMeta, IconManifest } from '../../../src/model/index.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { ApiError, panelDataUrl, resetPanelDataCache } from '../api/client';
import { json, stubFetch } from '../test/setup-dom';
import { httpIconSource } from './source';

beforeEach(() => {
  resetPanelDataCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const META: IconLibMeta = {
  id: 'aws4',
  label: 'AWS',
  status: 'ready',
  count: 1,
  shards: 1,
  categories: ['Compute'],
  version: 'abc123',
  skipped: 0,
  licence: { holder: 'AWS', terms: 'terms', url: 'https://example.test', source: 'src', sourceLicence: 'lic', trademark: 'tm' },
};
const MANIFEST: IconManifest = { libs: [META] };

describe('httpIconSource', () => {
  it('reads the manifest, index and shard static files', async () => {
    const calls = stubFetch((call) => {
      if (call.url === panelDataUrl('icon-libs/manifest.json')) return json(MANIFEST);
      if (call.url === panelDataUrl('icon-libs/aws4/index.json')) {
        return json({ lib: 'aws4', version: 'abc123', rows: [['lambda', 'Lambda', 0, 0, 'compute']] });
      }
      if (call.url === panelDataUrl('icon-libs/aws4/0.json')) {
        return json({ lib: 'aws4', shard: 0, icons: { lambda: { vb: '0 0 24 24', body: '<path d="M0 0"/>' } } });
      }
      return json({ error: 'No existe' }, 404);
    });

    await expect(httpIconSource.manifest()).resolves.toEqual(MANIFEST);
    const index = await httpIconSource.index(META);
    expect(index.rows[0]?.[0]).toBe('lambda');
    const bodies = await httpIconSource.shard(META, 0);
    expect(bodies.icons.lambda?.vb).toBe('0 0 24 24');
    expect(calls.map((call) => call.url)).toEqual([
      panelDataUrl('icon-libs/manifest.json'),
      panelDataUrl('icon-libs/aws4/index.json'),
      panelDataUrl('icon-libs/aws4/0.json'),
    ]);
  });

  it('reports a new version when a library file is gone', async () => {
    stubFetch(() => new Response('', { status: 404 }));
    await expect(httpIconSource.index(META)).rejects.toThrow(panelTexts().preview.newVersion);
  });

  it('surfaces server failures as ApiError', async () => {
    stubFetch(() => json({ error: 'Biblioteca desconocida' }, 500));
    const failed = httpIconSource.index(META);
    await expect(failed).rejects.toBeInstanceOf(ApiError);
    await expect(failed).rejects.toMatchObject({ status: 500, message: 'Biblioteca desconocida' });
  });

  it('rejects payloads that do not match the core schema', async () => {
    stubFetch(() => json({ libs: 'not-a-list' }));
    await expect(httpIconSource.manifest()).rejects.toThrow();
  });
});
