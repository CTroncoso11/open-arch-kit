import { describe, expect, it } from 'vitest';
import { CloudClient, connectDoc, type DocConnection, type SocketFactory } from './cloud-client.js';
import { OutsideFailure, TRANSIENT_RETRIES } from './effects.js';
import { DOC_ID, FakeServer, FLOW, SERVER } from './mcp/test-fakes.js';

const ROW = { id: 'd1', title: 'T', format: 'json', kind: null, updatedAt: '2026-12-17T10:00:00Z', role: 'owner' };

/** What `fetch` throws when the network fails: the code is in the cause. */
const network = (code: string): TypeError => new TypeError('fetch failed', { cause: Object.assign(new Error(`connect ${code}`), { code }) });

interface Fake {
  client: CloudClient;
  calls: string[];
  waits: number[];
}

/** A client whose server gives `replies` in order, and then the last one again. */
function clientWith(replies: Array<() => Response>, token: string | undefined = 'tk'): Fake {
  const calls: string[] = [];
  const waits: number[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    calls.push(`${init?.method} ${String(input).replace(`${SERVER}/api/cloud/`, '')}`);
    const reply = replies[Math.min(calls.length, replies.length) - 1];
    if (!reply) throw new Error('no reply');
    return reply();
  };
  return { client: new CloudClient({ url: SERVER, ...(token && { token }) }, { fetch, sleep: async (ms) => void waits.push(ms) }), calls, waits };
}

const drops =
  (code: string) =>
  (): Response => {
    throw network(code);
  };
const status = (code: number) => (): Response => new Response('', { status: code });

describe('CloudClient when the server fails', () => {
  it('reads again after a lost connection and an unavailable server, waiting more each time', async () => {
    const { client, waits } = clientWith([drops('ECONNRESET'), status(503), () => Response.json([ROW])]);
    expect(await client.listDocs()).toHaveLength(1);
    expect(waits).toHaveLength(2);
    expect(waits[1]).toBeGreaterThan(waits[0] ?? Infinity);
  });

  it('gives up after the last try and says why', async () => {
    const { client, calls } = clientWith([drops('ECONNREFUSED')]);
    await expect(client.listDocs()).rejects.toThrow(`No se pudo conectar a ${SERVER}: connect ECONNREFUSED`);
    expect(calls).toHaveLength(TRANSIENT_RETRIES + 1);
  });

  it.each([400, 403, 404, 500])('does not insist after HTTP %i', async (code) => {
    const { client, calls, waits } = clientWith([status(code)]);
    await expect(client.listDocs()).rejects.toThrow(`HTTP ${code}`);
    expect([calls.length, waits.length]).toEqual([1, 0]);
  });

  it('creates a document again only when the server never got the request', async () => {
    const lost = clientWith([drops('ECONNRESET'), () => Response.json({ id: 'x' })]);
    await expect(lost.client.createDoc('T', 'json', {})).rejects.toThrow('ECONNRESET');
    expect(lost.calls).toHaveLength(1);
    const unavailable = clientWith([status(502), () => Response.json({ id: 'x' })]);
    await expect(unavailable.client.createDoc('T', 'json', {})).rejects.toThrow('HTTP 502');
    expect(unavailable.calls).toHaveLength(1);
    const refused = clientWith([drops('ECONNREFUSED'), () => Response.json({ id: 'x' })]);
    expect(await refused.client.createDoc('T', 'json', {})).toBe('x');
  });

  it('logs in again once when the session expired', async () => {
    const login = (): Response => new Response('{}', { headers: { 'set-cookie': 'oak_session=s; Path=/' } });
    const { client, calls } = clientWith([login, status(401), login, () => Response.json([ROW])], '');
    expect(await client.listDocs()).toHaveLength(1);
    expect(calls).toEqual(['POST auth/local', 'GET docs', 'POST auth/local', 'GET docs']);
    const rejected = clientWith([login, status(401), login, status(401)], '');
    await expect(rejected.client.listDocs()).rejects.toThrow('HTTP 401');
    expect(rejected.calls).toHaveLength(4);
  });

  it('does not log in over and over when the login itself is refused', async () => {
    const { client, calls } = clientWith([status(401)], '');
    await expect(client.listDocs()).rejects.toThrow('No se pudo entrar');
    expect(calls).toHaveLength(1);
  });
});

describe('rooms when the connection fails', () => {
  const failing =
    (transient: boolean): SocketFactory =>
    (_url, _headers, on) => {
      queueMicrotask(() => on.error(new OutsideFailure({ message: 'caída', transient })));
      return { send: () => undefined, close: () => undefined };
    };

  function room(times: number, transient: boolean): { client: CloudClient; joins: () => number; server: FakeServer } {
    const server = new FakeServer(FLOW);
    let joins = 0;
    const socket: SocketFactory = (...args) => (++joins <= times ? failing(transient) : server.socket)(...args);
    return { client: new CloudClient({ url: SERVER, token: 'tk' }, { socket, sleep: async () => undefined }), joins: () => joins, server };
  }

  it('joins again after a passing failure, not after a refusal', async () => {
    const passing = room(2, true);
    expect(await passing.client.inRoom(DOC_ID, undefined, () => 'hecho')).toBe('hecho');
    expect(passing.joins()).toBe(3);
    const refused = room(1, false);
    await expect(refused.client.inRoom(DOC_ID, undefined, () => 'hecho')).rejects.toThrow('caída');
    expect(refused.joins()).toBe(1);
  });

  it('runs the work once even if it fails, keeps its error and leaves the room', async () => {
    const { client, joins } = room(0, true);
    const wrong = new OutsideFailure({ message: 'a medias', transient: true });
    let runs = 0;
    let conn: DocConnection | undefined;
    const work = async (c: DocConnection): Promise<void> => {
      conn = c;
      runs++;
      throw wrong;
    };
    await expect(client.inRoom(DOC_ID, undefined, work)).rejects.toBe(wrong);
    expect([runs, joins()]).toEqual([1, 1]);
    await expect(conn?.flush()).rejects.toThrow('cerrada');
  });

  it('does not wait forever for a server that stops answering', async () => {
    const server = new FakeServer(FLOW);
    let deaf = false;
    const socket: SocketFactory = (url, headers, on) => {
      const real = server.socket(url, headers, { ...on, message: (data) => (deaf ? undefined : on.message(data)) });
      return real;
    };
    const conn = connectDoc(SERVER, DOC_ID, {}, { socket, timeoutMs: 60 });
    await conn.synced;
    await conn.flush();
    deaf = true;
    await expect(conn.flush()).rejects.toThrow(`no confirmó los cambios del documento ${DOC_ID}`);
    conn.close();
  });
});
