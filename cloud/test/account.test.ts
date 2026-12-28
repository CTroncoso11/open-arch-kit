import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { documents, sessions, users } from '../src/db/schema.js';
import { Client, closeCode, createDoc, createTeam, googleUser, guest, invite, join, joinRoom } from './helpers.js';
import { API, at, author, idOf, publish, startCloud } from './packages-helpers.js';

const ME = `${API}/me`;

let app: CloudApp;
beforeEach(async () => {
  app = await startCloud();
});
afterEach(() => app.close());

describe('deleting an account', () => {
  it('takes its diagrams, its sessions and its packages, and leaves the public ones', async () => {
    const ana = await author(app, 'ana', 'acme');
    const phone = await googleUser(app.url, 'ana');
    const id = await idOf(ana);
    const { id: docId } = await createDoc(ana);
    await publish(ana, 'acme/mine', { level: 'private' });
    await publish(ana, 'acme/open');
    const room = await joinRoom(app.url, docId, { cookie: phone.cookie });
    if (!(room instanceof WebSocket)) throw new Error(`the room answered ${room}`);
    const closed = closeCode(room);

    expect(await ana.status('DELETE', ME)).toBe(204);

    expect(ana.cookie).toBe('');
    expect(await closed).toBe(1000);
    expect(await phone.status('GET', ME)).toBe(401);
    expect(await app.db.select().from(users).where(eq(users.id, id))).toEqual([]);
    expect(await app.db.select().from(sessions).where(eq(sessions.userId, id))).toEqual([]);
    expect(await app.db.select().from(documents).where(eq(documents.id, docId))).toEqual([]);
    expect(await new Client(app.url).status('GET', at('acme/mine'))).toBe(404);
    expect(await new Client(app.url).status('GET', at('acme/open'))).toBe(200);
    expect(await idOf(await googleUser(app.url, 'ana'))).not.toBe(id);
  });

  it('gives the diagrams of a team to another admin', async () => {
    const [ana, beto, carla] = [await googleUser(app.url, 'ana'), await googleUser(app.url, 'beto'), await googleUser(app.url, 'carla')];
    const team = await createTeam(ana);
    await join(beto, await invite(ana, team.id));
    await join(carla, await invite(ana, team.id, { role: 'admin' }));
    const alone = await createTeam(ana, 'Alone');
    const { id: docId } = await createDoc(ana, team.id);
    const { id: lost } = await createDoc(ana, alone.id);

    expect(await ana.status('DELETE', ME)).toBe(204);

    expect(await app.db.select({ ownerId: documents.ownerId }).from(documents).where(eq(documents.id, docId))).toEqual([{ ownerId: await idOf(carla) }]);
    expect(await beto.status('GET', `${API}/docs/${docId}`)).toBe(200);
    expect(await app.db.select().from(documents).where(eq(documents.id, lost))).toEqual([]);
  });

  it('changes nothing while a team depends on it', async () => {
    const [ana, beto] = [await googleUser(app.url, 'ana'), await googleUser(app.url, 'beto')];
    const alone = await createTeam(ana, 'Alone');
    const team = await createTeam(ana, 'Zeta');
    await join(beto, await invite(ana, team.id));
    const res = await ana.send('DELETE', ME);
    expect(res.status).toBe(409);
    expect(await res.text()).toContain('Zeta');
    expect((await ana.json<{ id: string }[]>('GET', `${API}/teams`)).map((each) => each.id).sort()).toEqual([alone.id, team.id].sort());
  });

  it('is only for a Google account in its browser', async () => {
    expect(await new Client(app.url).status('DELETE', ME)).toBe(401);
    expect(await (await guest(app.url, 'Gus')).status('DELETE', ME)).toBe(403);
    const ana = await googleUser(app.url, 'ana');
    const { token } = await ana.json<{ token: string }>('POST', `${API}/tokens`, { name: 'cli' }, 201);
    const res = await fetch(`${app.url}${ME}`, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(403);
    expect(await ana.status('GET', ME)).toBe(200);
  });
});
