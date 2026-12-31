import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { packageHash, readPack } from 'oak-format/engine/model/four/pack.js';
import { PackageLikesSchema, PackageOwnerSchema, PackageVersionRowSchema, type PackageLevel, type PackageVersion } from '../../src/cloud-api.js';
import type { CloudApp } from '../src/app.js';
import { DAY_MS } from '../src/config.js';
import { packageLikes, packageOwners, packageUses, packageVersions, packages, users } from '../src/db/schema.js';
import { deleteAccounts, signAnonymous } from '../src/packages/account.js';
import { Client, createTeam, googleUser, guest, invite, join, startApp } from './helpers.js';
import { API, age, at, author, idOf, names, open, packText, page, publish, publishBody, publishStatus, startCloud, type Publishing } from './packages-helpers.js';

let app: CloudApp;
beforeEach(async () => {
  app = await startCloud();
});
afterEach(() => app.close());

const anybody = (): Client => new Client(app.url);

describe('the owner name', () => {
  const choose = (c: Client, owner: string): Promise<number> => c.status('PUT', `${API}/packages-owner`, { owner });

  it('is chosen once, by somebody with an account, and is not a brand', async () => {
    const gus = await guest(app.url, 'Gus');
    const ana = await googleUser(app.url, 'ana');
    const beto = await googleUser(app.url, 'beto');
    expect(await anybody().status('GET', `${API}/packages-owner`)).toBe(401);
    expect(await gus.status('GET', `${API}/packages-owner`)).toBe(403);
    expect(await choose(gus, 'gus')).toBe(403);
    expect(await ana.json('GET', `${API}/packages-owner`)).toEqual({ owner: null });
    expect(PackageOwnerSchema.parse(await ana.json('PUT', `${API}/packages-owner`, { owner: 'acme' }))).toEqual({ owner: 'acme' });
    expect(await ana.json('GET', `${API}/packages-owner`)).toEqual({ owner: 'acme' });
    expect(await choose(ana, 'other')).toBe(409);
    expect(await choose(beto, 'acme')).toBe(409);
    for (const bad of ['oak', 'openarchkit', 'microsoft', 'aws-official', 'x', 'Beto', '__proto__', 'a/b']) expect(await choose(beto, bad), bad).toBe(400);
    expect(await choose(beto, 'constructor')).toBe(200);
  });

  it('goes to only one of two accounts at once, and only one of two names to an account', async () => {
    const ana = await googleUser(app.url, 'ana');
    const beto = await googleUser(app.url, 'beto');
    expect((await Promise.all([choose(ana, 'same'), choose(beto, 'same')])).sort()).toEqual([200, 409]);
    const carla = await googleUser(app.url, 'carla');
    expect((await Promise.all([choose(carla, 'one'), choose(carla, 'two')])).sort()).toEqual([200, 409]);
  });
});

describe('publishing', () => {
  it('keeps each version as it was, with the next number and the name of the account', async () => {
    const ana = await author(app, 'ana', 'acme');
    const first = await publish(ana, 'acme/brand', { title: 'Brand Kit', author: 'Ana', description: ' Brand look ', notes: 'first' });
    expect(first).toMatchObject({ version: 1, latest: 1, notes: 'first', basedOn: null, hidden: null });
    expect(first.package).toMatchObject({ owner: 'acme', name: 'brand', title: 'Brand Kit', description: 'Brand look', author: 'Ana', license: 'MIT', level: 'public', kinds: ['styles'], likes: 0, uses: 0, mine: true, official: false, available: true });

    const second = await publish(ana, 'acme/brand', { version: 2, title: 'Brand Kit 2', lines: ['value company "Acme"', 'template api [tech: nestjs]'] });
    expect(second).toMatchObject({ version: 2, latest: 2, package: { title: 'Brand Kit 2', author: 'acme', kinds: ['styles', 'templates'], version: 2 } });
    expect(await anybody().json('GET', at('acme/brand', '/versions/1'))).toMatchObject({ version: 1, latest: 2, text: first.text });
    const versions = PackageVersionRowSchema.array().parse(await anybody().json('GET', at('acme/brand', '/versions')));
    expect(versions.map(({ version }) => version)).toEqual([2, 1]);
    for (const missing of ['3', '0', '-1', '1e1', 'x', '99999999999']) expect(await anybody().status('GET', at('acme/brand', `/versions/${missing}`)), missing).toBe(404);
  });

  it('gives back a text that the engine reads, with its true fingerprint', async () => {
    const ana = await author(app, 'ana', 'acme');
    const { text } = await publish(ana, 'acme/brand', { hash: 'f'.repeat(64) });
    const read = readPack(text);
    if ('errors' in read) throw new Error(read.errors.join('\n'));
    expect(read.pack.name).toBe('acme/brand');
    expect(read.pack.copy).toMatchObject({ version: 1, title: 'brand', author: 'acme', license: 'MIT', hash: packageHash(read.pack.copy) });
  });

  it('refuses what is not a package of the account, or not the next version', async () => {
    expect(await publishStatus(await guest(app.url, 'Gus'), 'acme/brand')).toBe(403);
    expect(await publishStatus(anybody(), 'acme/brand')).toBe(401);
    expect(await publishStatus(await googleUser(app.url, 'new'), 'acme/brand')).toBe(400);
    const ana = await author(app, 'ana', 'acme');
    expect(await publishStatus(ana, 'other/brand')).toBe(400);
    expect(await publishStatus(ana, 'acme/aws')).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { version: 2 })).toBe(409);
    expect(await publishStatus(ana, 'acme/brand', { license: null })).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { license: 'WTFPL' })).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { lines: [] })).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { title: 'x'.repeat(201) })).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { description: 'x'.repeat(501) })).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { notes: 'a\0b' })).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { level: 'team' })).toBe(400);
    expect(await publishStatus(ana, 'acme/brand', { level: 'team', teamId: 'nope' })).toBe(404);
    expect(await publishStatus(ana, 'acme/brand', { basedOn: 'not a name' })).toBe(404);
    expect(await ana.status('POST', `${API}/packages`, { ...publishBody('acme/brand'), rights: false })).toBe(400);
    expect(await ana.status('POST', `${API}/packages`, { ...publishBody('acme/brand'), text: 'web -> api' })).toBe(400);
    expect(names(await page(ana, 'list=mine'))).toEqual([]);
    expect((await publish(ana, 'acme/aws-icons')).version).toBe(1);
    expect(await publishStatus(ana, 'acme/aws-icons')).toBe(409);
  });

  it('answers a hostile text soon, and in few words', async () => {
    const ana = await author(app, 'ana', 'acme');
    const fill = (line: (i: number) => string): string[] => Array.from({ length: Math.floor(250_000 / (line(9999).length + 3)) }, (_, i) => line(i));
    const hostile: Record<string, string> = {
      unknownWords: packText('acme/brand', { lines: fill(() => 'a') }),
      unknownFields: packText('acme/brand', { lines: [`template t [${fill((i) => `k${i}: 1`).join(', ')}]`] }),
      chainOfStyles: packText('acme/brand', { lines: fill((i) => `style .s${i} [class: s${i + 1}]`) }),
      nested: packText('acme/brand', { lines: [`template t [a: ${'['.repeat(120_000)}`] }),
      quotes: packText('acme/brand', { lines: fill(() => 'value v "') }),
      icon: packText('acme/brand', { lines: [`icon a ${JSON.stringify('<svg '.repeat(5000))}`] }),
      script: packText('acme/brand', { lines: [`icon a ${JSON.stringify('<svg viewBox="0 0 1 1"><script>alert(1)</script></svg>')}`] }),
    };
    for (const [name, text] of Object.entries(hostile)) {
      const from = performance.now();
      const res = await ana.send('POST', `${API}/packages`, { ...publishBody('acme/brand'), text });
      const body = await res.text();
      expect([res.status, body.length < 2000, performance.now() - from < 5000], `${name}: ${body.slice(0, 200)}`).toEqual([400, true, true]);
    }
    const big = { ...publishBody('acme/brand'), text: packText('acme/brand', { lines: [`value v "${'é'.repeat(140_000)}"`] }) };
    expect(await ana.status('POST', `${API}/packages`, big)).toBe(400);
  });

  it('does not sign with the email of the account', async () => {
    const ana = await author(app, 'ana', 'acme');
    await app.db.update(users).set({ name: 'ana@example.com', email: 'ana@example.com' }).where(eq(users.id, await idOf(ana)));
    const published = JSON.stringify([await publish(ana, 'acme/one'), await publish(ana, 'acme/two', { author: 'Ana@Example.com' }), await page(anybody())]);
    expect(published).not.toMatch(/example\.com/i);
    expect(published).not.toContain(await idOf(ana));
  });

  it('keeps the credit of the package it was made from, when its licence lets it', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await author(app, 'beto');
    await publish(ana, 'acme/open');
    await publish(ana, 'acme/closed', { license: 'all-rights-reserved' });
    expect(await publishStatus(beto, 'beto/copy', { basedOn: 'acme/closed' })).toBe(400);
    expect((await publish(beto, 'beto/copy', { basedOn: 'acme/open' })).basedOn).toBe('acme/open');
    expect((await publish(beto, 'beto/copy', { version: 2 })).basedOn).toBe('acme/open');
    expect((await publish(ana, 'acme/mine', { basedOn: 'acme/closed' })).basedOn).toBe('acme/closed');
  });

  it('takes no credit of a package that is not there or that the author cannot see, and says the same of both', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await author(app, 'beto');
    await publish(ana, 'acme/secret', { level: 'private', license: 'all-rights-reserved' });
    const refusal = async (basedOn: string): Promise<[number, string]> => {
      const res = await beto.send('POST', `${API}/packages`, publishBody('beto/copy', { basedOn }));
      return [res.status, (await res.text()).replaceAll(basedOn, 'X')];
    };
    const missing = await refusal('nobody/nothing');
    expect(missing[0]).toBe(404);
    expect(await refusal('acme/secret')).toEqual(missing);
    expect((await publish(ana, 'acme/mine', { basedOn: 'acme/secret' })).basedOn).toBe('acme/secret');
  });

  it('keeps the credit in the next versions when the base goes away', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await author(app, 'beto');
    await publish(ana, 'acme/open');
    await publish(beto, 'beto/copy', { basedOn: 'acme/open' });
    expect(await ana.status('DELETE', at('acme/open'))).toBeLessThan(300);
    expect((await publish(beto, 'beto/copy', { version: 2, basedOn: 'acme/open' })).basedOn).toBe('acme/open');
    expect((await publish(beto, 'beto/copy', { version: 3 })).basedOn).toBe('acme/open');
    expect(await publishStatus(beto, 'beto/other', { basedOn: 'acme/open' })).toBe(404);
  });

  it('has a limit of new packages in a day, also at once, and of versions', async () => {
    const ana = await author(app, 'ana', 'acme');
    await age(app, ana, 1);
    const atOnce = await Promise.all(['one', 'two', 'three', 'four', 'five'].map((name) => publishStatus(ana, `acme/${name}`)));
    expect(atOnce.sort()).toEqual([201, 201, 201, 403, 403]);
    const [kept = ''] = names(await page(ana, 'list=mine'));
    expect((await publish(ana, kept, { version: 2 })).version).toBe(2);
    await ana.json('DELETE', at(kept), undefined, 204);
    expect(await publishStatus(ana, 'acme/six')).toBe(403);
    await age(app, ana, 8);
    for (let i = 3; i < 20; i++) await publish(ana, `acme/more-${i}`);
    expect(await publishStatus(ana, 'acme/last')).toBe(403);
    await app.db.update(packages).set({ createdAt: new Date(Date.now() - 2 * DAY_MS) });
    expect(await publishStatus(ana, 'acme/last')).toBe(201);
    await app.db.update(packages).set({ latestVersion: 100 }).where(eq(packages.name, 'last'));
    expect(await publishStatus(ana, 'acme/last', { version: 101 })).toBe(409);
  });

  it('gives a number to only one of two versions at once', async () => {
    const ana = await author(app, 'ana', 'acme');
    expect((await Promise.all([publishStatus(ana, 'acme/brand'), publishStatus(ana, 'acme/brand')])).sort()).toEqual([201, 409]);
    expect((await Promise.all([publishStatus(ana, 'acme/brand', { version: 2, notes: 'a' }), publishStatus(ana, 'acme/brand', { version: 2, notes: 'b' })])).sort()).toEqual([201, 409]);
    expect(await open(ana, 'acme/brand')).toMatchObject({ version: 2, latest: 2 });
  });

  it('takes a package away with its texts, and its name is not used again', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await author(app, 'beto');
    await publish(ana, 'acme/brand', { title: 'Secret' });
    await beto.json('PUT', at('acme/brand', '/favourite'));
    expect(await beto.status('DELETE', at('acme/brand'))).toBe(404);
    expect(await ana.status('DELETE', at('acme/brand'))).toBe(204);
    expect(await ana.status('DELETE', at('acme/brand'))).toBe(404);
    expect(await ana.status('GET', at('acme/brand'))).toBe(404);
    expect(await app.db.select().from(packageVersions)).toEqual([]);
    expect(await publishStatus(ana, 'acme/brand')).toBe(409);
    expect((await page(beto, 'list=favourites')).items).toMatchObject([{ owner: 'acme', name: 'brand', title: '', available: false }]);
  });
});

describe('who sees a package', () => {
  const READS = ['', '/versions', '/versions/1'];
  const reads = (c: Client, name: string): Promise<number[]> => Promise.all(READS.map((path) => c.status('GET', at(name, path))));
  const [YES, NO] = [READS.map(() => 200), READS.map(() => 404)];

  it('is in the table of the design, and what is not seen does not exist', async () => {
    const ana = await author(app, 'ana', 'acme');
    const member = await author(app, 'beto');
    const other = await googleUser(app.url, 'carla');
    const gus = await guest(app.url, 'Gus');
    const team = await createTeam(ana);
    await join(member, await invite(ana, team.id));
    const levels: PackageLevel[] = ['private', 'team', 'link', 'public'];
    for (const level of levels) await publish(ana, `acme/in-${level}`, { level, ...(level === 'team' ? { teamId: team.id } : {}) });

    for (const level of levels) {
      const isOpen = level === 'public';
      expect(await reads(ana, `acme/in-${level}`), level).toEqual(YES);
      expect(await reads(member, `acme/in-${level}`), level).toEqual(level === 'team' || isOpen ? YES : NO);
      for (const c of [other, gus, anybody()]) expect(await reads(c, `acme/in-${level}`), level).toEqual(isOpen ? YES : NO);
    }
    for (const c of [other, gus, anybody(), ana]) expect(names(await page(c))).toEqual(['acme/in-public']);
    expect(names(await page(other, 'q=in-'))).toEqual(['acme/in-public']);
    expect(names(await page(member, 'list=team'))).toEqual(['acme/in-team']);
    expect(names(await page(other, 'list=team'))).toEqual([]);
    expect(names(await page(ana, 'list=mine')).sort()).toEqual(['acme/in-link', 'acme/in-private', 'acme/in-public', 'acme/in-team']);
    for (const c of [gus, anybody()]) for (const list of ['mine', 'team', 'favourites']) expect(await page(c, `list=${list}`)).toEqual({ items: [], cursor: null });

    const missing = async (c: Client, name: string): Promise<string[]> => {
      const writes: [string, string, unknown?][] = [
        ['POST', '/like'],
        ['DELETE', '/like'],
        ['PUT', '/favourite'],
        ['DELETE', '/favourite'],
        ['POST', '/use'],
        ['POST', '/reports', { reason: 'spam' }],
        ['POST', '/answer', { text: 'mine' }],
        ['PATCH', '', { level: 'public' }],
        ['DELETE', ''],
      ];
      const answers: string[] = [];
      for (const [method, path, body] of writes) {
        const res = await c.send(method, at(name, path), body);
        answers.push(`${method} ${path} ${res.status} ${await res.text()}`);
      }
      return answers;
    };
    const hidden = await missing(other, 'acme/in-private');
    expect(hidden).toEqual(await missing(other, 'acme/nothing'));
    expect(hidden.every((answer) => answer.includes(' 404 '))).toBe(true);
  });

  it('changes with the team: a new member sees it, one that left does not, and without the team only the author does', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await googleUser(app.url, 'beto');
    const team = await createTeam(ana);
    await publish(ana, 'acme/brand', { level: 'team', teamId: team.id });
    expect(await beto.status('GET', at('acme/brand'))).toBe(404);
    await join(beto, await invite(ana, team.id));
    await beto.json('PUT', at('acme/brand', '/favourite'));
    expect((await page(beto, 'list=favourites')).items).toMatchObject([{ available: true }]);
    await beto.json('POST', `${API}/teams/${team.id}/leave`, undefined, 204);
    expect(await beto.status('GET', at('acme/brand'))).toBe(404);
    expect((await page(beto, 'list=favourites')).items).toMatchObject([{ available: false, title: '', likes: 0 }]);
    expect(await ana.status('DELETE', `${API}/teams/${team.id}`)).toBe(204);
    expect((await open(ana, 'acme/brand')).package.level).toBe('team');
    expect(await ana.status('PATCH', at('acme/brand'), { level: 'team' })).toBe(400);
  });

  it('changes with the level, that only the author gives', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await author(app, 'beto');
    const { package: before } = await publish(ana, 'acme/brand');
    expect(await beto.status('PATCH', at('acme/brand'), { level: 'private' })).toBe(404);
    expect(await ana.json('PATCH', at('acme/brand'), { level: 'private' })).toMatchObject({ package: { level: 'private', updatedAt: before.updatedAt } });
    expect(await beto.status('GET', at('acme/brand'))).toBe(404);
  });

  it.each(['%00', 'a%00b', '__proto__', 'constructor', 'a%2fb', 'A', '%F0%9F%8C%B3'])('answers 404 to a name such as %s', async (name) => {
    expect(await anybody().status('GET', at(`acme/${name}`))).toBe(404);
    expect(await anybody().status('GET', at(`${name}/acme`))).toBe(404);
  });
});

describe('likes, favourites and uses', () => {
  it('are one for each account, and need one', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await googleUser(app.url, 'beto');
    const gus = await guest(app.url, 'Gus');
    await publish(ana, 'acme/brand');
    const like = async (c: Client, method: 'POST' | 'DELETE'): Promise<unknown> => PackageLikesSchema.parse(await c.json(method, at('acme/brand', '/like')));
    for (const [method, path] of [['POST', '/like'], ['PUT', '/favourite']] as const) {
      expect(await anybody().status(method, at('acme/brand', path))).toBe(401);
      expect(await gus.status(method, at('acme/brand', path))).toBe(403);
    }
    expect(await like(ana, 'POST')).toEqual({ likes: 1, liked: true });
    expect(await like(ana, 'POST')).toEqual({ likes: 1, liked: true });
    expect(await like(beto, 'POST')).toEqual({ likes: 2, liked: true });
    expect(await like(ana, 'DELETE')).toEqual({ likes: 1, liked: false });
    expect(await like(ana, 'DELETE')).toEqual({ likes: 1, liked: false });
    await ana.json('PUT', at('acme/brand', '/favourite'));
    expect((await open(ana, 'acme/brand')).package).toMatchObject({ likes: 1, liked: false, favourite: true });
    expect((await open(beto, 'acme/brand')).package).toMatchObject({ likes: 1, liked: true, favourite: false });
    expect((await open(anybody(), 'acme/brand')).package).toMatchObject({ likes: 1, liked: false, favourite: false });
    expect(names(await page(ana, 'list=favourites'))).toEqual(['acme/brand']);
    expect(await ana.json('DELETE', at('acme/brand', '/favourite'))).toEqual({ favourite: false });
    expect(names(await page(ana, 'list=favourites'))).toEqual([]);
  });

  it('counts well when they come at once', async () => {
    const ana = await author(app, 'ana', 'acme');
    const people = await Promise.all(['b', 'c', 'd', 'e'].map((name) => googleUser(app.url, name)));
    await publish(ana, 'acme/brand');
    const all = (method: string, path: string): Promise<number[]> => Promise.all([...people, ...people].map((c) => c.status(method, at('acme/brand', path))));
    expect(new Set([...(await all('POST', '/like')), ...(await all('POST', '/use'))])).toEqual(new Set([200]));
    expect((await open(ana, 'acme/brand')).package).toMatchObject({ likes: 4, uses: 4 });
    expect(new Set(await all('DELETE', '/like'))).toEqual(new Set([200]));
    expect((await open(ana, 'acme/brand')).package.likes).toBe(0);
  });

  it('counts one use for each account and day, and none without an account', async () => {
    const ana = await author(app, 'ana', 'acme');
    await publish(ana, 'acme/brand');
    const use = (c: Client): Promise<unknown> => c.json('POST', at('acme/brand', '/use'));
    expect(await use(anybody())).toEqual({ uses: 0 });
    expect(await use(await guest(app.url, 'Gus'))).toEqual({ uses: 0 });
    expect(await use(ana)).toEqual({ uses: 1 });
    expect(await use(ana)).toEqual({ uses: 1 });
    await app.db.update(packageUses).set({ day: '2026-01-01' });
    expect(await use(ana)).toEqual({ uses: 2 });
    await app.cleanup.run();
    expect(await app.db.select().from(packageUses)).toHaveLength(1);
    expect(await use(ana)).toEqual({ uses: 2 });
  });
});

describe('the space of an account', () => {
  /** A package of a bit more than `kb` KB. */
  const big = (kb: number, version = 1): Publishing => ({ version, lines: [`value v "${'x'.repeat(kb * 1024)}"`] });
  const sizes = async (): Promise<(number | null)[]> => (await app.db.select({ bytes: packageVersions.bytes }).from(packageVersions)).map(({ bytes }) => bytes);

  it('counts the bytes of every version, and says the limit and what is used when one does not fit', async () => {
    await app.close();
    app = await startCloud({ limits: { packagePublishesPerMinute: 1000, packageBytes: 0.25 * 1024 * 1024 } });
    const ana = await author(app, 'ana', 'acme');
    const beto = await author(app, 'beto');
    const { text } = await publish(ana, 'acme/one', { title: 'Año \u{1f333}' });
    expect(await sizes()).toEqual([Buffer.byteLength(text)]);
    await publish(ana, 'acme/one', big(90, 2));
    await publish(ana, 'acme/two', big(90));
    const refused = await ana.send('POST', `${API}/packages`, publishBody('acme/one', big(90, 3)));
    expect([refused.status, await refused.json()]).toEqual([403, { error: 'Tus paquetes pueden ocupar hasta 0,25 MB. Ya ocupan 0,1 MB y esta versión pesa 91 KB. Borra un paquete que ya no uses para publicar.' }]);
    const english = await fetch(`${app.url}${API}/packages`, { method: 'POST', headers: { cookie: `${ana.cookie}; oak-lang=en`, 'content-type': 'application/json' }, body: JSON.stringify(publishBody('acme/three', big(90))) });
    expect(await english.json()).toEqual({ error: 'Your packages can take up to 0.25 MB. They already take 0.1 MB and this version is 91 KB. Delete a package you no longer use to publish.' });
    expect(await publishStatus(beto, 'beto/one', big(90))).toBe(201);

    // What a reviewer hides is still kept, so it counts; what its author deletes is not.
    await app.db.update(packages).set({ hidden: true }).where(eq(packages.name, 'two'));
    expect(await publishStatus(ana, 'acme/one', big(90, 3))).toBe(403);
    await ana.json('DELETE', at('acme/two'), undefined, 204);
    expect(await publishStatus(ana, 'acme/one', big(90, 3))).toBe(201);
  });

  it('takes a version that fills it to the last byte, and not one byte more', async () => {
    const ana = await author(app, 'ana', 'acme');
    const { text } = await publish(ana, 'acme/one');
    const next = Buffer.byteLength(text);
    app.config.limits.packageBytes = 2 * next - 1;
    expect(await publishStatus(ana, 'acme/one', { version: 2 })).toBe(403);
    app.config.limits.packageBytes = 2 * next;
    expect(await publishStatus(ana, 'acme/one', { version: 2 })).toBe(201);
  });

  it('lets an account that is already over it read, change and delete, but not add', async () => {
    const ana = await author(app, 'ana', 'acme');
    await publish(ana, 'acme/one');
    await publish(ana, 'acme/two');
    app.config.limits.packageBytes = 10;
    expect(await publishStatus(ana, 'acme/one', { version: 2 })).toBe(403);
    expect(await publishStatus(ana, 'acme/three')).toBe(403);
    expect(await open(ana, 'acme/one')).toMatchObject({ version: 1 });
    expect(await ana.status('PATCH', at('acme/one'), { level: 'link' })).toBe(200);
    expect(await ana.status('DELETE', at('acme/one'))).toBe(204);
    expect(names(await page(ana, 'list=mine'))).toEqual(['acme/two']);
  });

  it('is not passed by several versions at once', async () => {
    const ana = await author(app, 'ana', 'acme');
    const { text } = await publish(ana, 'acme/base');
    app.config.limits.packageBytes = 4 * Buffer.byteLength(text) + 10;
    const atOnce = await Promise.all(['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff'].map((name) => publishStatus(ana, `acme/${name}`)));
    expect(atOnce.sort()).toEqual([201, 201, 201, 403, 403, 403]);
    expect(await sizes()).toHaveLength(4);
  });
});

describe('every write', () => {
  it('is refused from another site', async () => {
    const ana = await author(app, 'ana', 'acme');
    app.config.reviewers.add(await idOf(ana));
    await publish(ana, 'acme/brand');
    const from = (origin: string, method: string, path: string, body?: unknown): Promise<number> =>
      fetch(`${app.url}${path}`, { method, headers: { cookie: ana.cookie, origin, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then((res) => res.status);
    const writes: [string, string, unknown?][] = [
      ['POST', `${API}/packages`, publishBody('acme/other')],
      ['PUT', `${API}/packages-owner`, { owner: 'other' }],
      ['PATCH', at('acme/brand'), { level: 'private' }],
      ['DELETE', at('acme/brand')],
      ['POST', at('acme/brand', '/like')],
      ['PUT', at('acme/brand', '/favourite')],
      ['POST', at('acme/brand', '/use')],
      ['POST', at('acme/brand', '/reports'), { reason: 'spam' }],
      ['POST', at('acme/brand', '/answer'), { text: 'x' }],
      ['POST', `${API}/packages-review/acme/brand`, { decision: 'hide' }],
    ];
    for (const [method, path, body] of writes) expect(await from('https://evil.example', method, path, body), `${method} ${path}`).toBe(403);
    expect((await open(anybody(), 'acme/brand')).package).toMatchObject({ level: 'public', likes: 0, uses: 0 });
    expect(await from(app.url, 'POST', at('acme/brand', '/like'))).toBe(200);
  });

  it('has a limit in a minute, and so has reading', async () => {
    await app.close();
    app = await startCloud({ limits: { packagePublishesPerMinute: 1, packageReportsPerMinute: 1, packageActionsPerMinute: 3, packageReadsPerMinute: 4 } });
    const ana = await author(app, 'ana', 'acme');
    await publish(ana, 'acme/one');
    expect(await publishStatus(ana, 'acme/two')).toBe(429);
    expect(await ana.status('POST', at('acme/one', '/reports'), { reason: 'spam' })).toBe(201);
    expect(await ana.status('POST', at('acme/one', '/reports'), { reason: 'spam' })).toBe(429);
    const likes = [];
    for (let i = 0; i < 3; i++) likes.push(await ana.status('POST', at('acme/one', '/like')));
    expect(likes).toEqual([200, 200, 429]);
    const reads = [];
    for (let i = 0; i < 5; i++) reads.push(await anybody().status('GET', at('acme/one')));
    expect(reads).toEqual([200, 200, 200, 200, 429]);
  });
});

describe('an account that is deleted', () => {
  it('takes its likes and its packages, and leaves the public ones as somebody', async () => {
    const ana = await author(app, 'ana', 'acme');
    const beto = await author(app, 'beto');
    const anaId = await idOf(ana);
    await publish(beto, 'beto/other');
    for (const c of [ana, beto]) await c.json('POST', at('beto/other', '/like'));
    await ana.json('POST', at('beto/other', '/use'));
    for (const level of ['private', 'link', 'public'] as const) await publish(ana, `acme/in-${level}`, { level, author: 'Ana Perez', title: 'Look' });
    await publish(ana, 'acme/in-public', { version: 2, author: 'Ana Perez', title: 'Look' });

    await deleteAccounts(app.db, [anaId]);

    expect(await app.db.select().from(users).where(eq(users.id, anaId))).toEqual([]);
    expect((await open(anybody(), 'beto/other')).package).toMatchObject({ likes: 1, uses: 1 });
    expect(await app.db.select().from(packageLikes).where(eq(packageLikes.userId, anaId))).toEqual([]);
    for (const level of ['private', 'link']) expect(await anybody().status('GET', at(`acme/in-${level}`))).toBe(404);
    expect((await open(anybody(), 'acme/in-public')).package).toMatchObject({ author: 'alguien', title: 'Look', mine: false, official: false });
    for (const version of [1, 2]) {
      const { text } = await anybody().json<PackageVersion>('GET', at('acme/in-public', `/versions/${version}`));
      expect(text).toContain('author: somebody');
      expect(text).not.toContain('Perez');
      expect('errors' in readPack(text)).toBe(false);
    }
    expect(names(await page(anybody(), 'q=perez'))).toEqual([]);
    expect(names(await page(anybody(), 'q=look'))).toEqual(['acme/in-public']);
    const carla = await googleUser(app.url, 'carla');
    expect(await carla.status('PUT', `${API}/packages-owner`, { owner: 'acme' })).toBe(409);
    expect(await app.db.select({ userId: packageOwners.userId }).from(packageOwners).where(eq(packageOwners.owner, 'acme'))).toEqual([{ userId: null }]);
  });
});

it('never shows the name of a person who is gone, also before the texts are written again', async () => {
  const ana = await author(app, 'ana', 'acme');
  await publish(ana, 'acme/kept', { level: 'public', author: 'Ana Perez', title: 'Look' });
  await publish(ana, 'acme/kept', { version: 2, author: 'Ana Perez', title: 'Look' });
  await deleteAccounts(app.db, [await idOf(ana)]);
  const stored = async (): Promise<boolean[]> => (await app.db.select({ text: packageVersions.text }).from(packageVersions)).map(({ text }) => text.includes('Perez'));
  expect(await stored()).toEqual([true, true]);
  for (const version of [1, 2]) expect((await anybody().json<PackageVersion>('GET', at('acme/kept', `/versions/${version}`))).text).not.toContain('Perez');
  await signAnonymous(app.db);
  expect(await stored()).toEqual([false, false]);
  for (const { text, bytes } of await app.db.select().from(packageVersions)) expect(bytes).toBe(Buffer.byteLength(text));
  expect((await anybody().json<PackageVersion>('GET', at('acme/kept', '/versions/2'))).text).toContain('author: somebody');
});

it('works on a local server, with its accounts of a name', async () => {
  const local = await startApp();
  try {
    const ana = new Client(local.url);
    await ana.json('POST', `${API}/auth/local`, { name: 'Ana' });
    await ana.json('PUT', `${API}/packages-owner`, { owner: 'acme' });
    await publish(ana, 'acme/brand');
    expect(await local.db.select({ name: packages.name }).from(packages).where(and(eq(packages.owner, 'acme'), eq(packages.level, 'public')))).toEqual([{ name: 'brand' }]);
  } finally {
    await local.close();
  }
});
