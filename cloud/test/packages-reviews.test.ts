import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ReviewRowSchema, type ReviewDecision, type ReviewRow } from '../../src/cloud-api.js';
import type { CloudApp } from '../src/app.js';
import { packageVersions, packages } from '../src/db/schema.js';
import { Client, createTeam, googleUser, guest } from './helpers.js';
import { API, age, at, author, idOf, names, open, packText, page, publish, publishStatus, startCloud } from './packages-helpers.js';

let app: CloudApp;
let ana: Client;
beforeEach(async () => {
  app = await startCloud();
  ana = await author(app, 'ana', 'acme');
});
afterEach(() => app.close());

const anybody = (): Client => new Client(app.url);
const person = async (name: string, days = 2): Promise<Client> => {
  const c = await googleUser(app.url, name);
  await age(app, c, days);
  return c;
};
const report = (c: Client, name = 'acme/brand', body: object = { reason: 'spam' }): Promise<number> => c.status('POST', at(name, '/reports'), body);
const isOpen = async (name = 'acme/brand'): Promise<boolean> => (await anybody().status('GET', at(name))) === 200;

async function reviewer(): Promise<Client> {
  const c = await googleUser(app.url, 'rita');
  app.config.reviewers.add(await idOf(c));
  return c;
}
const list = async (c: Client): Promise<ReviewRow[]> => ReviewRowSchema.array().parse(await c.json('GET', `${API}/packages-review`));
const decide = async (c: Client, decision: ReviewDecision, reason = '', name = 'acme/brand'): Promise<ReviewRow> => ReviewRowSchema.parse(await c.json('POST', `${API}/packages-review/${name}`, { decision, reason }));

describe('reports', () => {
  it('hide a package when three accounts that were a day old make them, each one once', async () => {
    await publish(ana, 'acme/brand');
    expect(await report(anybody())).toBe(401);
    expect(await report(await guest(app.url, 'Gus'))).toBe(403);
    const [b, c, d] = [await person('b'), await person('c'), await person('d')];
    expect(await report(b)).toBe(201);
    expect(await report(b)).toBe(409);
    const young = [await person('y1', 0), await person('y2', 0), await person('y3', 0.9)];
    for (const each of young) expect(await report(each)).toBe(201);
    expect(await report(c)).toBe(201);
    expect(await isOpen()).toBe(true);
    // The accounts grow old, their reports do not.
    for (const each of young) await age(app, each, 0.95);
    expect(await report(await person('y4', 0))).toBe(201);
    expect(await isOpen()).toBe(true);
    expect(await report(d)).toBe(201);
    expect(await isOpen()).toBe(false);
    expect(await anybody().status('GET', at('acme/brand', '/versions/1'))).toBe(404);
    expect(await b.status('GET', at('acme/brand', '/versions'))).toBe(404);
    expect(names(await page(anybody()))).toEqual([]);
    expect(names(await page(ana, 'list=mine'))).toEqual(['acme/brand']);
    expect(await report(await person('e'))).toBe(404);
  });

  it('hide it once when they come at once', async () => {
    await publish(ana, 'acme/brand');
    const people = await Promise.all(['b', 'c', 'd', 'e'].map((name) => person(name)));
    const answers = await Promise.all(people.map((c) => report(c)));
    expect(answers.sort()).toEqual([201, 201, 201, 404]);
    expect(await isOpen()).toBe(false);
  });

  it('never hide a package of Oak, however many they are: a reviewer does', async () => {
    const [row] = await app.db.insert(packages).values({ owner: 'oak', name: 'looks', title: 'Looks', kinds: ['styles'], description: '', author: 'Oak', license: 'MIT', search: 'looks', level: 'public', latestVersion: 1 }).returning();
    await app.db.insert(packageVersions).values({ owner: 'oak', name: 'looks', version: 1, text: packText('oak/looks', { author: 'Oak' }), notes: '' });
    expect(row?.hidden).toBe(false);
    for (const name of ['b', 'c', 'd', 'e']) expect(await report(await person(name), 'oak/looks')).toBe(201);
    expect(await isOpen('oak/looks')).toBe(true);
    const rita = await reviewer();
    expect((await list(rita)).map(({ reports }) => reports.length)).toEqual([4]);
    await decide(rita, 'hide', 'Broken', 'oak/looks');
    expect(await isOpen('oak/looks')).toBe(false);
  });

  it('that a reviewer looked at do not count again, nor can be made again', async () => {
    await publish(ana, 'acme/brand');
    const people = [await person('b'), await person('c'), await person('d')];
    for (const c of people) await report(c);
    const rita = await reviewer();
    expect(await decide(rita, 'leave')).toMatchObject({ hidden: false, answer: null, reports: [] });
    expect(await list(rita)).toEqual([]);
    for (const c of people) expect(await report(c)).toBe(409);
    expect(await report(await person('e'))).toBe(201);
    expect(await isOpen()).toBe(true);
    expect((await list(rita)).map(({ reports }) => reports.length)).toEqual([1]);
  });
});

describe('a hidden package', () => {
  it('says why to its author, without the words of who reported, and takes one answer each time', async () => {
    await publish(ana, 'acme/brand');
    expect(await ana.status('POST', at('acme/brand', '/answer'), { text: 'x' })).toBe(400);
    for (const [name, reason] of [['b', 'copied'], ['c', 'spam'], ['d', 'copied']] as const) await report(await person(name), 'acme/brand', { reason, text: `I am ${name}@example.com` });
    const mine = await open(ana, 'acme/brand');
    expect(mine.hidden).toEqual({ reason: 'Oculto por reportes: Copió trabajo de otra persona, Spam o engaño.', answer: null });
    expect(await (await fetch(app.url + at('acme/brand'), { headers: { cookie: `${ana.cookie}; oak-lang=en` } })).json()).toMatchObject({ hidden: { reason: "Hidden by reports: Copied someone else's work, Spam or scam." } });

    const answer = (c: Client, text: string): Promise<number> => c.status('POST', at('acme/brand', '/answer'), { text });
    expect(await answer(await person('e'), 'mine')).toBe(404);
    expect(await answer(ana, ' ')).toBe(400);
    expect((await Promise.all([answer(ana, 'It is mine'), answer(ana, 'It is mine')])).sort()).toEqual([200, 409]);
    const rita = await reviewer();
    expect(await list(rita)).toMatchObject([{ hidden: true, answer: 'It is mine' }]);
    await decide(rita, 'hide', 'No rights');
    expect((await open(ana, 'acme/brand')).hidden).toEqual({ reason: 'No rights', answer: null });
    expect(await answer(ana, 'Again')).toBe(200);
    await decide(rita, 'hide');
    expect((await open(ana, 'acme/brand')).hidden).toEqual({ reason: 'Oculto por revisión.', answer: null });
  });

  it('stays hidden with a new version or another level', async () => {
    await publish(ana, 'acme/brand');
    await decide(await reviewer(), 'hide');
    expect((await publish(ana, 'acme/brand', { version: 2 })).hidden).not.toBeNull();
    await ana.json('PATCH', at('acme/brand'), { level: 'link' });
    expect(await isOpen()).toBe(false);
  });
});

describe('the review', () => {
  it('is only for who is in the list, and for the others it does not exist', async () => {
    await publish(ana, 'acme/brand');
    await report(await person('b'), 'acme/brand', { reason: 'other', text: 'look' });
    expect(await anybody().status('GET', `${API}/packages-review`)).toBe(401);
    for (const c of [ana, await guest(app.url, 'Gus')]) {
      expect(await c.status('GET', `${API}/packages-review`)).toBe(404);
      expect(await c.status('POST', `${API}/packages-review/acme/brand`, { decision: 'hide' })).toBe(404);
    }
    const rows = await list(await reviewer());
    expect(rows).toMatchObject([{ package: { owner: 'acme', name: 'brand' }, hidden: false, answer: null, reports: [{ reason: 'other', text: 'look' }] }]);
    expect(JSON.stringify(rows)).not.toContain(await idOf(await googleUser(app.url, 'b')));
  });

  it('opens what was reported or hidden, and never a private package', async () => {
    const rita = await reviewer();
    const team = await createTeam(ana);
    await publish(ana, 'acme/for-team', { level: 'team', teamId: team.id });
    await publish(ana, 'acme/mine', { level: 'private' });
    for (const name of ['acme/for-team', 'acme/mine']) {
      expect(await rita.status('GET', at(name))).toBe(404);
      expect(await rita.status('POST', `${API}/packages-review/${name}`, { decision: 'hide' })).toBe(404);
      expect(await report(ana, name)).toBe(201);
    }
    expect(await rita.status('GET', at('acme/for-team'))).toBe(200);
    expect(await rita.status('GET', at('acme/mine'))).toBe(404);
    expect((await list(rita)).map((row) => row.package.name)).toEqual(['for-team']);
  });

  it('blocks an author: all their packages are hidden and there are no new ones', async () => {
    const beto = await author(app, 'beto');
    for (const name of ['acme/brand', 'acme/other', 'acme/third']) await publish(ana, name);
    await publish(beto, 'beto/brand');
    const rita = await reviewer();
    await decide(rita, 'hide', 'Copied', 'acme/third');
    await ana.json('POST', at('acme/third', '/answer'), { text: 'It is mine' });
    expect(await decide(rita, 'block', 'Spam')).toMatchObject({ hidden: true });
    expect(names(await page(anybody()))).toEqual(['beto/brand']);
    expect((await open(ana, 'acme/other')).hidden).toEqual({ reason: 'Spam', answer: null });
    expect((await open(ana, 'acme/third')).hidden).toEqual({ reason: 'Copied', answer: 'It is mine' });
    expect(await publishStatus(ana, 'acme/fourth')).toBe(403);
    expect(await publishStatus(ana, 'acme/brand', { version: 2 })).toBe(403);
    expect((await list(rita)).map((row) => row.package.name).sort()).toEqual(['brand', 'other', 'third']);
  });

  it('unblocks an author, whose packages wait for a decision about each one', async () => {
    await publish(ana, 'acme/brand');
    const rita = await reviewer();
    await decide(rita, 'block', 'Spam');
    const blocks = `${API}/packages-blocks`;
    for (const c of [ana, await guest(app.url, 'Gus')]) {
      expect(await c.status('GET', blocks)).toBe(404);
      expect(await c.status('DELETE', `${blocks}/acme`)).toBe(404);
    }
    expect(await rita.json('GET', blocks)).toMatchObject([{ owner: 'acme', reason: 'Spam' }]);
    expect(await rita.status('DELETE', `${blocks}/acme`)).toBe(204);
    expect(await rita.status('DELETE', `${blocks}/acme`)).toBe(404);
    expect(await rita.json('GET', blocks)).toEqual([]);
    expect(await publishStatus(ana, 'acme/other')).toBe(201);
    expect(await isOpen()).toBe(false);
    await decide(rita, 'leave');
    expect(await isOpen()).toBe(true);
  });

  it('leaves nothing visible of an author who publishes while they are blocked', async () => {
    await publish(ana, 'acme/brand');
    const rita = await reviewer();
    await Promise.all([publishStatus(ana, 'acme/one'), publishStatus(ana, 'acme/two'), decide(rita, 'block'), publishStatus(ana, 'acme/three'), publishStatus(ana, 'acme/four')]);
    expect((await app.db.select({ hidden: packages.hidden }).from(packages)).every(({ hidden }) => hidden)).toBe(true);
  });
});
