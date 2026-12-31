import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { PACKAGE_KEY_HEADER, PackageVersionSchema, type PackageLevel, type PackageVersion } from '../../src/cloud-api.js';
import type { CloudApp } from '../src/app.js';
import { packageFavourites, packages } from '../src/db/schema.js';
import { PackagesService } from '../src/packages/packages.service.js';
import { Client, createTeam, googleUser, guest, invite, join } from './helpers.js';
import { API, at, author, idOf, names, open, page, publish, publishBody, startCloud } from './packages-helpers.js';

let app: CloudApp;
beforeEach(async () => {
  app = await startCloud({ packageReportsToHide: 100 });
});
afterEach(() => app.close());

/** Every way to a package that is not only for its author. */
const WAYS: [string, string, unknown?][] = [
  ['GET', ''],
  ['GET', '/versions'],
  ['GET', '/versions/1'],
  ['POST', '/use'],
  ['POST', '/like'],
  ['DELETE', '/like'],
  ['PUT', '/favourite'],
  ['DELETE', '/favourite'],
  ['POST', '/reports', { reason: 'spam' }],
];

const withKey = (key?: string): Record<string, string> => (key === undefined ? {} : { [PACKAGE_KEY_HEADER]: key });
const KEY = /^[\w-]{43}$/;
const keyOf = async (c: Client, name: string): Promise<string> => (await open(c, name)).package.linkKey ?? '';
const status = async (c: Client, name: string, key?: string): Promise<number> => (await c.send('GET', at(name), undefined, withKey(key))).status;

let copies = 0;
/** What each way answers, and last the one of a new package made from it. */
async function answers(c: Client, name: string, owner: string, key?: string): Promise<number[]> {
  const out: number[] = [];
  for (const [method, path, body] of WAYS) out.push((await c.send(method, at(name, path), body, withKey(key))).status);
  out.push((await c.send('POST', `${API}/packages`, publishBody(`${owner}/copy-${copies++}`, { basedOn: name, ...(key === undefined ? {} : { basedOnKey: key }) }))).status);
  return out;
}

const OPEN = [200, 200, 200, 200, 200, 200, 200, 200, 201, 201];
const SHUT = OPEN.map(() => 404);
/** Without an account a package is read and used, and the rest asks for one. */
const READ_BY_GUEST = [200, 200, 200, 200, 403, 403, 403, 403, 403, 403];
const SHUT_TO_GUEST = [404, 404, 404, 404, 403, 403, 403, 403, 403, 403];
const asNobody = (statuses: number[]): number[] => statuses.map((status) => (status === 403 ? 401 : status));

it('opens each level, in every way, to who it is for', async () => {
  const ana = await author(app, 'ana', 'acme');
  const member = await author(app, 'beto');
  const other = await author(app, 'carla');
  const gus = await guest(app.url, 'Gus');
  const nobody = new Client(app.url);
  const team = await createTeam(ana);
  await join(member, await invite(ana, team.id));
  const levels: PackageLevel[] = ['private', 'team', 'link', 'public'];
  for (const level of levels) await publish(ana, `acme/in-${level}`, { level, ...(level === 'team' ? { teamId: team.id } : {}) });

  const table: Record<PackageLevel, [member: number[], other: number[], guest: number[]]> = {
    private: [SHUT, SHUT, SHUT_TO_GUEST],
    team: [OPEN, SHUT, SHUT_TO_GUEST],
    link: [SHUT, SHUT, SHUT_TO_GUEST],
    public: [OPEN, OPEN, READ_BY_GUEST],
  };
  for (const level of levels) {
    const name = `acme/in-${level}`;
    const [byMember, byOther, byGuest] = table[level];
    expect(await answers(ana, name, 'acme'), `author, ${level}`).toEqual(OPEN);
    expect(await answers(member, name, 'beto'), `member, ${level}`).toEqual(byMember);
    expect(await answers(other, name, 'carla'), `other, ${level}`).toEqual(byOther);
    expect(await answers(gus, name, 'gus'), `guest, ${level}`).toEqual(byGuest);
    expect(await answers(nobody, name, 'nobody'), `nobody, ${level}`).toEqual(asNobody(byGuest));
  }
});

it('opens a package with a link, in every way, to who has its key and to nobody else', async () => {
  const ana = await author(app, 'ana', 'acme');
  const other = await author(app, 'carla');
  const gus = await guest(app.url, 'Gus');
  const nobody = new Client(app.url);
  await publish(ana, 'acme/linked', { level: 'link' });
  await publish(ana, 'acme/twin', { level: 'link' });
  const key = await keyOf(ana, 'acme/linked');
  expect(key).toMatch(KEY);
  for (const wrong of ['', 'x', key.slice(0, -1), `${key}a`, key.toUpperCase(), await keyOf(ana, 'acme/twin'), '\u00e9'.repeat(43)]) {
    expect(await answers(other, 'acme/linked', 'carla', wrong), wrong).toEqual(SHUT);
  }
  expect(await answers(gus, 'acme/linked', 'gus', 'x')).toEqual(SHUT_TO_GUEST);
  expect(await answers(other, 'acme/linked', 'carla', key)).toEqual(OPEN);
  expect(await answers(gus, 'acme/linked', 'gus', key)).toEqual(READ_BY_GUEST);
  expect(await answers(nobody, 'acme/linked', 'nobody', key)).toEqual(asNobody(READ_BY_GUEST));
  // The address is not a way in: it would end up in the logs of proxies.
  expect(await nobody.status('GET', at('acme/linked', `?key=${key}`))).toBe(404);
  // The key of a link opens no other level.
  await app.db.update(packages).set({ level: 'private' }).where(eq(packages.name, 'linked'));
  expect(await answers(other, 'acme/linked', 'carla', key)).toEqual(SHUT);
});

it('says the same of a package without its key as of one that is not there', async () => {
  const ana = await author(app, 'ana', 'acme');
  const other = await author(app, 'carla');
  await publish(ana, 'acme/linked', { level: 'link', license: 'all-rights-reserved' });
  const said = async (name: string): Promise<string[]> => {
    const out: string[] = [];
    for (const [method, path, body] of [...WAYS, ['POST', '/key'], ['PATCH', '', { level: 'public' }], ['DELETE', '']] as typeof WAYS) {
      const res = await other.send(method, at(name, path), body, withKey('wrong'));
      out.push(`${method} ${path} ${res.status} ${await res.text()} ${res.headers.get('cache-control')}`);
    }
    const res = await other.send('POST', `${API}/packages`, publishBody('carla/copy', { basedOn: name, basedOnKey: 'wrong' }));
    return [...out, `${res.status} ${(await res.text()).replaceAll(name, 'X')}`];
  };
  const missing = await said('acme/nothing');
  expect(await said('acme/linked')).toEqual(missing);
  expect(missing.every((answer) => answer.includes('404'))).toBe(true);
  expect(missing[0]).toContain('no-store');
});

it('tells the key to its author, and to nobody who did not have it', async () => {
  const ana = await author(app, 'ana', 'acme');
  const other = await googleUser(app.url, 'carla');
  const rita = await googleUser(app.url, 'rita');
  app.config.reviewers.add(await idOf(rita));
  for (const level of ['private', 'link', 'public'] as const) await publish(ana, `acme/in-${level}`, { level });
  const key = await keyOf(ana, 'acme/in-link');
  for (const level of ['private', 'public']) expect((await open(ana, `acme/in-${level}`)).package.linkKey).toBeUndefined();
  const seen = await other.send('GET', at('acme/in-link'), undefined, withKey(key));
  expect(seen.status).toBe(200);
  expect(await seen.text()).not.toContain(key);
  await other.send('POST', at('acme/in-link', '/reports'), { reason: 'spam' }, withKey(key));
  await rita.json('PUT', at('acme/in-link', '/favourite'));
  for (const path of [at('acme/in-link'), at('acme/in-link', '/versions'), `${API}/packages-review`, `${API}/packages`, `${API}/packages?list=favourites`]) {
    expect(await (await rita.send('GET', path)).text(), path).not.toContain(key);
  }
});

it('lets a reviewer open and decide about a reported package without its key, and no longer after', async () => {
  const ana = await author(app, 'ana', 'acme');
  const other = await googleUser(app.url, 'carla');
  const rita = await googleUser(app.url, 'rita');
  app.config.reviewers.add(await idOf(rita));
  await publish(ana, 'acme/linked', { level: 'link' });
  const team = await createTeam(ana);
  await publish(ana, 'acme/for-team', { level: 'team', teamId: team.id });
  const key = await keyOf(ana, 'acme/linked');
  expect(await status(rita, 'acme/linked')).toBe(404);
  await other.send('POST', at('acme/linked', '/reports'), { reason: 'spam' }, withKey(key));
  await ana.json('POST', at('acme/for-team', '/reports'), { reason: 'spam' }, 201);
  for (const name of ['acme/linked', 'acme/for-team']) {
    const decide = (decision: string): Promise<unknown> => rita.json('POST', `${API}/packages-review/${name}`, { decision });
    expect(await status(rita, name)).toBe(200);
    expect(await decide('hide')).toMatchObject({ hidden: true });
    expect(await status(other, name, key)).toBe(404);
    expect(await decide('leave')).toMatchObject({ hidden: false, reports: [] });
    expect(await status(rita, name)).toBe(404);
  }
  expect(await status(other, 'acme/linked', key)).toBe(200);
});

it('makes the key with the level, keeps it while the level stays, and forgets it with the level', async () => {
  const ana = await author(app, 'ana', 'acme');
  const nobody = new Client(app.url);
  const setLevel = async (level: PackageLevel): Promise<PackageVersion> => PackageVersionSchema.parse(await ana.json('PATCH', at('acme/brand'), { level }));
  await publish(ana, 'acme/brand', { level: 'private' });
  const first = (await setLevel('link')).package.linkKey;
  expect(first).toMatch(KEY);
  expect((await setLevel('link')).package.linkKey).toBe(first);
  expect((await publish(ana, 'acme/brand', { version: 2, level: 'link' })).package.linkKey).toBe(first);
  expect(await status(nobody, 'acme/brand', first)).toBe(200);
  expect((await setLevel('private')).package.linkKey).toBeUndefined();
  expect(await app.db.select({ linkKey: packages.linkKey }).from(packages)).toEqual([{ linkKey: null }]);
  const again = (await publish(ana, 'acme/brand', { version: 3, level: 'link' })).package.linkKey;
  expect(again).toMatch(KEY);
  expect(again).not.toBe(first);
  expect(await status(nobody, 'acme/brand', first)).toBe(404);
  await publish(ana, 'acme/brand', { version: 4, level: 'public' });
  expect(await app.db.select({ linkKey: packages.linkKey }).from(packages)).toEqual([{ linkKey: null }]);
});

it('ends the old link when its author makes another key, that only the author can', async () => {
  const ana = await author(app, 'ana', 'acme');
  const other = await googleUser(app.url, 'carla');
  await publish(ana, 'acme/linked', { level: 'link' });
  await publish(ana, 'acme/open');
  const old = await keyOf(ana, 'acme/linked');
  expect((await other.send('POST', at('acme/linked', '/key'), undefined, withKey(old))).status).toBe(404);
  expect(await new Client(app.url).status('POST', at('acme/linked', '/key'))).toBe(401);
  expect(await ana.status('POST', at('acme/open', '/key'))).toBe(400);
  const next = PackageVersionSchema.parse(await ana.json('POST', at('acme/linked', '/key'))).package.linkKey;
  expect(next).toMatch(KEY);
  expect(next).not.toBe(old);
  expect([await status(other, 'acme/linked', old), await status(other, 'acme/linked', next)]).toEqual([404, 200]);
});

it('opens a favourite without the link while the key that it was kept with is good', async () => {
  const ana = await author(app, 'ana', 'acme');
  const other = await googleUser(app.url, 'carla');
  await publish(ana, 'acme/linked', { level: 'link', title: 'Look' });
  const keep = async (key?: string): Promise<number> => (await other.send('PUT', at('acme/linked', '/favourite'), undefined, withKey(key))).status;
  const listed = async (): Promise<unknown> => (await page(other, 'list=favourites')).items;
  const old = await keyOf(ana, 'acme/linked');
  expect(await keep()).toBe(404);
  expect(await keep(old)).toBe(200);
  expect(await listed()).toMatchObject([{ title: 'Look', available: true, linkKey: old }]);
  expect(names(await page(other, 'q=linked'))).toEqual([]);
  // What the panel asks for a copy that a file has: the newest version, without a key.
  await publish(ana, 'acme/linked', { version: 2, level: 'link', title: 'Look' });
  expect(await open(other, 'acme/linked')).toMatchObject({ version: 2, package: { favourite: true, linkKey: old } });

  const next = PackageVersionSchema.parse(await ana.json('POST', at('acme/linked', '/key'))).package.linkKey;
  expect(await status(other, 'acme/linked')).toBe(404);
  const [gone] = (await page(other, 'list=favourites')).items;
  expect(gone).toMatchObject({ title: '', available: false });
  expect(JSON.stringify(gone)).not.toContain(next);
  // With the new link it shows as not kept, and keeping it again mends it.
  const seen = PackageVersionSchema.parse(await (await other.send('GET', at('acme/linked'), undefined, withKey(next))).json());
  expect(seen.package.favourite).toBe(false);
  expect(await keep(next)).toBe(200);
  expect(await status(other, 'acme/linked')).toBe(200);
  expect(await app.db.select().from(packageFavourites)).toHaveLength(1);
  expect(await other.status('DELETE', at('acme/linked', '/favourite'))).toBe(200);
  expect(await status(other, 'acme/linked')).toBe(404);
});

it('gives a key at startup to the packages that were of a link before there was one', async () => {
  const ana = await author(app, 'ana', 'acme');
  for (const name of ['one', 'two', 'gone']) await publish(ana, `acme/${name}`, { level: 'link' });
  await publish(ana, 'acme/open');
  await ana.json('DELETE', at('acme/gone'), undefined, 204);
  const kept = await keyOf(ana, 'acme/one');
  await app.db.update(packages).set({ linkKey: null }).where(eq(packages.name, 'two'));
  expect(await status(new Client(app.url), 'acme/two')).toBe(404);
  const { access } = app.cleanup as unknown as { access: ConstructorParameters<typeof PackagesService>[2] };
  for (let round = 0; round < 2; round++) await new PackagesService(app.db, app.config, access).onModuleInit();
  const keys = Object.fromEntries((await app.db.select({ name: packages.name, linkKey: packages.linkKey }).from(packages)).map(({ name, linkKey }) => [name, linkKey]));
  expect(keys).toEqual({ one: kept, two: expect.stringMatching(KEY) as unknown, gone: null, open: null });
});
