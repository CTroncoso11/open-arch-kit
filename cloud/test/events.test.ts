import { afterEach, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import type { DocSummary } from '../src/docs/docs.service.js';
import { MAX_STREAMS_PER_USER } from '../src/events/events.service.js';
import { Client, createDoc, createTeam, fakeGoogle, googleUser, guest, invite, join, startApp, until } from './helpers.js';

let app: CloudApp | undefined;
const streams: EventStream[] = [];

afterEach(async () => {
  for (const s of streams.splice(0)) s.close();
  await app?.close();
  app = undefined;
});

/** The `event:` names a client's stream received so far, and whether the server ended it. */
interface EventStream {
  status: number;
  contentType: string | null;
  events: string[];
  ended: boolean;
  close(): void;
}

async function listen(c: Client, headers: Record<string, string> = {}): Promise<EventStream> {
  const abort = new AbortController();
  const res = await fetch(`${c.base}/api/cloud/events`, { headers: { cookie: c.cookie, ...headers }, signal: abort.signal });
  const stream: EventStream = { status: res.status, contentType: res.headers.get('content-type'), events: [], ended: false, close: () => abort.abort() };
  streams.push(stream);
  if (!res.ok || !res.body) {
    await res.text();
    stream.ended = true;
    return stream;
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  void (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        for (const block of blocks) for (const line of block.split('\n')) if (line.startsWith('event: ')) stream.events.push(line.slice('event: '.length));
      }
    } catch {
      return;
    } finally {
      stream.ended = true;
    }
  })();
  return stream;
}

const count = (stream: EventStream, n: number): Promise<void> => until(() => stream.events.length >= n, 2000);
const cloudApp = async (): Promise<CloudApp> => (app = await startApp({ mode: 'cloud', google: { clientId: 'id', clientSecret: 's' }, fetch: fakeGoogle }));

describe('per-user events', () => {
  it('a team document reaches the other member at once, and only who lists it', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const beto = await googleUser(url, 'beto');
    const carla = await googleUser(url, 'carla');
    const team = await createTeam(ana);
    const toBeto = await listen(beto);
    const toCarla = await listen(carla);
    expect([toBeto.status, toBeto.contentType]).toEqual([200, 'text/event-stream; charset=utf-8']);

    await join(beto, await invite(ana, team.id));
    await count(toBeto, 1);
    const { id } = await createDoc(ana, team.id);
    await count(toBeto, 2);
    expect(toBeto.events).toEqual(['docs-changed', 'docs-changed']);
    expect((await beto.json<DocSummary[]>('GET', '/api/cloud/docs')).map((d) => d.id)).toEqual([id]);

    await createDoc(carla);
    await count(toCarla, 1);
    expect(toBeto.events).toHaveLength(2);

    await ana.json('PATCH', `/api/cloud/docs/${id}`, { title: 'Pedido 2' });
    await count(toBeto, 3);
    await ana.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: null });
    await count(toBeto, 4);
    await ana.status('PUT', `/api/cloud/docs/${id}/team`, { teamId: team.id });
    await count(toBeto, 5);
    const betoId = (await beto.json<{ id: string }>('GET', '/api/cloud/me')).id;
    await ana.json('PATCH', `/api/cloud/teams/${team.id}/members/${betoId}`, { role: 'admin' });
    await count(toBeto, 6);
    await ana.json('PATCH', `/api/cloud/teams/${team.id}`, { name: 'Acme Norte' });
    await count(toBeto, 7);
    await ana.status('DELETE', `/api/cloud/docs/${id}`);
    await count(toBeto, 8);
    await ana.status('DELETE', `/api/cloud/teams/${team.id}/members/${betoId}`);
    await count(toBeto, 9);
    expect(toCarla.events).toHaveLength(1);
  });

  it('a revoked link takes the document out of the lists of who opened it', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const { id } = await createDoc(ana);
    const { token } = await ana.json<{ token: string }>('POST', `/api/cloud/docs/${id}/links`, { role: 'view' }, 201);
    const gus = await guest(url, 'Gus');
    await gus.json('POST', `/api/cloud/links/${token}/open`);
    const toGus = await listen(gus);
    await ana.status('DELETE', `/api/cloud/docs/${id}/links/${token}`);
    await count(toGus, 1);
  });

  it('needs a session and the server origin; logging out ends the stream', async () => {
    const { url } = await cloudApp();
    expect((await listen(new Client(url))).status).toBe(401);
    const ana = await googleUser(url, 'ana');
    expect((await listen(ana, { origin: 'https://otro.example.com' })).status).toBe(403);
    const toAna = await listen(ana, { origin: url });
    expect(toAna.status).toBe(200);
    await ana.status('POST', '/api/cloud/auth/logout');
    await until(() => toAna.ended, 2000);
  });

  it('one user keeps at most MAX_STREAMS_PER_USER streams: a new one closes the oldest', async () => {
    const { url } = await cloudApp();
    const ana = await googleUser(url, 'ana');
    const first = await listen(ana);
    for (let i = 0; i < MAX_STREAMS_PER_USER; i++) await listen(ana);
    await until(() => first.ended, 2000);
  });

  it('in local mode every user lists every document, so everyone hears of it', async () => {
    app = await startApp();
    const ana = new Client(app.url);
    await ana.json('POST', '/api/cloud/auth/local', { name: 'Ana' });
    const beto = new Client(app.url);
    await beto.json('POST', '/api/cloud/auth/local', { name: 'Beto' });
    const toBeto = await listen(beto);
    await createDoc(ana);
    await count(toBeto, 1);
  });
});
