import { eq } from 'drizzle-orm';
import type WebSocket from 'ws';
import { afterEach, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { invites } from '../src/db/schema.js';
import type { DocSummary } from '../src/docs/docs.service.js';
import type { CreatedInvite, InviteSummary, MemberSummary, TeamSummary } from '../src/teams/teams.service.js';
import { Client, FLOW, closeCode, createDoc, createTeam, fakeGoogle, googleUser, guest, invite, join, joinRoom, startApp, tokenOf } from './helpers.js';

let app: CloudApp | undefined;
const sockets: WebSocket[] = [];

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await app?.close();
  app = undefined;
});

const cloudApp = async (): Promise<CloudApp> => (app = await startApp({ mode: 'cloud', google: { clientId: 'id', clientSecret: 's' }, fetch: fakeGoogle }));

async function localUser(base: string, name: string): Promise<Client> {
  const c = new Client(base);
  await c.json('POST', '/api/cloud/auth/local', { name });
  return c;
}


async function joined(base: string, docId: string, c: Client): Promise<WebSocket> {
  const ws = await joinRoom(base, docId, { cookie: c.cookie });
  if (typeof ws === 'string') throw new Error(`No se pudo entrar a la sala: ${ws}`);
  sockets.push(ws);
  return ws;
}

/** What one caller can do with a document, as HTTP statuses (and the role it sees). */
async function reach(c: Client, base: string, docId: string): Promise<Record<string, number | string>> {
  const get = await c.send('GET', `/api/cloud/docs/${docId}`);
  const body: unknown = await get.json();
  const role = get.status === 200 && typeof body === 'object' && body !== null && 'role' in body ? String(body.role) : String(get.status);
  const room = await joinRoom(base, docId, { cookie: c.cookie });
  if (typeof room !== 'string') sockets.push(room);
  return {
    role,
    export: await c.status('GET', `/api/cloud/docs/${docId}/export?format=json`),
    versions: await c.status('GET', `/api/cloud/docs/${docId}/versions`),
    links: await c.status('GET', `/api/cloud/docs/${docId}/links`),
    rename: await c.status('PATCH', `/api/cloud/docs/${docId}`, { title: 'Pedido' }),
    sync: typeof room === 'string' ? Number(room) : 101,
  };
}

describe('teams (cloud)', () => {
  it('Google users make a team, invite people with a link, and everyone in it edits its documents', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const team = await createTeam(ana);
    expect(team).toMatchObject({ name: 'Acme', role: 'admin', members: 1 });

    const gus = await guest(url, 'Gus');
    const refused = await gus.send('POST', '/api/cloud/teams', { name: 'Mío' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'Entra con Google para usar espacios.' });

    const created = await invite(ana, team.id);
    expect(created).toMatchObject({ role: 'member', url: expect.stringMatching(/\/#\/t\/[\w-]+$/) });
    const beto = await googleUser(url, 'beto');
    expect(await join(beto, created)).toMatchObject({ id: team.id, role: 'member', members: 2 });
    expect(await join(beto, created)).toMatchObject({ role: 'member', members: 2 });
    expect(await gus.status('POST', `/api/cloud/invites/${tokenOf(created)}/join`)).toBe(403);

    expect(await beto.json<TeamSummary[]>('GET', '/api/cloud/teams')).toEqual([expect.objectContaining({ id: team.id, name: 'Acme', role: 'member' })]);
    const members = await beto.json<MemberSummary[]>('GET', `/api/cloud/teams/${team.id}/members`);
    expect(members.map((m) => [m.name, m.role])).toEqual([
      ['ana', 'admin'],
      ['beto', 'member'],
    ]);

    const { id } = await createDoc(ana, team.id);
    const personal = await createDoc(ana);
    expect(await beto.json<DocSummary[]>('GET', `/api/cloud/docs?team=${team.id}`)).toEqual([expect.objectContaining({ id, role: 'edit', team: { id: team.id, name: 'Acme' } })]);
    expect((await beto.json<DocSummary[]>('GET', '/api/cloud/docs')).map((d) => d.id)).toEqual([id]);
    expect((await ana.json<DocSummary[]>('GET', '/api/cloud/docs')).map((d) => [d.id, d.team?.name ?? null])).toEqual([
      [personal.id, null],
      [id, 'Acme'],
    ]);
    expect(await gus.status('GET', `/api/cloud/docs?team=${team.id}`)).toBe(404);
    expect(await beto.status('POST', '/api/cloud/docs', { title: 'X', format: 'json', content: FLOW, teamId: 'otro' })).toBe(404);

    expect(await beto.status('PATCH', `/api/cloud/teams/${team.id}`, { name: 'Otro' })).toBe(403);
    expect(await ana.json<TeamSummary>('PATCH', `/api/cloud/teams/${team.id}`, { name: 'Acme Norte' })).toMatchObject({ name: 'Acme Norte' });
  });

  it('authorization matrix of a team document', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const team = await createTeam(ana);
    const memberInvite = await invite(ana, team.id);
    const adminInvite = await invite(ana, team.id, { role: 'admin' });
    const beto = await googleUser(url, 'beto');
    const carla = await googleUser(url, 'carla');
    const eva = await googleUser(url, 'eva');
    await join(beto, memberInvite);
    await join(carla, adminInvite);
    await join(eva, memberInvite);
    const { id } = await createDoc(ana, team.id);
    expect(await ana.status('DELETE', `/api/cloud/teams/${team.id}/members/${(await eva.json<{ id: string }>('GET', '/api/cloud/me')).id}`)).toBe(204);
    const dani = await googleUser(url, 'dani');
    const gus = await guest(url, 'Gus');
    const { token } = await ana.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view' }, 201);
    const lia = new Client(url);
    await lia.json('POST', `/api/cloud/links/${token}/open`);

    const denied = { role: '404', export: 404, versions: 404, links: 404, rename: 404, sync: 403 };
    expect(await reach(ana, url, id)).toEqual({ role: 'owner', export: 200, versions: 200, links: 200, rename: 200, sync: 101 });
    expect(await reach(carla, url, id)).toEqual({ role: 'edit', export: 200, versions: 200, links: 200, rename: 200, sync: 101 });
    expect(await reach(beto, url, id)).toEqual({ role: 'edit', export: 200, versions: 200, links: 403, rename: 200, sync: 101 });
    expect(await reach(lia, url, id)).toEqual({ role: 'view', export: 200, versions: 200, links: 403, rename: 403, sync: 101 });
    expect(await reach(eva, url, id)).toEqual(denied);
    expect(await reach(dani, url, id)).toEqual(denied);
    expect(await reach(gus, url, id)).toEqual(denied);

    expect(await beto.status('DELETE', `/api/cloud/docs/${id}`)).toBe(403);
    expect(await beto.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: null })).toBe(403);
    expect(await carla.status('DELETE', `/api/cloud/docs/${id}`)).toBe(204);
  });

  it('removing a member closes its live connections to the team documents, unless it keeps access another way', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const team = await createTeam(ana);
    const beto = await googleUser(url, 'beto');
    await join(beto, await invite(ana, team.id));
    const betoId = (await beto.json<{ id: string }>('GET', '/api/cloud/me')).id;
    const shared = await createDoc(ana, team.id);
    const linked = await createDoc(ana, team.id);
    const own = await createDoc(beto, team.id);
    const { token } = await ana.json<{ token: string }>('POST', `/api/cloud/docs/${linked.id}/links`, { role: 'edit' }, 201);
    await beto.json('POST', `/api/cloud/links/${token}/open`);

    const kicked = await joined(url, shared.id, beto);
    const viaLink = await joined(url, linked.id, beto);
    const owned = await joined(url, own.id, beto);
    const annaLive = await joined(url, shared.id, ana);
    const closed = closeCode(kicked);

    expect(await beto.status('DELETE', `/api/cloud/teams/${team.id}/members/${(await ana.json<{ id: string }>('GET', '/api/cloud/me')).id}`)).toBe(403);
    expect(await ana.status('DELETE', `/api/cloud/teams/${team.id}/members/${betoId}`)).toBe(204);
    expect(await closed).toBe(1008);
    expect(viaLink.readyState).toBe(viaLink.OPEN);
    expect(owned.readyState).toBe(owned.OPEN);
    expect(annaLive.readyState).toBe(annaLive.OPEN);
    expect(await beto.status('GET', `/api/cloud/docs/${shared.id}`)).toBe(404);
    expect(await joinRoom(url, shared.id, { cookie: beto.cookie })).toBe('403');
    expect(await beto.json<DocSummary>('GET', `/api/cloud/docs/${own.id}`)).toMatchObject({ role: 'owner' });
    expect(await beto.json<TeamSummary[]>('GET', '/api/cloud/teams')).toEqual([]);

    const linkGone = closeCode(viaLink);
    expect(await ana.status('DELETE', `/api/cloud/docs/${linked.id}/links/${token}`)).toBe(204);
    expect(await linkGone).toBe(1008);
  });

  it('revoking a link does not close a team member who also opened it', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const team = await createTeam(ana);
    const beto = await googleUser(url, 'beto');
    await join(beto, await invite(ana, team.id));
    const { id } = await createDoc(ana, team.id);
    const { token } = await ana.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view' }, 201);
    await beto.json('POST', `/api/cloud/links/${token}/open`);
    const live = await joined(url, id, beto);

    expect(await ana.status('DELETE', `/api/cloud/docs/${id}/links/${token}`)).toBe(204);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(live.readyState).toBe(live.OPEN);
  });

  it('the last admin can neither leave nor step down', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const team = await createTeam(ana);
    const anaId = (await ana.json<{ id: string }>('GET', '/api/cloud/me')).id;
    const leave = await ana.send('POST', `/api/cloud/teams/${team.id}/leave`);
    expect(leave.status).toBe(409);
    expect(await leave.json()).toEqual({ error: 'El espacio necesita al menos un admin: nombra otro antes.' });
    expect(await ana.status('PATCH', `/api/cloud/teams/${team.id}/members/${anaId}`, { role: 'member' })).toBe(409);

    const beto = await googleUser(url, 'beto');
    await join(beto, await invite(ana, team.id));
    const betoId = (await beto.json<{ id: string }>('GET', '/api/cloud/me')).id;
    expect(await ana.json<MemberSummary>('PATCH', `/api/cloud/teams/${team.id}/members/${betoId}`, { role: 'admin' })).toMatchObject({ id: betoId, role: 'admin' });
    await Promise.all([
      ana.send('PATCH', `/api/cloud/teams/${team.id}/members/${betoId}`, { role: 'member' }),
      beto.send('PATCH', `/api/cloud/teams/${team.id}/members/${anaId}`, { role: 'member' }),
    ]);
    const roles = (await ana.json<MemberSummary[]>('GET', `/api/cloud/teams/${team.id}/members`)).map((m) => m.role);
    expect(roles).toContain('admin');

    const admin = roles[0] === 'admin' ? ana : beto;
    const other = admin === ana ? beto : ana;
    expect(await other.status('POST', `/api/cloud/teams/${team.id}/leave`)).toBe(204);
    expect(await other.status('GET', `/api/cloud/teams/${team.id}`)).toBe(404);
    expect(await admin.json<TeamSummary>('GET', `/api/cloud/teams/${team.id}`)).toMatchObject({ members: 1 });
  });

  it('invites expire, can be revoked, and are never opened with a personal token', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const team = await createTeam(ana);
    const beto = await googleUser(url, 'beto');
    const created = await invite(ana, team.id, { expiresInDays: 1 });
    expect(Date.parse(created.expiresAt) - Date.now()).toBeGreaterThan(23 * 3_600_000);
    expect(await ana.status('POST', `/api/cloud/teams/${team.id}/invites`, { expiresInDays: 31 })).toBe(400);
    expect(await beto.status('GET', `/api/cloud/teams/${team.id}/invites`)).toBe(404);

    await app?.db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invites.id, created.id));
    const late = await beto.send('POST', `/api/cloud/invites/${tokenOf(created)}/join`);
    expect(late.status).toBe(410);
    expect(await late.json()).toEqual({ error: 'La invitación venció. Pide una nueva.' });
    await app?.cleanup.run();
    expect(await ana.json<InviteSummary[]>('GET', `/api/cloud/teams/${team.id}/invites`)).toEqual([]);

    const fresh = await invite(ana, team.id);
    const { token } = await beto.json<{ token: string }>('POST', '/api/cloud/tokens', { name: 'MCP' }, 201);
    const byToken = await fetch(`${url}/api/cloud/invites/${tokenOf(fresh)}/join`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
    expect(byToken.status).toBe(403);
    expect(await ana.status('DELETE', `/api/cloud/teams/${team.id}/invites/${fresh.id}`)).toBe(204);
    expect(await beto.status('POST', `/api/cloud/invites/${tokenOf(fresh)}/join`)).toBe(404);
    expect(await beto.json<TeamSummary[]>('GET', '/api/cloud/teams')).toEqual([]);
  });

  it('moves documents between spaces: the owner into a team it belongs to, an admin back out', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const beto = await googleUser(url, 'beto');
    const team = await createTeam(ana);
    const foreign = await createTeam(beto, 'Ajeno');
    await join(beto, await invite(ana, team.id));
    const { id } = await createDoc(beto);

    expect(await beto.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: 'nada' })).toBe(404);
    expect(await ana.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: team.id })).toBe(404);
    expect(await beto.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: team.id })).toBe(204);
    expect(await ana.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'edit', team: { id: team.id, name: 'Acme' } });
    const live = await joined(url, id, ana);
    const ownerLive = await joined(url, id, beto);

    const closed = closeCode(live);
    expect(await ana.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: foreign.id })).toBe(404);
    expect(await ana.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: null })).toBe(204);
    expect(await closed).toBe(1008);
    expect(ownerLive.readyState).toBe(ownerLive.OPEN);
    expect(await ana.status('GET', `/api/cloud/docs/${id}`)).toBe(404);
    expect(await beto.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'owner', team: null });

    const gus = await guest(url, 'Gus');
    const guestDoc = await createDoc(gus);
    expect(await gus.status('PUT', `/api/cloud/docs/${guestDoc.id}/team`, { teamId: team.id })).toBe(403);
  });

  it('deleting a team gives its documents back to their owners and closes the members out', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const beto = await googleUser(url, 'beto');
    const team = await createTeam(ana);
    await join(beto, await invite(ana, team.id));
    const { id } = await createDoc(beto, team.id);
    const live = await joined(url, id, ana);
    const closed = closeCode(live);

    expect(await beto.status('DELETE', `/api/cloud/teams/${team.id}`)).toBe(403);
    expect(await ana.status('DELETE', `/api/cloud/teams/${team.id}`)).toBe(204);
    expect(await closed).toBe(1008);
    expect(await beto.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'owner', team: null });
    expect(await ana.json<TeamSummary[]>('GET', '/api/cloud/teams')).toEqual([]);
  });
});

describe('teams (local)', () => {
  it('everyone still sees every document, and teams filter and work as in the cloud', async () => {
    app = await startApp({ mode: 'local' });
    const { url } = app;
    const ana = await localUser(url, 'Ana');
    const beto = await localUser(url, 'Beto');
    const team = await createTeam(ana);
    const { id } = await createDoc(ana, team.id);
    expect(await beto.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'edit', team: { id: team.id, name: 'Acme' } });
    expect(await beto.status('GET', `/api/cloud/docs?team=${team.id}`)).toBe(404);

    await join(beto, await invite(ana, team.id));
    expect((await beto.json<DocSummary[]>('GET', `/api/cloud/docs?team=${team.id}`)).map((d) => d.id)).toEqual([id]);
    const live = await joined(url, id, beto);
    const betoId = (await beto.json<{ id: string }>('GET', '/api/cloud/me')).id;
    expect(await ana.status('DELETE', `/api/cloud/teams/${team.id}/members/${betoId}`)).toBe(204);
    await new Promise((ok) => setTimeout(ok, 100));
    expect(live.readyState).toBe(live.OPEN);
    expect(await beto.json<DocSummary>('GET', `/api/cloud/docs/${id}`)).toMatchObject({ role: 'edit' });
  });
});
