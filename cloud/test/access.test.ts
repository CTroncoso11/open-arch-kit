import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiSessionKey, type Session, type SessionsService } from '../src/auth/sessions.service.js';
import { resolveConfig, type Mode } from '../src/config.js';
import type { Database } from '../src/db/client.js';
import { apiTokens, documents, sessionAccess, sessions, shareLinks, teamMembers, teams, users, type LinkRole, type Role } from '../src/db/schema.js';
import { AccessService } from '../src/docs/access.service.js';
import type { PeerInfo } from '../src/sync/room.js';
import type { RoomsService } from '../src/sync/rooms.service.js';
import { openDatabase } from '../src/db/client.js';

const DAY = 86_400_000;
let database: Database;

beforeEach(async () => {
  database = await openDatabase({ dataDir: null });
  const { db } = database;
  await db.insert(users).values(['owner', 'member', 'stranger', 'guest', 'signed'].map((id) => ({ id, kind: id === 'guest' ? ('guest' as const) : ('google' as const), name: id })));
  await db.insert(teams).values({ id: 'team', name: 'Team', createdBy: 'owner' });
  await db.insert(teamMembers).values({ teamId: 'team', userId: 'member', role: 'member' });
  const doc = { title: 'T', format: 'json' as const, kind: 'flow' };
  await db.insert(documents).values([
    { ...doc, id: 'own', ownerId: 'owner' },
    { ...doc, id: 'team-doc', ownerId: 'owner', teamId: 'team' },
    { ...doc, id: 'guest-doc', ownerId: 'guest' },
    { ...doc, id: 'expired', ownerId: 'owner', expiresAt: new Date(Date.now() - DAY) },
  ]);
  const expiresAt = new Date(Date.now() + DAY);
  await db.insert(sessions).values([
    { token: 's-owner', userId: 'owner', expiresAt },
    { token: 's-member', userId: 'member', expiresAt },
    { token: 's-stranger', userId: 'stranger', expiresAt },
    { token: 's-other', userId: 'stranger', expiresAt },
    { token: 's-signed', userId: 'signed', guestUserId: 'guest', expiresAt },
    { token: 's-ended', userId: 'owner', expiresAt: new Date(Date.now() - DAY) },
  ]);
  await db.insert(apiTokens).values([
    { id: 't-owner', userId: 'owner', name: 'n', tokenHash: 'h1' },
    { id: 't-member', userId: 'member', name: 'n', tokenHash: 'h2' },
    { id: 't-stranger', userId: 'stranger', name: 'n', tokenHash: 'h3' },
  ]);
  const link = (token: string, role: LinkRole, ends?: number) => ({ token, docId: 'own', role, createdBy: 'owner', expiresAt: ends === undefined ? null : new Date(Date.now() + ends) });
  await db.insert(shareLinks).values([link('view', 'view'), link('comment', 'comment', DAY), link('old-edit', 'edit', -DAY)]);
  await db.insert(sessionAccess).values([
    { token: 's-stranger', docId: 'own', role: 'view', linkToken: 'view' },
    { token: 's-stranger', docId: 'own', role: 'comment', linkToken: 'comment' },
    { token: 's-stranger', docId: 'own', role: 'edit', linkToken: 'old-edit' },
    { token: 's-other', docId: 'own', role: 'view', linkToken: 'view' },
  ]);
});

afterEach(() => database.close());

const SESSIONS: Record<string, { userId: string; guestUserId?: string }> = {
  's-owner': { userId: 'owner' },
  's-member': { userId: 'member' },
  's-stranger': { userId: 'stranger' },
  's-other': { userId: 'stranger' },
  's-signed': { userId: 'signed', guestUserId: 'guest' },
  's-ended': { userId: 'owner' },
  [apiSessionKey('t-owner')]: { userId: 'owner' },
  [apiSessionKey('t-member')]: { userId: 'member' },
  [apiSessionKey('t-stranger')]: { userId: 'stranger' },
};
const DOCS = ['own', 'team-doc', 'guest-doc', 'expired'];

/** What each session may do in `own`, `team-doc`, `guest-doc` and `expired`. */
const CLOUD: Record<string, (Role | undefined)[]> = {
  's-owner': ['owner', 'owner', undefined, undefined],
  's-member': [undefined, 'edit', undefined, undefined],
  's-stranger': ['comment', undefined, undefined, undefined],
  's-other': ['view', undefined, undefined, undefined],
  's-signed': [undefined, undefined, 'edit', undefined],
  's-ended': [undefined, undefined, undefined, undefined],
  [apiSessionKey('t-owner')]: ['owner', 'owner', undefined, undefined],
  [apiSessionKey('t-member')]: [undefined, 'edit', undefined, undefined],
  [apiSessionKey('t-stranger')]: [undefined, undefined, undefined, undefined],
};
const LOCAL: Record<string, (Role | undefined)[]> = Object.fromEntries(Object.entries(CLOUD).map(([key, roles]) => [key, key === 's-ended' ? roles : roles.map((role, i) => (i === 3 ? undefined : role === 'owner' ? role : 'edit'))]));

/** The peers that `enforce` closes when all the sessions are live in all the documents with `access`. */
async function closed(mode: Mode, access: LinkRole, holders: Parameters<AccessService['enforce']>[1]): Promise<string[]> {
  const out: string[] = [];
  const rooms = {
    kick(match: (peer: PeerInfo, docId: string) => boolean) {
      for (const [sessionToken, { userId }] of Object.entries(SESSIONS)) {
        for (const docId of DOCS) if (match({ sessionToken, userId, userName: userId, access, trusted: false }, docId)) out.push(`${sessionToken} ${docId}`);
      }
      return out.length;
    },
  };
  const service = new AccessService(database.db, resolveConfig({ mode }), {} as SessionsService, rooms as unknown as RoomsService);
  expect(await service.enforce(DOCS, holders)).toBe(out.length);
  return out.sort();
}

const RANK: Record<Role, number> = { view: 0, comment: 1, edit: 2, owner: 3 };

describe.each<[Mode, Record<string, (Role | undefined)[]>]>([
  ['cloud', CLOUD],
  ['local', LOCAL],
])('enforce in %s mode', (mode, roles) => {
  it.each<LinkRole>(['view', 'comment', 'edit'])('closes exactly the peers that have less than the %s they came in with', async (access) => {
    const lost = Object.entries(roles).flatMap(([session, each]) => each.flatMap((role, i) => (role !== undefined && RANK[role] >= RANK[access] ? [] : [`${session} ${DOCS[i] ?? ''}`])));
    expect(await closed(mode, access, { tokens: Object.keys(SESSIONS) })).toEqual(lost.sort());
    expect(await closed(mode, access, { userIds: ['owner', 'member', 'stranger', 'signed'] })).toEqual(lost.sort());
  });

  it('leaves alone the sessions that it was not asked about', async () => {
    const touched = await closed(mode, 'edit', { tokens: ['s-other'] });
    expect(touched.every((peer) => peer.startsWith('s-other '))).toBe(true);
    expect(await closed(mode, 'edit', { tokens: [] })).toEqual([]);
  });
});

it('roleOf says the same of each one', async () => {
  const service = new AccessService(database.db, resolveConfig({ mode: 'cloud' }), {} as SessionsService, {} as RoomsService);
  const docs = await database.db.select().from(documents);
  const people = await database.db.select().from(users);
  for (const [token, { userId, guestUserId }] of Object.entries(SESSIONS)) {
    if (token === 's-ended') continue;
    const user = people.find(({ id }) => id === userId);
    if (!user) throw new Error(userId);
    const session: Session = { token, user, via: token.startsWith('s-') ? 'cookie' : 'token', guestUserId: guestUserId ?? null };
    for (const [i, id] of DOCS.entries()) {
      const doc = docs.find((d) => d.id === id);
      if (doc && id !== 'expired') expect([token, id, await service.roleOf(session, doc)]).toEqual([token, id, CLOUD[token]?.[i]]);
    }
  }
});

it('asks the database a few times, however many sessions and documents there are', async () => {
  const { db } = database;
  const expiresAt = new Date(Date.now() + DAY);
  await db.insert(sessions).values(Array.from({ length: 25 }, (_x, i) => ({ token: `many-${i}`, userId: 'member', expiresAt })));
  await db.insert(documents).values(Array.from({ length: 100 }, (_x, i) => ({ id: `d${i}`, ownerId: 'owner', title: 'T', format: 'json' as const, kind: 'flow', teamId: 'team' })));
  const asked = vi.spyOn(db, 'select');
  const service = new AccessService(db, resolveConfig({ mode: 'cloud' }), {} as SessionsService, { kick: () => 0 } as unknown as RoomsService);
  await service.enforce(Array.from({ length: 100 }, (_x, i) => `d${i}`), { userIds: ['member'] });
  expect(asked.mock.calls.length).toBeLessThanOrEqual(5);
  asked.mockRestore();
});
