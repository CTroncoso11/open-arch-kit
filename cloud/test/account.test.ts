import { eq } from 'drizzle-orm';
import WebSocket from 'ws';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { TicketsService } from '../src/auth/tickets.service.js';
import { documents, sessions, users } from '../src/db/schema.js';
import { Client, closeCode, createDoc, createTeam, googleUser, guest, invite, join, joinRoom } from './helpers.js';
import { API, at, author, idOf, publish, startCloud } from './packages-helpers.js';

const ME = `${API}/me`;

let app: CloudApp;
beforeEach(async () => {
  app = await startCloud();
});
afterEach(() => {
  vi.restoreAllMocks();
  return app.close();
});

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

  it('puts out what its apps are doing', async () => {
    const seen = vi.spyOn(TicketsService.prototype, 'find');
    const ana = await googleUser(app.url, 'ana');
    const beto = await googleUser(app.url, 'beto');
    const tickets = seen.mock.contexts[0] as TicketsService | undefined;
    if (!tickets) throw new Error('nobody asked for a ticket');
    const inside = async (c: Client): Promise<{ me: () => Promise<number>; out: AbortSignal; end: () => void }> => {
      const [user] = await app.db.select().from(users).where(eq(users.id, await idOf(c)));
      if (!user) throw new Error('no account');
      return new Promise((ok) => {
        void tickets.lend({ id: 'app', user }, (ticket, out) => {
          const me = async (): Promise<number> => (await fetch(`${app.url}${ME}`, { headers: { authorization: `Bearer ${ticket}` } })).status;
          return new Promise<void>((end) => ok({ me, out, end }));
        });
      });
    };
    const [hers, his] = [await inside(ana), await inside(beto)];
    expect([await hers.me(), await his.me()]).toEqual([200, 200]);

    expect(await ana.status('DELETE', ME)).toBe(204);

    expect([hers.out.aborted, his.out.aborted]).toEqual([true, false]);
    expect([await hers.me(), await his.me()]).toEqual([401, 200]);
    hers.end();
    his.end();
  });

  it('goes on with what is left when it is asked again after a failure', async () => {
    const [ana, beto] = [await googleUser(app.url, 'ana'), await googleUser(app.url, 'beto')];
    const team = await createTeam(ana);
    await join(beto, await invite(ana, team.id, { role: 'admin' }));
    const { id: shared } = await createDoc(ana, team.id);
    const { id: own } = await createDoc(ana);
    const id = await idOf(ana);
    vi.spyOn(app.rooms, 'evictAround').mockRejectedValueOnce(new Error('the database does not answer'));

    expect(await ana.status('DELETE', ME)).toBe(500);
    expect((await ana.json<{ id: string }[]>('GET', `${API}/docs`)).map((doc) => doc.id)).toEqual([own]);
    expect(await ana.status('DELETE', ME)).toBe(204);

    expect(await app.db.select().from(users).where(eq(users.id, id))).toEqual([]);
    expect(await beto.status('GET', `${API}/docs/${shared}`)).toBe(200);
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
