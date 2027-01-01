import { afterEach, describe, expect, it } from 'vitest';
import { setAgentClientName } from './agent-identity.js';
import { AGENT_USER, CloudClient, MAX_NAME, RATE_LIMIT_RETRIES, connectDoc, docUrl, homeUrl, retryAfterMs, type SocketFactory } from './cloud-client.js';
import { speakIn } from './i18n/request-lang.js';
import { DOC_ID, FakeServer, FLOW } from './mcp/test-fakes.js';
import { storedMessage } from './sync/protocol.js';

const SERVER = 'http://oak.test:4999';
const ROW = { id: 'd1', title: 'T', format: 'json', kind: null, updatedAt: '2026-12-17T10:00:00Z', role: 'owner' };

describe('CloudClient', () => {
  it('logs in with a name the server takes and passes on its reason for a 400, without the token hint', async () => {
    const names: unknown[] = [];
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      const body: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
      names.push(typeof body === 'object' && body !== null && 'name' in body ? body.name : undefined);
      return Response.json({ error: 'Nombre inválido.' }, { status: 400 });
    };
    const client = new CloudClient({ url: SERVER }, { fetch, name: `Conector · ${'x'.repeat(200)}` });
    const err: unknown = await client.listDocs().catch((e: unknown) => e);
    expect(String(names[0]).length).toBe(MAX_NAME);
    expect(err).toBeInstanceOf(Error);
    expect(err instanceof Error && err.message).toBe(`No se pudo entrar a ${SERVER} (HTTP 400): Nombre inválido.`);
  });

  it('asks the server for its reasons in the language of the process, and only in REST', async () => {
    const cookies: (string | null)[] = [];
    const fetch: typeof globalThis.fetch = async (_input, init) => {
      cookies.push(new Headers(init?.headers).get('cookie'));
      return Response.json({ error: 'No.' }, { status: 403 });
    };
    const list = (): Promise<unknown> => new CloudClient({ url: SERVER, token: 'tk' }, { fetch }).listDocs();
    await expect(speakIn('en', list)).rejects.toThrow('the server answered HTTP 403: No.');
    await expect(speakIn('es', list)).rejects.toThrow('el servidor respondió HTTP 403: No.');
    expect(cookies).toEqual(['oak-lang=en', null]);
  });

  it('waits what the server asks after a 429 and goes on', async () => {
    const waits: number[] = [];
    let calls = 0;
    const fetch: typeof globalThis.fetch = async () => (++calls < 3 ? new Response('', { status: 429, headers: { 'retry-after': '2' } }) : Response.json([ROW]));
    const client = new CloudClient({ url: SERVER, token: 'tk' }, { fetch, sleep: async (ms) => void waits.push(ms) });
    expect((await client.listDocs()).map((d) => d.id)).toEqual(['d1']);
    expect(waits).toEqual([2000, 2000]);
  });

  it('gives up after the last retry', async () => {
    let calls = 0;
    const fetch: typeof globalThis.fetch = async () => {
      calls++;
      return new Response('', { status: 429 });
    };
    const client = new CloudClient({ url: SERVER, token: 'tk' }, { fetch, sleep: async () => undefined });
    await expect(client.listDocs()).rejects.toThrow('HTTP 429');
    expect(calls).toBe(RATE_LIMIT_RETRIES + 1);
  });

  it('reads Retry-After as seconds or a date, else waits a minute', () => {
    expect(retryAfterMs('3')).toBe(3000);
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4_000)).toBe(6000);
    expect(retryAfterMs(null)).toBe(60_000);
    expect(retryAfterMs('99999')).toBe(300_000);
  });
});

interface Call {
  method: string;
  url: string;
  body: unknown;
}

function recording(replies: Record<string, unknown>): { fetch: typeof globalThis.fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input).replace(SERVER, '');
    calls.push({ method: init?.method ?? 'GET', url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
    return Response.json(replies[url] ?? {});
  };
  return { fetch, calls };
}

describe('CloudClient endpoints', () => {
  it('reads one document, its versions and a version content', async () => {
    const { fetch, calls } = recording({
      '/api/cloud/docs/d%201': ROW,
      '/api/cloud/docs/d%201/versions': [{ id: 'v1', name: 'Uno', auto: false, createdAt: 'ayer', author: null }],
      '/api/cloud/docs/d%201/versions/v1': { content: { type: 'flow', nodes: [] } },
    });
    const client = new CloudClient({ url: SERVER, token: 'tk' }, { fetch });
    expect((await client.getDoc('d 1')).role).toBe('owner');
    expect((await client.listVersions('d 1')).map((v) => v.name)).toEqual(['Uno']);
    expect(await client.versionContent('d 1', 'v1')).toEqual({ type: 'flow', nodes: [] });
    expect(calls.map((c) => c.method)).toEqual(['GET', 'GET', 'GET']);
  });

  it('saves a version by name', async () => {
    const { fetch, calls } = recording({ '/api/cloud/docs/d1/versions': { id: 'v9' } });
    const client = new CloudClient({ url: SERVER, token: 'tk' }, { fetch });
    expect(await client.saveVersion('d1', 'Antes del cambio')).toEqual({ id: 'v9' });
    expect(calls).toEqual([{ method: 'POST', url: '/api/cloud/docs/d1/versions', body: { name: 'Antes del cambio' } }]);
  });

  it('deletes a document, which the server answers with nothing', async () => {
    const calls: Array<[string | undefined, string]> = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      calls.push([init?.method, String(input)]);
      return new Response(null, { status: 204 });
    };
    await expect(new CloudClient({ url: SERVER, token: 'tk' }, { fetch }).deleteDoc('d 1')).resolves.toBeUndefined();
    expect(calls).toEqual([['DELETE', `${SERVER}/api/cloud/docs/d%201`]]);
  });

  it('a delete that finds nothing is done: the answer of the try before was lost', async () => {
    const client = (status: number) => new CloudClient({ url: SERVER, token: 'tk' }, { fetch: async () => Response.json({ error: 'No.' }, { status }) });
    await expect(client(404).deleteDoc('d1')).resolves.toBeUndefined();
    await expect(client(403).deleteDoc('d1')).rejects.toThrow('No.');
  });

  it('makes a link with its role, and with an end only when it has one', async () => {
    const url = `${SERVER}/#/s/abc`;
    const { fetch, calls } = recording({ '/api/cloud/docs/d1/links': { token: 'abc', url } });
    const client = new CloudClient({ url: SERVER, token: 'tk' }, { fetch });
    expect(await client.shareDoc('d1', 'view')).toBe(url);
    expect(await client.shareDoc('d1', 'edit', 7)).toBe(url);
    expect(calls.map(({ method, body }) => [method, body])).toEqual([
      ['POST', { role: 'view' }],
      ['POST', { role: 'edit', expiresInDays: 7 }],
    ]);
  });

  it('knows where a person opens the list and a document', () => {
    expect([homeUrl(SERVER), homeUrl(`${SERVER}/`)]).toEqual([`${SERVER}/#/`, `${SERVER}/#/`]);
    expect(docUrl(SERVER, 'd 1')).toBe(`${SERVER}/#/d/d%201`);
  });

  it('lists teams, members and invites', async () => {
    const { fetch } = recording({
      '/api/cloud/teams': [{ id: 't1', name: 'Equipo', role: 'admin', members: 2, createdAt: 'hoy' }],
      '/api/cloud/teams/t1/members': [{ id: 'u1', name: 'Ana', kind: 'google', role: 'member', joinedAt: 'hoy' }],
      '/api/cloud/teams/t1/invites': [{ id: 'i1', role: 'member', createdAt: 'hoy', expiresAt: 'mañana' }],
    });
    const client = new CloudClient({ url: SERVER, token: 'tk' }, { fetch });
    expect((await client.listTeams())[0]?.name).toBe('Equipo');
    expect((await client.teamMembers('t1'))[0]?.name).toBe('Ana');
    expect((await client.teamInvites('t1'))[0]?.id).toBe('i1');
  });
});

describe('AGENT_USER', () => {
  afterEach(() => setAgentClientName(undefined));

  it('carries the MCP client name and a fixed id', () => {
    setAgentClientName('Cursor');
    expect({ ...AGENT_USER }).toMatchObject({ id: 'agent', name: 'Agente · Cursor' });
  });
});

it('does not say that the changes are safe while the server could not store them', async () => {
  const server = new FakeServer(FLOW);
  let say = (_message: Uint8Array): void => undefined;
  const socket: SocketFactory = (url, headers, on) => {
    say = on.message;
    return server.socket(url, headers, on);
  };
  const lost = connectDoc(SERVER, DOC_ID, {}, { socket, timeoutMs: 80 });
  await lost.synced;
  say(storedMessage(false));
  await expect(lost.flush()).rejects.toThrow('no pudo guardar');
  lost.close();

  const late = connectDoc(SERVER, DOC_ID, {}, { socket, timeoutMs: 2000 });
  await late.synced;
  say(storedMessage(false));
  let isDone = false;
  const waiting = late.flush().then(() => (isDone = true));
  await new Promise((ok) => setTimeout(ok, 50));
  expect(isDone).toBe(false);
  say(storedMessage(true));
  await waiting;
  late.close();
});
