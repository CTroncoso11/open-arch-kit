import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from '../../src/sync/index.js';
import type { CloudApp } from '../src/app.js';
import { DAY_MS } from '../src/config.js';
import { documents, sessions, shareLinks } from '../src/db/schema.js';
import type { DocSummary } from '../src/docs/docs.service.js';
import type { LinkSummary } from '../src/docs/links.service.js';
import type { VersionSummary } from '../src/docs/versions.service.js';
import { yjsSync } from '../src/sync/ydoc.js';
import { Client, FLOW, startApp } from './helpers.js';

let app: CloudApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function guest(base: string, name: string): Promise<Client> {
  const c = new Client(base);
  await c.json('POST', '/api/cloud/auth/guest', { name });
  return c;
}

const createDoc = (c: Client, title = 'Pedido', content: JsonObject = FLOW): Promise<{ id: string }> =>
  c.json<{ id: string }>('POST', '/api/cloud/docs', { title, format: 'json', content }, 201);

const contentOf = async (c: Client, id: string): Promise<JsonObject> => c.json<JsonObject>('GET', `/api/cloud/docs/${id}/export?format=json`);

describe('documents (cloud)', () => {
  it('CRUD with owner and strangers', async () => {
    app = await startApp({ mode: 'cloud' });
    const owner = await guest(app.url, 'Ana');
    const stranger = await guest(app.url, 'Beto');
    expect(await new Client(app.url).status('GET', '/api/cloud/docs')).toBe(401);
    expect(await owner.status('POST', '/api/cloud/docs', { title: 'x', format: 'svg', content: {} })).toBe(400);
    expect(await owner.status('POST', '/api/cloud/docs', { title: 'x', format: 'json', content: [] })).toBe(400);

    const { id } = await createDoc(owner);
    const doc = await owner.json<DocSummary>('GET', `/api/cloud/docs/${id}`);
    expect(doc).toMatchObject({ id, title: 'Pedido', format: 'json', kind: 'flow', role: 'owner' });
    const expires = new Date(doc.expiresAt ?? 0).getTime() - Date.now();
    expect(expires).toBeGreaterThan(6.9 * DAY_MS);
    expect(expires).toBeLessThanOrEqual(7 * DAY_MS);

    expect(await owner.json<DocSummary[]>('GET', '/api/cloud/docs')).toHaveLength(1);
    expect(await stranger.json<DocSummary[]>('GET', '/api/cloud/docs')).toEqual([]);
    expect(await stranger.status('GET', `/api/cloud/docs/${id}`)).toBe(404);
    expect(await stranger.status('PATCH', `/api/cloud/docs/${id}`, { title: 'Mío' })).toBe(404);

    expect(await owner.json<DocSummary>('PATCH', `/api/cloud/docs/${id}`, { title: 'Pedido v2' })).toMatchObject({ title: 'Pedido v2' });
    expect(await contentOf(owner, id)).toEqual(FLOW);

    expect(await stranger.status('DELETE', `/api/cloud/docs/${id}`)).toBe(404);
    expect(await owner.status('DELETE', `/api/cloud/docs/${id}`)).toBe(204);
    expect(await owner.status('GET', `/api/cloud/docs/${id}`)).toBe(404);
  });

  it('exports json and oak', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = await guest(app.url, 'Ana');
    const { id } = await createDoc(c, 'Mi pedido');
    const json = await c.send('GET', `/api/cloud/docs/${id}/export?format=json`);
    expect(json.headers.get('content-disposition')).toBe('attachment; filename="mi-pedido.json"');
    expect(await json.text()).toBe(JSON.stringify(FLOW, null, 2) + '\n');
    const oak = await c.send('GET', `/api/cloud/docs/${id}/export?format=oak`);
    expect(await oak.text()).toMatch(/^flow/m);
    expect(await c.status('GET', `/api/cloud/docs/${id}/export?format=png`)).toBe(400);
  });

  it('links grant roles to the session that opens them', async () => {
    app = await startApp({ mode: 'cloud', publicUrl: 'https://diagramas.example.com' });
    const owner = await guest(app.url, 'Ana');
    const { id } = await createDoc(owner);
    const link = await owner.json<{ token: string; url: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view' }, 201);
    expect(link.url).toBe(`https://diagramas.example.com/#/s/${link.token}`);

    const visitor = new Client(app.url);
    expect(await visitor.json('POST', `/api/cloud/links/${link.token}/open`)).toEqual({ docId: id, role: 'view' });
    expect(visitor.cookie).toMatch(/oak_session=/);
    expect(await visitor.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'view' });
    expect(await visitor.json<DocSummary[]>('GET', '/api/cloud/docs')).toMatchObject([{ id, role: 'view' }]);
    expect(await visitor.status('PATCH', `/api/cloud/docs/${id}`, { title: 'x' })).toBe(403);
    expect(await visitor.status('POST', `/api/cloud/docs/${id}/versions`, { name: 'x' })).toBe(403);
    expect(await visitor.status('POST', `/api/cloud/docs/${id}/links`, { role: 'edit' })).toBe(403);

    const edit = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'edit', expiresInDays: 2 }, 201);
    expect(await visitor.json('POST', `/api/cloud/links/${edit.token}/open`)).toEqual({ docId: id, role: 'edit' });
    expect(await visitor.json('POST', `/api/cloud/links/${link.token}/open`)).toEqual({ docId: id, role: 'edit' });
    expect(await visitor.status('PATCH', `/api/cloud/docs/${id}`, { title: 'Compartido' })).toBe(200);
    expect(await owner.json('POST', `/api/cloud/links/${link.token}/open`)).toEqual({ docId: id, role: 'owner' });

    const links = await owner.json<LinkSummary[]>('GET', `/api/cloud/docs/${id}/links`);
    expect(links.map((l) => l.role).sort()).toEqual(['edit', 'view']);
    expect(await owner.status('DELETE', `/api/cloud/docs/${id}/links/${link.token}`)).toBe(204);
    expect(await new Client(app.url).status('POST', `/api/cloud/links/${link.token}/open`)).toBe(404);

    await app.db.update(shareLinks).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(shareLinks.token, edit.token));
    expect(await new Client(app.url).status('POST', `/api/cloud/links/${edit.token}/open`)).toBe(410);
  });

  it('the hourly cleanup deletes expired guest documents and sessions', async () => {
    app = await startApp({ mode: 'cloud' });
    const c = await guest(app.url, 'Ana');
    const { id } = await createDoc(c);
    await c.json('POST', `/api/cloud/docs/${id}/versions`, { name: 'v1' }, 201);
    expect(await app.cleanup.run()).toEqual({ documents: 0, sessions: 0, versions: 0, guests: 0 });
    expect(await app.cleanup.run(new Date(Date.now() + 8 * DAY_MS))).toEqual({ documents: 1, sessions: 1, versions: 0, guests: 1 });
    expect(await app.db.select().from(documents)).toEqual([]);
    expect(await app.db.select().from(sessions)).toEqual([]);
    expect(await c.status('GET', '/api/cloud/docs')).toBe(401);
  });
});

describe('documents (local)', () => {
  it('everyone sees and edits every document', async () => {
    app = await startApp({ mode: 'local' });
    const ana = new Client(app.url);
    await ana.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
    const beto = new Client(app.url);
    await beto.json('POST', '/api/cloud/auth/local', { name: 'Beto' });
    const { id } = await createDoc(ana);
    expect((await ana.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).expiresAt).toBeNull();
    expect(await beto.json<DocSummary[]>('GET', '/api/cloud/docs')).toMatchObject([{ id, role: 'edit' }]);
    expect(await beto.status('PATCH', `/api/cloud/docs/${id}`, { title: 'De Beto' })).toBe(200);
    expect(await beto.status('POST', `/api/cloud/docs/${id}/links`, { role: 'view' })).toBe(201);
    expect(await beto.status('DELETE', `/api/cloud/docs/${id}`)).toBe(204);
  });
});

describe('versions', () => {
  it('saves, lists and reads a version', async () => {
    app = await startApp({ mode: 'local' });
    const c = new Client(app.url);
    const me = await c.json<{ id: string }>('POST', '/api/cloud/auth/local', { name: 'Ana' });
    const { id } = await createDoc(c);
    const v1 = await c.json<{ id: string }>('POST', `/api/cloud/docs/${id}/versions`, { name: 'Primera' }, 201);

    const changed: JsonObject = { ...FLOW, title: 'Cambiado', nodes: [{ id: 'a', label: 'Solo uno' }], edges: [] };
    await app.rooms.mutate(id, me.id, (doc) => yjsSync.setDoc(doc, changed));
    expect(await contentOf(c, id)).toEqual(changed);

    const list = await c.json<VersionSummary[]>('GET', `/api/cloud/docs/${id}/versions`);
    expect(list).toMatchObject([{ id: v1.id, name: 'Primera', auto: false, author: 'Ana' }]);
    expect(await c.json('GET', `/api/cloud/docs/${id}/versions/${v1.id}`)).toEqual({ content: FLOW });
    expect(await c.status('GET', `/api/cloud/docs/${id}/versions/nada`)).toBe(404);
  });

  it('takes automatic versions while the document changes', async () => {
    app = await startApp({ mode: 'local', autoVersionMs: 0 });
    const c = new Client(app.url);
    await c.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
    const { id } = await createDoc(c);
    await c.json('PATCH', `/api/cloud/docs/${id}`, { title: 'Otro' });
    const list = await c.json<VersionSummary[]>('GET', `/api/cloud/docs/${id}/versions`);
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((v) => v.auto && v.author === null)).toBe(true);
  });
});
