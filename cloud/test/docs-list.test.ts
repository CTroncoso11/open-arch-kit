import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { DAY_MS } from '../src/config.js';
import { documents, shareLinks } from '../src/db/schema.js';
import type { DocSummary } from '../src/docs/docs.service.js';
import type { TeamSummary } from '../src/teams/teams.service.js';
import { Client, createDoc, createTeam, googleUser, guest, invite, join, signInWithGoogle } from './helpers.js';
import { startCloud } from './packages-helpers.js';

const DOCS = '/api/cloud/docs';

let app: CloudApp;
beforeEach(async () => {
  app = await startCloud();
});
afterEach(() => app.close());

const rolesOf = async (c: Client, query = ''): Promise<Record<string, string>> => Object.fromEntries((await c.json<DocSummary[]>('GET', `${DOCS}${query}`)).map(({ id, role }) => [id, role]));
const share = (c: Client, id: string, role: string): Promise<{ token: string }> => c.json('POST', `${DOCS}/${id}/links`, { role }, 201);
const openLink = (c: Client, token: string): Promise<unknown> => c.json('POST', `/api/cloud/links/${token}/open`);

it('has each document that the session reaches, once, with its highest role, and none of the others', async () => {
  const visitor = await guest(app.url, 'Gus');
  const { id: asGuest } = await createDoc(visitor);
  const [owner, stranger] = [await googleUser(app.url, 'owner'), await googleUser(app.url, 'stranger')];
  await signInWithGoogle(visitor, 'ana');
  const team = await createTeam(owner);
  await join(visitor, await invite(owner, team.id));
  const other = await createTeam(owner, 'Other');

  const { id: mine } = await createDoc(visitor);
  const { id: ofTeam } = await createDoc(owner, team.id);
  const { id: mineInTeam } = await createDoc(visitor, team.id);
  const { id: linked } = await createDoc(owner);
  const { id: twice } = await createDoc(owner);
  const { id: lapsed } = await createDoc(owner);
  const { id: expired } = await createDoc(visitor);
  const { id: private_ } = await createDoc(owner);
  const { id: ofOtherTeam } = await createDoc(owner, other.id);

  await openLink(visitor, (await share(owner, linked, 'comment')).token);
  await openLink(visitor, (await share(owner, ofTeam, 'view')).token);
  // A link that is over gives nothing, not even its role through one that still works.
  const [works, over, onlyOver] = [await share(owner, twice, 'view'), await share(owner, twice, 'edit'), await share(owner, lapsed, 'edit')];
  for (const { token } of [works, over, onlyOver]) await openLink(visitor, token);
  const past = { expiresAt: new Date(Date.now() - 1000) };
  for (const { token } of [over, onlyOver]) await app.db.update(shareLinks).set(past).where(eq(shareLinks.token, token));
  await app.db.update(documents).set(past).where(eq(documents.id, expired));

  expect(await rolesOf(visitor)).toEqual({ [asGuest]: 'edit', [mine]: 'owner', [ofTeam]: 'edit', [mineInTeam]: 'owner', [linked]: 'comment', [twice]: 'view' });
  expect(await visitor.json<DocSummary[]>('GET', DOCS)).toHaveLength(6);
  expect(await rolesOf(visitor, `?team=${team.id}`)).toEqual({ [ofTeam]: 'edit', [mineInTeam]: 'owner' });
  expect(await visitor.status('GET', `${DOCS}?team=${other.id}`)).toBe(404);
  expect(Object.keys(await rolesOf(owner)).sort()).toEqual([ofTeam, mineInTeam, linked, twice, lapsed, private_, ofOtherTeam].sort());
  expect(await rolesOf(stranger)).toEqual({});
  expect(await visitor.json<TeamSummary[]>('GET', '/api/cloud/teams')).toMatchObject([{ id: team.id, role: 'member', members: 2 }]);
  expect(await owner.json<TeamSummary[]>('GET', '/api/cloud/teams')).toMatchObject([{ id: team.id, role: 'admin', members: 2 }, { id: other.id, members: 1 }]);
});

it('goes from the newest change to the oldest', async () => {
  const ana = await googleUser(app.url, 'ana');
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) ids.push((await createDoc(ana)).id);
  for (const [i, id] of ids.entries()) await app.db.update(documents).set({ updatedAt: new Date(Date.now() - ((i + 1) % 3) * DAY_MS) }).where(eq(documents.id, id));
  expect((await ana.json<DocSummary[]>('GET', DOCS)).map(({ id }) => id)).toEqual([ids[2], ids[0], ids[1]]);
});
