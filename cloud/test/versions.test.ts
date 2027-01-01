import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReplacedVersion, SavedVersion } from '../../src/cloud-api.js';
import type { CloudApp } from '../src/app.js';
import type { Limits } from '../src/config.js';
import { documents, versions } from '../src/db/schema.js';
import type { VersionSummary } from '../src/docs/versions.service.js';
import { newDocState, yjsSync } from '../src/sync/ydoc.js';
import { call, connectApp, openMcp, textOf } from './app-client.js';
import { createDoc, createTeam, fakeGoogle, FLOW, googleUser, guest, invite, join, startApp, type Client } from './helpers.js';

let app: CloudApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const GOOGLE = { mode: 'cloud', google: { clientId: 'id', clientSecret: 'secreto' }, fetch: fakeGoogle } as const;
const STATE_BYTES = newDocState(FLOW, 'json', 'Pedido').length;

async function start(limits: Partial<Limits> = {}): Promise<CloudApp> {
  app = await startApp({ ...GOOGLE, limits });
  return app;
}

const path = (id: string): string => `/api/cloud/docs/${id}/versions`;
const save = (c: Client, id: string, name: string): Promise<SavedVersion> => c.json<SavedVersion>('POST', path(id), { name }, 201);
const list = (c: Client, id: string): Promise<VersionSummary[]> => c.json<VersionSummary[]>('GET', path(id));
const names = async (c: Client, id: string): Promise<string[]> => (await list(c, id)).map((v) => v.name);

async function refusal(c: Client, id: string, status: number): Promise<string> {
  const { error } = await c.json<{ error: string }>('POST', path(id), { name: 'Otra' }, status);
  return error;
}

/** The answer of a full document to a save. */
const full = (c: Client, id: string, replace?: string[]): Promise<{ error: string; replaces: ReplacedVersion[] }> => c.json('POST', path(id), { name: 'Otra', ...(replace && { replace }) }, 409);

const draw = (server: CloudApp, id: string, title: string): Promise<void> => server.rooms.mutate(id, 'u', (doc) => yjsSync.setDoc(doc, { ...FLOW, title }));

/** Changes the document and saves it, once for each name. */
async function saveEach(server: CloudApp, c: Client, id: string, saved: readonly string[]): Promise<void> {
  for (const name of saved) {
    await draw(server, id, name);
    await save(c, id, name);
  }
}

async function shareToEdit(owner: Client, id: string, visitor: Client): Promise<void> {
  const { token } = await owner.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'edit' }, 201);
  await visitor.json('POST', `/api/cloud/links/${token}/open`);
}

describe('saving a version', () => {
  it('does not save again when nothing changed since the last one, and says which one it was', async () => {
    const server = await start();
    const ana = await googleUser(server.url, 'Ana');
    const { id } = await createDoc(ana);
    const first = await save(ana, id, 'Primera');
    expect(first).toEqual({ id: first.id });
    expect(await save(ana, id, 'Segunda')).toEqual({ id: first.id, same: 'Primera' });

    await draw(server, id, 'Un rato');
    await draw(server, id, String(FLOW.title));
    expect(await save(ana, id, 'Segunda')).toEqual({ id: first.id, same: 'Primera' });

    await draw(server, id, 'Cambiado');
    expect((await save(ana, id, 'Segunda')).same).toBeUndefined();
    expect(await names(ana, id)).toEqual(['Segunda', 'Primera']);
  });

  it('keeps the name a person gives to what an automatic version already has', async () => {
    const server = await start();
    const ana = await googleUser(server.url, 'Ana');
    const { id } = await createDoc(ana);
    await server.db.insert(versions).values({ id: 'auto', docId: id, name: 'Automática', auto: true, state: (await server.rooms.read(id)).state, userId: null });
    expect((await save(ana, id, 'Entrega')).same).toBeUndefined();
    expect(await names(ana, id)).toEqual(['Entrega', 'Automática']);
  });

  it('is limited by minute for each account, not for the others of the same address', async () => {
    const server = await start({ versionsPerMinute: 2 });
    const [ana, beto] = [await googleUser(server.url, 'Ana'), await googleUser(server.url, 'Beto')];
    const { id } = await createDoc(ana);
    const other = await createDoc(beto);
    await saveEach(server, ana, id, ['v1', 'v2']);
    expect(await refusal(ana, id, 429)).toContain('espera un minuto');
    await save(beto, other.id, 'v1');
  });
});

describe('the limits of the saved versions', () => {
  it('say which version goes when the document is full, and replace it only when the person agrees', async () => {
    const server = await start({ versionsPerDoc: 2 });
    const ana = await googleUser(server.url, 'Ana');
    const { id } = await createDoc(ana);
    await saveEach(server, ana, id, ['v1', 'v2']);
    expect((await save(ana, id, 'Lo mismo')).same).toBe('v2');
    await draw(server, id, 'v3');
    const { error, replaces } = await full(ana, id);
    expect(error).toContain('2 versiones');
    expect(replaces.map((v) => v.name)).toEqual(['v1']);
    await server.cleanup.run();
    expect(await names(ana, id)).toEqual(['v2', 'v1']);

    const [newest] = await list(ana, id);
    expect((await full(ana, id, [String(newest?.id)])).replaces).toEqual(replaces);
    await ana.json('POST', path(id), { name: 'v3', replace: replaces.map((v) => v.id) }, 201);
    expect(await names(ana, id)).toEqual(['v3', 'v2']);
  });

  it('bring a document with more than the maximum down to it', async () => {
    const server = await start({ versionsPerDoc: 4 });
    const ana = await googleUser(server.url, 'Ana');
    const { id } = await createDoc(ana);
    await saveEach(server, ana, id, ['v1', 'v2', 'v3', 'v4']);
    server.config.limits.versionsPerDoc = 2;
    await draw(server, id, 'v5');
    const { replaces } = await full(ana, id);
    expect(replaces.map((v) => v.name)).toEqual(['v1', 'v2', 'v3']);
    await ana.json('POST', path(id), { name: 'v5', replace: replaces.map((v) => v.id) }, 201);
    expect(await names(ana, id)).toEqual(['v5', 'v4']);
  });

  it('let an editor replace only the ones they saved', async () => {
    const server = await start({ versionsPerDoc: 2 });
    const [ana, beto] = [await googleUser(server.url, 'Ana'), await googleUser(server.url, 'Beto')];
    const { id } = await createDoc(ana);
    await shareToEdit(ana, id, beto);
    await saveEach(server, ana, id, ['De Ana']);
    await saveEach(server, beto, id, ['De Beto']);
    await draw(server, id, 'Otra');
    expect((await full(beto, id)).replaces.map((v) => v.name)).toEqual(['De Beto']);
    const own = (await list(ana, id)).find((v) => v.name === 'De Beto');
    expect(await ana.status('DELETE', `${path(id)}/${own?.id}`)).toBe(204);
    await save(ana, id, 'De Ana 2');
    await draw(server, id, 'Y otra');
    expect(await refusal(beto, id, 403)).toContain('pídele al dueño');
    expect(await names(ana, id)).toEqual(['De Ana 2', 'De Ana']);
  });

  it('delete nothing when the new one does not fit in the space', async () => {
    const server = await start({ versionsPerDoc: 1 });
    const ana = await googleUser(server.url, 'Ana');
    const { id } = await createDoc(ana);
    await save(ana, id, 'v1');
    await draw(server, id, 'v2');
    const { replaces } = await full(ana, id);
    server.config.limits.versionBytes = 1;
    expect(await ana.status('POST', path(id), { name: 'v2', replace: replaces.map((v) => v.id) })).toBe(403);
    expect(await names(ana, id)).toEqual(['v1']);
  });

  it('count the space of every document of the owner, but not the automatic versions', async () => {
    const server = await start({ versionBytes: STATE_BYTES * 5 });
    const ana = await googleUser(server.url, 'Ana');
    const [one, two] = [await createDoc(ana), await createDoc(ana)];
    const insert = (id: string, docId: string, auto: boolean, size: number) => server.db.insert(versions).values({ id, docId, name: id, auto, state: new Uint8Array(size), userId: null, createdAt: new Date(0) });
    await insert('auto', two.id, true, STATE_BYTES * 50);
    await save(ana, one.id, 'Cabe');
    await insert('grande', one.id, false, STATE_BYTES * 4);
    expect(await refusal(ana, two.id, 403)).toContain('de tu cuenta');

    const beto = await googleUser(server.url, 'Beto');
    await shareToEdit(ana, two.id, beto);
    expect(await refusal(beto, two.id, 403)).toContain('la cuenta del dueño');
    await save(beto, (await createDoc(beto)).id, 'En lo suyo');

    expect(await ana.status('DELETE', `/api/cloud/docs/${one.id}`)).toBe(204);
    await save(ana, two.id, 'Ya cabe');
  });

  it('leave the owner most of the space, whatever others save in a document that is open to them', async () => {
    const server = await start({ versionBytes: STATE_BYTES * 6 });
    const [ana, beto] = [await googleUser(server.url, 'Ana'), await googleUser(server.url, 'Beto')];
    const [open, own] = [await createDoc(ana), await createDoc(ana)];
    await shareToEdit(ana, open.id, beto);
    await save(beto, open.id, 'De Beto');
    await draw(server, open.id, 'Y otra');
    expect(await refusal(beto, open.id, 403)).toContain('otras personas');
    await save(ana, open.id, 'De Ana');
    await save(ana, own.id, 'En lo suyo');
  });

  it('give a guest less space than an account', async () => {
    app = await startApp({ mode: 'cloud', limits: { guestVersionBytes: STATE_BYTES / 2 } });
    const c = await guest(app.url, 'Ana');
    expect(await refusal(c, (await createDoc(c)).id, 403)).toContain('MB');
  });

  it('hold when many saves come together, also over several documents', async () => {
    const server = await start({ versionBytes: STATE_BYTES * 3.5 });
    const ana = await googleUser(server.url, 'Ana');
    const docs = await Promise.all(Array.from({ length: 8 }, () => createDoc(ana)));
    const statuses = await Promise.all(docs.map(({ id }) => ana.status('POST', path(id), { name: 'A la vez' })));
    const saved = await server.db.$count(versions);
    expect(statuses.filter((s) => s === 201)).toHaveLength(saved);
    expect(saved).toBeGreaterThan(0);
    expect(saved).toBeLessThanOrEqual(3);
    expect(statuses.filter((s) => s === 403)).toHaveLength(8 - saved);
  });
});

describe('deleting a version', () => {
  it('is for the owner, and for an editor only with the ones they saved', async () => {
    const server = await start();
    const [ana, beto, caro] = [await googleUser(server.url, 'Ana'), await googleUser(server.url, 'Beto'), await googleUser(server.url, 'Caro')];
    const { id } = await createDoc(ana);
    await shareToEdit(ana, id, beto);
    await saveEach(server, ana, id, ['De Ana']);
    await saveEach(server, beto, id, ['De Beto', 'De Beto 2']);
    const seen = await list(beto, id);
    expect(seen.map((v) => [v.name, v.removable])).toEqual([['De Beto 2', true], ['De Beto', true], ['De Ana', false]]);
    const [second, first, anas] = seen.map((v) => `${path(id)}/${v.id}`);

    expect(await beto.status('DELETE', String(anas))).toBe(403);
    expect(await caro.status('DELETE', String(anas))).toBe(404);
    expect(await beto.status('DELETE', String(second))).toBe(204);
    expect(await beto.status('DELETE', String(second))).toBe(404);
    expect(await ana.status('DELETE', String(first))).toBe(204);
    const other = await createDoc(ana);
    expect(await ana.status('DELETE', `${path(other.id)}/${seen[2]?.id}`)).toBe(404);
    expect(await names(ana, id)).toEqual(['De Ana']);
  });

  it('is not for who can only look', async () => {
    const server = await start();
    const [ana, beto] = [await googleUser(server.url, 'Ana'), await googleUser(server.url, 'Beto')];
    const { id } = await createDoc(ana);
    const { id: version } = await save(ana, id, 'v1');
    const { token } = await ana.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view' }, 201);
    await beto.json('POST', `/api/cloud/links/${token}/open`);
    expect((await list(beto, id)).map((v) => v.removable)).toEqual([false]);
    expect(await beto.status('DELETE', `${path(id)}/${version}`)).toBe(403);
  });

  it('is for an admin of the space where the document lives', async () => {
    const server = await start();
    const [ana, beto] = [await googleUser(server.url, 'Ana'), await googleUser(server.url, 'Beto')];
    const team = await createTeam(ana);
    await join(beto, await invite(ana, team.id));
    const { id } = await createDoc(beto, team.id);
    const { id: version } = await save(beto, id, 'v1');
    expect(await ana.status('DELETE', `${path(id)}/${version}`)).toBe(204);
  });
});

describe('an app over the internet', () => {
  it('learns that nothing changed, and why a version was refused', async () => {
    app = await startApp({ mode: 'cloud', limits: { versionsPerDoc: 1 } });
    const ana = await guest(app.url, 'Ana');
    const { id } = await createDoc(ana);
    const client = await openMcp(app.url, await connectApp(ana));
    try {
      const saveAs = (name: string) => call(client, 'cloud_save_version', { id, name });
      expect(JSON.parse(textOf(await saveAs('Primera')))).toMatchObject({ name: 'Primera', saved: true });
      const again = await saveAs('Segunda');
      expect(again.isError).toBeFalsy();
      expect(JSON.parse(textOf(again))).toMatchObject({ saved: false, sameAs: { name: 'Primera' } });
      await draw(app, id, 'Cambiado');
      const full = await saveAs('Segunda');
      expect(full.isError).toBe(true);
      expect(JSON.parse(textOf(full)).error.message).toMatch(/Versions panel/);
    } finally {
      await client.close();
    }
    expect(await app.db.select({ name: versions.name }).from(versions).innerJoin(documents, eq(documents.id, versions.docId))).toEqual([{ name: 'Primera' }]);
  });
});
