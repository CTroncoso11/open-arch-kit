import { and, eq } from 'drizzle-orm';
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
    const out = await app.cleanup.run(new Date(now));
    expect(out.versions).toBe(autos.length - expected.length);
    const left = await app.db.select({ id: versions.id }).from(versions).where(eq(versions.docId, id));
    expect(left.map((v) => v.id).sort()).toEqual([...expected.map((a) => a.id), 'manual'].sort());
    expect((await app.cleanup.run(new Date(now))).versions).toBe(0);
  });

  describe('thinned by their age', () => {
    /** A Thursday. 90 days before is Friday 2 October 2026, and 365 days before is 31 December 2025. */
    const NOW = new Date('2026-12-31T12:00:00Z');
    /** The newest 48, that stay whatever happens to the others: all of today. */
    const newest = Array.from({ length: KEEP_AUTO_VERSIONS }, (_, i) => new Date(NOW.getTime() - i * 60_000).toISOString());
    const put = async (docId: string, dates: readonly string[], auto = true): Promise<void> => {
      if (!app) throw new Error('No app.');
      const state = new Uint8Array([0, 0]);
      for (const date of dates) await app.db.insert(versions).values({ id: newId(), docId, name: date, auto, state, userId: null, createdAt: new Date(date) });
    };
    const left = async (docId: string, auto = true): Promise<string[]> =>
      ((await app?.db.select({ name: versions.name }).from(versions).where(and(eq(versions.docId, docId), eq(versions.auto, auto)))) ?? []).map(({ name }) => name).sort();
    const thinned = async (dates: readonly string[], now = NOW): Promise<string[]> => {
      app = await startApp({ mode: 'local' });
      const { id } = await withDoc('local');
      await put(id, [...newest, ...dates]);
      const { versions: deleted } = await app.cleanup.run(now);
      const stay = await left(id);
      expect(deleted).toBe(newest.length + dates.length - stay.length);
      expect((await app.cleanup.run(now)).versions).toBe(0);
      expect(stay.filter((date) => newest.includes(date))).toHaveLength(KEEP_AUTO_VERSIONS);
      return stay.filter((date) => !newest.includes(date));
    };

    it('to the last of each day up to 90 days, and of each week after', async () => {
      const daily = ['2026-10-02T12:00:00.000Z', '2026-10-03T09:00:00.000Z', '2026-10-03T23:59:59.999Z', '2026-10-04T00:00:00.000Z', '2026-12-30T08:00:00.000Z'];
      const weekly = [
        // Monday to Sunday, in UTC.
        '2026-09-14T00:00:00.000Z',
        '2026-09-17T10:00:00.000Z',
        '2026-09-20T23:59:59.999Z',
        '2026-09-21T00:00:00.000Z',
        // One millisecond past the border, in the week and on the day of the first daily one.
        '2026-10-01T10:00:00.000Z',
        '2026-10-02T11:59:59.999Z',
      ];
      expect(await thinned([...daily, ...weekly])).toEqual([
        '2026-09-20T23:59:59.999Z',
        '2026-09-21T00:00:00.000Z',
        '2026-10-02T11:59:59.999Z',
        '2026-10-02T12:00:00.000Z',
        '2026-10-03T23:59:59.999Z',
        '2026-10-04T00:00:00.000Z',
        '2026-12-30T08:00:00.000Z',
      ]);
    });

    it('to the last of each month after 365 days', async () => {
      const weekly = ['2025-12-31T12:00:00.000Z', '2026-01-12T10:00:00.000Z', '2026-01-20T10:00:00.000Z'];
      const monthly = ['2024-02-29T23:00:00.000Z', '2024-03-01T00:00:00.000Z', '2025-11-01T00:00:00.000Z', '2025-11-12T10:00:00.000Z', '2025-11-30T23:59:59.999Z', '2025-12-02T10:00:00.000Z', '2025-12-31T11:59:59.999Z'];
      expect(await thinned([...weekly, ...monthly])).toEqual([
        '2024-02-29T23:00:00.000Z',
        '2024-03-01T00:00:00.000Z',
        '2025-11-30T23:59:59.999Z',
        '2025-12-31T11:59:59.999Z',
        '2025-12-31T12:00:00.000Z',
        '2026-01-12T10:00:00.000Z',
        '2026-01-20T10:00:00.000Z',
      ]);
    });

    it('and keep the end of a month that is inside a week, which is what stays of it a year later', async () => {
      const dates = ['2026-07-28T10:00:00.000Z', '2026-07-31T10:00:00.000Z', '2026-08-01T10:00:00.000Z', '2026-08-02T10:00:00.000Z', '2026-08-31T10:00:00.000Z'];
      const kept = ['2026-07-31T10:00:00.000Z', '2026-08-02T10:00:00.000Z', '2026-08-31T10:00:00.000Z'];
      expect(await thinned(dates)).toEqual(kept);
      const later = new Date('2027-12-31T12:00:00Z');
      await app?.cleanup.run(later);
      const ids = await app?.db.select({ docId: versions.docId }).from(versions).limit(1);
      const stay = await left(ids?.[0]?.docId ?? '');
      expect(stay.filter((date) => date < '2026-12')).toEqual(['2026-07-31T10:00:00.000Z', '2026-08-31T10:00:00.000Z']);
    });

    it('never touching what a person saved, the 48 newest of a quiet document, nor another document', async () => {
      app = await startApp({ mode: 'local' });
      const { id: quiet } = await withDoc('local');
      const { id: busy } = await withDoc('local');
      const old = Array.from({ length: 60 }, (_, i) => new Date(Date.parse('2023-05-10T00:00:00Z') + i * 60_000).toISOString());
      const byHand = ['2023-05-10T00:00:01.000Z', '2023-05-10T00:00:02.000Z', '2026-09-15T00:00:00.000Z', '2026-09-16T00:00:00.000Z'];
      await put(quiet, old.slice(0, KEEP_AUTO_VERSIONS));
      await put(busy, old);
      for (const id of [quiet, busy]) await put(id, byHand, false);
      expect((await app.cleanup.run(NOW)).versions).toBe(12);
      expect(await left(quiet)).toEqual(old.slice(0, KEEP_AUTO_VERSIONS));
      expect(await left(busy)).toEqual(old.slice(12));
      for (const id of [quiet, busy]) expect(await left(id, false)).toEqual(byHand);
    });

    it('all of them in one run, also when they are more than one batch', async () => {
      app = await startApp({ mode: 'local' });
      const { id } = await withDoc('local');
      const minutes = Array.from({ length: 1100 }, (_, i) => new Date(Date.parse('2024-05-10T00:00:00Z') + i * 60_000));
      await app.db.insert(versions).values(minutes.map((createdAt, i) => ({ id: `m${i}`, docId: id, name: createdAt.toISOString(), auto: true, state: new Uint8Array([0, 0]), userId: null, createdAt })));
      expect((await app.cleanup.run(NOW)).versions).toBe(1100 - KEEP_AUTO_VERSIONS);
      expect(await left(id)).toEqual(minutes.slice(-KEEP_AUTO_VERSIONS).map((date) => date.toISOString()));
    });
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
