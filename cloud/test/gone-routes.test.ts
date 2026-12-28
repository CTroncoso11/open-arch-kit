import { afterEach, describe, expect, it } from 'vitest';
import { LANG_COOKIE } from 'oak-format/engine/i18n/lang.js';
import type { CloudApp } from '../src/app.js';
import { FLOW, createDoc, guest, startApp } from './helpers.js';

let app: CloudApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const GONE: readonly [method: string, path: string][] = [
  ['POST', '/api/preview'],
  ['POST', '/api/convert'],
  ['POST', '/api/export'],
  ['GET', '/api/export/formats'],
  ['GET', '/api/vocab'],
  ['GET', '/api/sprite'],
  ['GET', '/api/icons?q=nest'],
  ['GET', '/api/icon-libs'],
  ['GET', '/api/icon-lib?lib=aws4&part=index'],
  ['GET', '/api/templates'],
  ['GET', '/api/starter?type=flow'],
  ['POST', '/api/assist'],
];

describe('routes of an editor from before the browser drew', () => {
  it.each([
    ['es', 'Hay una nueva versión. Recarga la página.'],
    ['en', 'There is a new version. Reload the page.'],
  ])('answer 410 and ask to reload, in %s', async (lang, error) => {
    const { url } = (app = await startApp({ mode: 'cloud' }));
    for (const [method, path] of GONE) {
      const res = await fetch(url + path, { method, headers: { cookie: `${LANG_COOKIE}=${lang}`, 'content-type': 'application/json' }, ...(method === 'POST' ? { body: JSON.stringify({ file: 'a.json', text: '{}' }) } : {}) });
      expect([path, res.status, await res.json()]).toEqual([path, 410, { error }]);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('also the SVG of a document, while its text is still served', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = await guest(app.url, 'Ana');
    const { id } = await createDoc(c);
    expect(await c.status('GET', `/api/cloud/docs/${id}/export?format=svg`)).toBe(410);
    expect(await c.json('GET', `/api/cloud/docs/${id}/export?format=json`)).toEqual(FLOW);
  });

  it('unknown routes are still a 404', async () => {
    app = await startApp({ mode: 'cloud' });
    for (const path of ['/api/files', '/api/previews', '/api/export/other']) expect((await fetch(app.url + path)).status).toBe(404);
    expect((await fetch(`${app.url}/api/discover-db`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status).toBe(404);
  });
});
