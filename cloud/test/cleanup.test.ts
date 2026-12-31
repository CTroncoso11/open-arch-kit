import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { TokensService } from '../src/auth/tokens.service.js';
import { DAY_MS } from '../src/config.js';
import { apiTokens, users, versions } from '../src/db/schema.js';
import { KEEP_AUTO_VERSIONS } from '../src/docs/cleanup.service.js';
import type { VersionSummary } from '../src/docs/versions.service.js';
import { newId } from '../src/ids.js';
import { yjsSync } from '../src/sync/ydoc.js';
import { Client, closeCode, FLOW, joinRoom, startApp, until } from './helpers.js';

let app: CloudApp | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const HOUR_MS = 60 * 60 * 1000;

async function withDoc(mode: 'local' | 'cloud'): Promise<{ c: Client; id: string }> {
  if (!app) throw new Error('Falta la app.');
  const c = new Client(app.url);
  if (mode === 'local') await c.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
  else await c.json('POST', '/api/cloud/auth/guest', { name: 'Ana' });
  const { id } = await c.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Pedido', format: 'json', content: FLOW }, 201);
  return { c, id };
}

describe('versions', () => {
  it('are listed newest first, a page at a time', async () => {
    app = await startApp({ mode: 'local' });
    const { c, id } = await withDoc('local');
    for (const name of ['v1', 'v2', 'v3', 'v4', 'v5']) {
      await app.rooms.mutate(id, 'u', (doc) => yjsSync.setDoc(doc, { ...FLOW, title: name }));
      await c.json('POST', `/api/cloud/docs/${id}/versions`, { name }, 201);
    }
    const path = `/api/cloud/docs/${id}/versions`;
    const first = await c.json<VersionSummary[]>('GET', `${path}?limit=2`);
    expect(first.map((v) => v.name)).toEqual(['v5', 'v4']);
    const second = await c.json<VersionSummary[]>('GET', `${path}?limit=2&before=${first[1]?.id}`);
    expect(second.map((v) => v.name)).toEqual(['v3', 'v2']);
    const last = await c.json<VersionSummary[]>('GET', `${path}?limit=2&before=${second[1]?.id}`);
    expect(last.map((v) => v.name)).toEqual(['v1']);
    expect(await c.json<VersionSummary[]>('GET', path)).toHaveLength(5);
    expect(await c.status('GET', `${path}?limit=0`)).toBe(400);
    expect(await c.json('GET', `${path}/${last[0]?.id}`)).toEqual({ content: { ...FLOW, title: 'v1' } });
  });

  it('keeps a change that comes while the document leaves the memory', async () => {
    app = await startApp({ mode: 'local' });
    const { id } = await withDoc('local');
    const { rooms } = app;
    const rename = (title: string): Promise<void> => rooms.mutate(id, 'u', (doc) => yjsSync.setDoc(doc, { ...FLOW, title }));
    const room = await rooms.open(id);
    const finish = room.finish.bind(room);
    let leave = (): void => undefined;
    const held = new Promise<void>((resolve) => (leave = resolve));
    let isLeaving = false;
    room.finish = async () => {
      await finish();
      isLeaving = true;
      await held;
    };
    await rename('first');
    await until(() => isLeaving);
    const second = rename('second');
    leave();
    await second;
    expect((await rooms.read(id)).content.title).toBe('second');
    await until(() => rooms.openRooms === 0);
    expect((await rooms.read(id)).content.title).toBe('second');
  });

  it('cleanup keeps manual versions and the newest automatic ones, then one automatic version per day', async () => {
    app = await startApp({ mode: 'local' });
    const { id } = await withDoc('local');
    const now = Date.parse('2026-12-17T12:00:00Z');
    const autos = Array.from({ length: 80 }, (_, i) => ({ id: `a${String(i).padStart(2, '0')}`, createdAt: new Date(now - i * HOUR_MS) }));
    const state = new Uint8Array([0, 0]);
    for (const a of autos) await app.db.insert(versions).values({ id: a.id, docId: id, name: a.id, auto: true, state, userId: null, createdAt: a.createdAt });
    await app.db.insert(versions).values({ id: 'manual', docId: id, name: 'Entrega', auto: false, state, userId: null, createdAt: new Date(now - 10 * DAY_MS) });

    const day = (d: Date): string => d.toISOString().slice(0, 10);
    const expected = autos.filter((a, i) => i < KEEP_AUTO_VERSIONS || !autos.slice(0, i).some((newer) => day(newer.createdAt) === day(a.createdAt)));
    const out = await app.cleanup.run();
    expect(out.versions).toBe(autos.length - expected.length);
    const left = await app.db.select({ id: versions.id }).from(versions).where(eq(versions.docId, id));
    expect(left.map((v) => v.id).sort()).toEqual([...expected.map((a) => a.id), 'manual'].sort());
    expect((await app.cleanup.run()).versions).toBe(0);
  });
});

describe('cleanup', () => {
  it('closes the open room of an expired guest document', async () => {
    app = await startApp({ mode: 'cloud' });
    const { c, id } = await withDoc('cloud');
    const ws = new WebSocket(`${app.url.replace(/^http/, 'ws')}/sync/${id}`, { headers: { cookie: c.cookie } });
    await new Promise((ok) => ws.on('open', ok));
    await until(() => app?.rooms.openRooms === 1);
    const closed = new Promise<number>((ok) => ws.on('close', (code) => ok(code)));
    expect(await app.cleanup.run(new Date(Date.now() + 8 * DAY_MS))).toMatchObject({ documents: 1, sessions: 1, guests: 1 });
    expect(await closed).toBe(1000);
    expect(app.rooms.openRooms).toBe(0);
  });
});

describe('personal tokens', () => {
  it('note when they were used at most once a minute', async () => {
    app = await startApp({ mode: 'local' });
    const tokens = new TokensService(app.db, app.config);
    const userId = newId();
    await app.db.insert(users).values({ id: userId, kind: 'local', name: 'Ana' });
    const [{ id, token } = { id: '', token: '' }] = await tokens.create(userId, ['CI']);
    const lastUsed = async (): Promise<number | undefined> => (await app?.db.select({ at: apiTokens.lastUsedAt }).from(apiTokens).where(eq(apiTokens.id, id)))?.[0]?.at?.getTime();
    const t0 = new Date('2026-12-17T12:00:00Z');
    expect(await tokens.owner(token, t0)).toMatchObject({ id, user: { id: userId } });
    expect(await lastUsed()).toBe(t0.getTime());
    await tokens.owner(token, new Date(t0.getTime() + 30_000));
    expect(await lastUsed()).toBe(t0.getTime());
    await tokens.owner(token, new Date(t0.getTime() + 61_000));
    expect(await lastUsed()).toBe(t0.getTime() + 61_000);
    expect(await tokens.owner('oak_otro')).toBeUndefined();
  });
});

it('what a pass could not close because the database failed is closed by the next one', async () => {
  app = await startApp({ mode: 'cloud' });
  const { c, id } = await withDoc('cloud');
  const socket = await joinRoom(app.url, id, { cookie: c.cookie });
  if (typeof socket === 'string') throw new Error(socket);
  const closed = closeCode(socket);
  const later = new Date(Date.now() + 8 * DAY_MS);
  const evict = vi.spyOn(app.rooms, 'evict').mockRejectedValueOnce(new Error('the database does not answer'));
  await expect(app.cleanup.enforce(later)).rejects.toThrow('does not answer');
  expect(socket.readyState).toBe(socket.OPEN);
  expect(await app.cleanup.enforce(new Date(later.getTime() + 60_000))).toBeGreaterThan(0);
  expect(await closed).toBe(1000);
  evict.mockRestore();
});

it('a scheduled pass that fails does not throw, and two at once do not skip anything', async () => {
  app = await startApp({ mode: 'cloud' });
  await withDoc('cloud');
  const evict = vi.spyOn(app.rooms, 'evict').mockRejectedValue(new Error('the database does not answer'));
  await expect(app.cleanup.minutely()).resolves.toBeUndefined();
  evict.mockRestore();
  const later = new Date(Date.now() + 8 * DAY_MS);
  const passes = await Promise.all([app.cleanup.enforce(later), app.cleanup.enforce(later)]);
  expect(passes[0]).toBeGreaterThan(0);
  expect(passes[1]).toBe(0);
});
