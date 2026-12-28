import { eq } from 'drizzle-orm';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONNECTOR_SITES, ConnectorLinkSchema, LinkContentSchema, type ConnectorLink } from '../../src/cloud-api.js';
import { cloudTexts } from '../../src/i18n/cloud.js';
import { linkViewTexts } from '../../src/i18n/link-view.js';
import type { CloudApp } from '../src/app.js';
import type { CloudOptions } from '../src/config.js';
import { documents, sessions, shareLinks, users } from '../src/db/schema.js';
import type { LinkSummary } from '../src/docs/links.service.js';
import type { JsonObject } from '../../src/sync/index.js';
import { yjsSync } from '../src/sync/ydoc.js';
import { Client, FLOW, createDoc, fakeGoogle, googleUser, guest, setCookies, startApp } from './helpers.js';

const VIEW_HTML =
  '<!doctype html><html><head><meta charset="utf-8"><!--oak:meta--></head><body><main></main><script type="module" src="/assets/view.js"></script></body></html>';
const INDEX_HTML = '<!doctype html><html><head><title>Panel</title></head><body></body></html>';
const VIEW_POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; connect-src 'self' data: blob:; worker-src 'self' blob:; base-uri 'none'; form-action 'none'";

let app: CloudApp | undefined;
let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'oak-connectors-'));
  await mkdir(join(dir, 'assets'), { recursive: true });
  await mkdir(join(dir, 'fonts'), { recursive: true });
  await writeFile(join(dir, 'view.html'), VIEW_HTML);
  await writeFile(join(dir, 'index.html'), INDEX_HTML);
  await writeFile(join(dir, 'assets', 'view.js'), 'console.log(1);');
  await writeFile(join(dir, 'fonts', 'oak.woff2'), 'font');
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  await rm(dir, { recursive: true, force: true });
});

const start = (opts: Partial<CloudOptions> = {}): Promise<CloudApp> =>
  startApp({ mode: 'cloud', webDir: dir, google: { clientId: 'id', clientSecret: 'secret' }, fetch: fakeGoogle, ...opts });

async function ownerWithDoc(title = 'Pedido'): Promise<{ owner: Client; id: string }> {
  if (!app) throw new Error('Falta la app.');
  const owner = await googleUser(app.url, 'Ana');
  const { id } = await owner.json<{ id: string }>('POST', '/api/cloud/docs', { title, format: 'json', content: FLOW }, 201);
  return { owner, id };
}

const connector = (c: Client, id: string, site: string): Promise<ConnectorLink> =>
  c.json<ConnectorLink>('PUT', `/api/cloud/docs/${id}/connector-link`, { site });

const contentUrl = (token: string): string => `${app?.url ?? ''}/api/cloud/links/${encodeURIComponent(token)}/content`;
const pageUrl = (token: string): string => `${app?.url ?? ''}/e/${encodeURIComponent(token)}`;

describe('the connector link', () => {
  it('makes one link for two sites and does not repeat a site', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const first = ConnectorLinkSchema.parse(await connector(owner, id, 'notion'));
    expect(first.url).toBe(`${app.url}/e/${first.token}`);
    const second = ConnectorLinkSchema.parse(await connector(owner, id, 'slack'));
    expect(second.token).toBe(first.token);
    expect(second.sites).toEqual(['notion', 'slack']);
    const again = ConnectorLinkSchema.parse(await connector(owner, id, 'notion'));
    expect(again.sites).toEqual(['notion', 'slack']);

    const links = await owner.json<LinkSummary[]>('GET', `/api/cloud/docs/${id}/links`);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ token: first.token, url: `${app.url}/e/${first.token}`, role: 'view', expiresAt: null, sites: ['notion', 'slack'] });

    const normal = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view' }, 201);
    const all = await owner.json<LinkSummary[]>('GET', `/api/cloud/docs/${id}/links`);
    expect(all.find((l) => l.token === normal.token)).toMatchObject({ url: `${app.url}/#/s/${normal.token}`, sites: null });
  });

  it('keeps one link and every site when ten calls run at once', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const calls = Array.from({ length: 10 }, (_, i) => CONNECTOR_SITES[i % CONNECTOR_SITES.length] ?? 'notion');
    const results = await Promise.all(calls.map((site) => connector(owner, id, site)));
    const token = results[0]?.token ?? '';
    expect(token).not.toBe('');
    expect(results.every((r) => r.token === token)).toBe(true);
    const links = await owner.json<LinkSummary[]>('GET', `/api/cloud/docs/${id}/links`);
    expect(links).toHaveLength(1);
    const sites = links[0]?.sites ?? [];
    expect([...sites].sort()).toEqual([...new Set(calls)].sort());
  });

  it('refuses non-managers, guests and unknown sites', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    expect(await owner.status('PUT', `/api/cloud/docs/${id}/connector-link`, { site: 'myspace' })).toBe(400);

    const beto = await googleUser(app.url, 'Beto');
    const edit = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'edit' }, 201);
    await beto.json('POST', `/api/cloud/links/${edit.token}/open`);
    const refused = await beto.send('PUT', `/api/cloud/docs/${id}/connector-link`, { site: 'notion' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: cloudTexts().docs.managerOnly });

    const ana = await guest(app.url, 'Ana');
    const { id: guestDoc } = await createDoc(ana);
    const guestRes = await ana.send('PUT', `/api/cloud/docs/${guestDoc}/connector-link`, { site: 'notion' });
    expect(guestRes.status).toBe(403);
    expect(await guestRes.json()).toEqual({ error: cloudTexts().docs.connectorNeedsAccount });
  });
});

describe('the content of a view link', () => {
  it('serves the .oak text with its headers and creates no cookie or user', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    const usersBefore = await app.db.select().from(users);
    const sessionsBefore = await app.db.select().from(sessions);
    const res = await fetch(contentUrl(token));
    expect(res.status).toBe(200);
    expect(setCookies(res)).toEqual([]);
    expect(res.headers.get('cache-control')).toBe('private, no-cache');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('etag')).toMatch(/^W\/".+"$/);
    const content = LinkContentSchema.parse(await res.json());
    expect(content.title).toBe('Pedido');
    expect(content.text).toMatch(/^flow/m);
    expect(await app.db.select().from(users)).toHaveLength(usersBefore.length);
    expect(await app.db.select().from(sessions)).toHaveLength(sessionsBefore.length);
  });

  it('answers 404 for comment, edit and unknown links', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    for (const role of ['comment', 'edit']) {
      const { token } = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role }, 201);
      expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(404);
    }
    expect(await fetch(contentUrl('nada')).then((r) => r.status)).toBe(404);
  });

  it('answers 410 for an expired link, on the content and on the page', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    await app.db.update(shareLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(shareLinks.token, token));
    expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(410);
    const page = await fetch(pageUrl(token));
    expect(page.status).toBe(410);
    expect(await page.text()).toContain(`<title>${linkViewTexts().gone}</title>`);
  });

  it('answers 404 as soon as the link is revoked', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(200);
    expect(await owner.status('DELETE', `/api/cloud/docs/${id}/links/${token}`)).toBe(204);
    expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(404);
    expect(await fetch(pageUrl(token)).then((r) => r.status)).toBe(404);
  });

  it('answers 304 without reading the document and then 200 after a rename', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    const first = await fetch(contentUrl(token));
    expect(first.status).toBe(200);
    const etag = first.headers.get('etag') ?? '';
    expect(etag).toMatch(/^W\/".+"$/);
    expect(LinkContentSchema.parse(await first.json()).title).toBe('Pedido');

    const read = vi.spyOn(app.rooms, 'read');
    const cached = await fetch(contentUrl(token), { headers: { 'if-none-match': etag } });
    expect(cached.status).toBe(304);
    expect(await cached.text()).toBe('');
    expect(read).not.toHaveBeenCalled();

    await owner.json('PATCH', `/api/cloud/docs/${id}`, { title: 'Renombrado' });
    const changed = await fetch(contentUrl(token), { headers: { 'if-none-match': etag } });
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(etag);
    expect(LinkContentSchema.parse(await changed.json())).toMatchObject({ title: 'Renombrado' });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('never answers 304 for an edit made right after another one, stored or compacted', async () => {
    app = await start({ compactEvery: 2 });
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    /** Someone keeps the document open, so its room does not write the last edit time. */
    await app.rooms.open(id);
    let etag = '';
    for (const label of ['Uno', 'Dos', 'Tres', 'Cuatro']) {
      await app.rooms.mutate(id, 'u', (ydoc) => yjsSync.setDoc(ydoc, { ...FLOW, nodes: [{ id: 'a', label }], edges: [] }));
      await app.rooms.open(id);
      const res = await fetch(contentUrl(token), { headers: { 'if-none-match': etag } });
      expect([label, res.status]).toEqual([label, 200]);
      expect(LinkContentSchema.parse(await res.json()).text).toContain(label);
      etag = res.headers.get('etag') ?? '';
      expect(await fetch(contentUrl(token), { headers: { 'if-none-match': `"otro", ${etag}` } }).then((r) => r.status)).toBe(304);
    }
  });

  it('leaves the comments and the names of their authors out', async () => {
    app = await start();
    const commented: JsonObject = { ...FLOW, comments: [{ id: 'c1', x: 1, y: 2, by: 'Beatriz', at: '2026-01-01', text: 'secreto' }] };
    const pages: JsonObject = { type: 'pages', pages: ['p1', 'p2'].map((page) => ({ id: page, name: page, diagram: commented })) };
    const owner = await googleUser(app.url, 'Ana');
    for (const content of [commented, pages]) {
      const { id } = await owner.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Pedido', format: 'json', content }, 201);
      const { token } = await connector(owner, id, 'notion');
      const { text } = LinkContentSchema.parse(await (await fetch(contentUrl(token))).json());
      expect(text).toContain('Procesar');
      expect(text).not.toMatch(/secreto|Beatriz|comment/);
    }
  });

  it('lets a sandboxed frame read why there is no diagram', async () => {
    app = await start({ limits: { linkViewsPerMinute: 1 } });
    for (const status of [404, 429]) {
      const res = await fetch(contentUrl('nada'), { headers: { origin: 'null' } });
      expect(res.status).toBe(status);
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('etag')).toBeNull();
    }
  });

  it('answers 404 when its document expired', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    await app.db.update(documents).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(documents.id, id));
    expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(404);
    expect(await fetch(pageUrl(token)).then((r) => r.status)).toBe(404);
  });

  it('answers 404 when the document is gone', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    expect(await owner.status('DELETE', `/api/cloud/docs/${id}`)).toBe(204);
    expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(404);
  });
});

describe('the page that shows a diagram', () => {
  it('escapes the title and fills the meta tags', async () => {
    app = await start();
    const title = '"><script>alert(1)</script>';
    const { owner, id } = await ownerWithDoc(title);
    const { token } = await connector(owner, id, 'notion');
    const res = await fetch(pageUrl(token));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<!--oak:meta-->');
    expect(html).toContain('<title>&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;</title>');
    expect(html).toContain('<meta property="og:title" content="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;">');
    expect(html).toContain('<meta property="og:site_name" content="Oak">');
    expect(html).toContain('<meta property="og:type" content="website">');
    expect(html).toContain(`<meta name="description" content="${linkViewTexts().description}">`);
    expect(html).toContain(`<meta property="og:description" content="${linkViewTexts().description}">`);
    expect(html).toContain(`<meta property="og:image" content="${new URL('/share-card.png', pageUrl(token)).href}">`);
    expect(html).toContain('<meta name="twitter:card" content="summary">');
  });

  it('has its own policy without frame-ancestors while the panel keeps it', async () => {
    app = await start();
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    const page = await fetch(pageUrl(token));
    expect(page.status).toBe(200);
    expect(page.headers.get('cache-control')).toBe('no-store');
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    expect(page.headers.get('x-robots-tag')).toBe('noindex');
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    expect(page.headers.get('content-security-policy')).toBe(VIEW_POLICY);
    expect(page.headers.get('content-security-policy')).not.toContain('frame-ancestors');
    expect(setCookies(page)).toEqual([]);

    const panel = await fetch(`${app.url}/`);
    expect(panel.status).toBe(200);
    expect(panel.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");

    for (const path of ['/view.html', '/view.html/', '//view.html', '/assets/..%2fview.html']) {
      expect([path, await (await fetch(`${app.url}${path}`)).text()]).not.toEqual([path, VIEW_HTML]);
    }
    expect(await fetch(`${app.url}/view.html`).then((r) => r.status)).toBe(404);
    for (const path of ['/assets/view.js', '/fonts/oak.woff2']) {
      const res = await fetch(`${app.url}${path}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('access-control-allow-origin')).toBe('*');
    }
  });

  it('answers 404 with the gone title for a missing link and 503 without a build', async () => {
    app = await start();
    const missing = await fetch(pageUrl('nada'));
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain(`<title>${linkViewTexts().gone}</title>`);

    await app.close();
    const empty = join(dir, 'empty');
    await mkdir(empty);
    app = await start({ webDir: empty });
    const res = await fetch(pageUrl('nada'));
    expect(res.status).toBe(503);
    expect(await res.text()).toBe(cloudTexts().http.noPanelBuild);
  });

  it('limits the content and the page together', async () => {
    app = await start({ limits: { linkViewsPerMinute: 2 } });
    const { owner, id } = await ownerWithDoc();
    const { token } = await connector(owner, id, 'notion');
    expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(200);
    expect(await fetch(pageUrl(token)).then((r) => r.status)).toBe(200);
    expect(await fetch(contentUrl(token)).then((r) => r.status)).toBe(429);
    const page = await fetch(pageUrl(token));
    expect(page.status).toBe(429);
    expect(page.headers.get('content-security-policy')).toBe(VIEW_POLICY);
    expect(await page.text()).toContain(`<title>${linkViewTexts().busy}</title>`);
  });

  it('counts each visitor behind the proxy apart', async () => {
    app = await start({ limits: { linkViewsPerMinute: 1 }, trustProxy: 1 });
    const visit = (ip: string): Promise<number> => fetch(pageUrl('nada'), { headers: { 'x-forwarded-for': ip } }).then((r) => r.status);
    expect([await visit('203.0.113.1'), await visit('203.0.113.1'), await visit('203.0.113.2')]).toEqual([404, 429, 404]);
  });

  it('answers 404 for a token that no database text can hold', async () => {
    app = await start();
    expect(await fetch(pageUrl('\0')).then((r) => r.status)).toBe(404);
    expect(await fetch(contentUrl('\0')).then((r) => r.status)).toBe(404);
  });
});
