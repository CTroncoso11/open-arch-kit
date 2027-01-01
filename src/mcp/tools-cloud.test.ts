import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as Y from 'yjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { speakUsually } from '../i18n/request-lang.js';
import { jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { AGENT_USER, CloudClient, connectDoc, type DocConnection, type SocketFactory } from '../cloud-client.js';
import type { LinkOptions, LinkResult } from '../link/index.js';
import { checkDoc } from './document.js';
import { editRoom } from './room-edit.js';
import { DOC_ID, FLOW, FakeServer, SERVER, agentState, call, isAgent, text, tick } from './test-fakes.js';
import { registerCloudLinkTool } from './tools-cloud-link.js';
import { greetServer, registerCloudTools } from './tools-cloud.js';

speakUsually('en');

const LINKED: Omit<LinkResult, 'repo'> = {
  docs: [
    { key: 'arch', id: 'l1', title: 'repo · Arquitectura', created: true },
    { key: 'classes', id: 'l2', title: 'repo · Clases', created: false, proposed: 3 },
    { key: 'er', id: 'l3', title: 'repo · Datos', created: false, proposed: 0 },
    { key: 'classes:a', id: 'l4', title: 'repo · Clases · a', created: false, unreadable: true },
  ],
  obsolete: [{ key: 'classes:b', id: 'l5', title: 'repo · Clases · b', created: false }],
  summary: '',
  runs: 1,
};
const runLink = vi.fn(async (options: LinkOptions): Promise<LinkResult> => ({ ...LINKED, repo: options.repo }));

const sync = jsonSync(Y);

interface FetchCall {
  url: string;
  method: string;
  headers: Headers;
  body?: unknown;
}

const ROWS = [{ id: DOC_ID, title: 'Pedido', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role: 'owner' }];

function fakeFetch(calls: FetchCall[]): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? 'GET', headers, ...(typeof init?.body === 'string' && { body: JSON.parse(init.body) }) });
    if (url.endsWith('/api/cloud/docs') && init?.method === 'POST') return Response.json({ id: 'new1' }, { status: 201 });
    if (url.endsWith('/api/cloud/auth/local')) return new Response('{}', { headers: { 'set-cookie': 'oak_session=s3cret; HttpOnly; Path=/' } });
    if (url.endsWith('/api/cloud/docs')) {
      const authorized = headers.get('cookie')?.split('; ').includes('oak_session=s3cret') || headers.get('authorization') === 'Bearer tk';
      return authorized ? Response.json(ROWS) : new Response('', { status: 401 });
    }
    return new Response('', { status: 404 });
  };
}

const opened: Array<{ close(): Promise<void> }> = [];
const rooms: DocConnection[] = [];
const servers: FakeServer[] = [];

async function startTools(env: NodeJS.ProcessEnv, server: FakeServer, calls: FetchCall[] = [], agentStayMs = 0): Promise<{ client: Client; registered: boolean }> {
  servers.push(server);
  const mcp = new McpServer({ name: 'cloud-test', version: '0.0.0' });
  mcp.registerTool('ping', { description: 'ping' }, () => ({ content: [{ type: 'text', text: 'pong' }] }));
  const registered = registerCloudTools(mcp, env, { fetch: fakeFetch(calls), socket: server.socket, agentStayMs });
  registerCloudLinkTool(mcp, env, { runLink });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'cloud-test-client', version: '0.0.0' });
  await Promise.all([mcp.connect(serverSide), client.connect(clientSide)]);
  opened.push(client, mcp);
  return { client, registered };
}

afterEach(async () => {
  for (const room of rooms.splice(0)) room.close();
  for (const server of servers.splice(0)) server.destroy();
  await Promise.all(opened.splice(0).map((o) => o.close()));
  runLink.mockClear();
});

describe('greeting of the server', () => {
  const greet = async (env: NodeJS.ProcessEnv, answer: () => Response): Promise<{ calls: FetchCall[]; lines: string[] }> => {
    const calls: FetchCall[] = [];
    const lines: string[] = [];
    const fetch: typeof globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET', headers: new Headers(init?.headers) });
      return answer();
    };
    await greetServer(env, { fetch, sleep: async () => undefined }, (line) => lines.push(line));
    return { calls, lines };
  };

  it('uses the token once and says nothing', async () => {
    const { calls, lines } = await greet({ OAK_SERVER_URL: SERVER, OAK_TOKEN: 'tk' }, () => Response.json({}));
    expect(calls.map((c) => [c.method, new URL(c.url).pathname, c.headers.get('authorization')])).toEqual([['GET', '/api/cloud/me', 'Bearer tk']]);
    expect(lines).toEqual([]);
  });

  it('stays quiet without a server or without a token', async () => {
    expect((await greet({}, () => Response.json({}))).calls).toEqual([]);
    expect((await greet({ OAK_SERVER_URL: SERVER }, () => Response.json({}))).calls).toEqual([]);
  });

  it('never fails: a refused token goes to the log, without the token', async () => {
    const { lines } = await greet({ OAK_SERVER_URL: SERVER, OAK_TOKEN: 'oak_secret' }, () => new Response('', { status: 401 }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('401');
    expect(lines[0]).not.toContain('oak_secret');
  });
});

describe('cloud tools', () => {
  it('are not registered without OAK_SERVER_URL', async () => {
    const { client, registered } = await startTools({}, new FakeServer(FLOW));
    expect(registered).toBe(false);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(['ping']);
  });

  it('lists documents after logging in as Claude in local mode', async () => {
    const calls: FetchCall[] = [];
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, new FakeServer(FLOW), calls);
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['cloud_list_docs', 'cloud_read_doc', 'cloud_edit_doc', 'cloud_link_repo']));
    const res = await call(client, 'cloud_list_docs');
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({ docs: [{ id: DOC_ID, title: 'Pedido', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', role: 'owner', url: `${SERVER}/#/d/${DOC_ID}` }] });
    expect(JSON.parse(text(res))).toEqual(res.structuredContent);
    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual(['POST /api/cloud/auth/local', 'GET /api/cloud/docs']);
  });

  it('creates a diagram in the account and gives its link', async () => {
    const calls: FetchCall[] = [];
    const { client } = await startTools({ OAK_SERVER_URL: SERVER, OAK_TOKEN: 'tk' }, new FakeServer(FLOW), calls);
    const res = await call(client, 'cloud_create_doc', { text: 'flow right\ntitle "Orders"\na "A"\nb "B"\na -> b\n', title: 'My orders' });
    expect(res.structuredContent).toEqual({ id: 'new1', title: 'My orders', type: 'flow', url: `${SERVER}/#/d/new1`, issues: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: 'POST', body: { title: 'My orders', format: 'oak', content: { type: 'flow' } } });
    await call(client, 'cloud_create_doc', { spec: FLOW });
    expect(calls[1]?.body).toMatchObject({ title: 'Pedido', format: 'json', content: FLOW });
  });

  it('creates nothing when the diagram is wrong', async () => {
    const calls: FetchCall[] = [];
    const { client } = await startTools({ OAK_SERVER_URL: SERVER, OAK_TOKEN: 'tk' }, new FakeServer(FLOW), calls);
    expect((await call(client, 'cloud_create_doc', { spec: { ...FLOW, edges: [{ from: 'a', to: 'nope' }] } })).isError).toBe(true);
    expect((await call(client, 'cloud_create_doc', {})).isError).toBe(true);
    expect(calls).toEqual([]);
  });

  it('sends the personal token as a header in REST and in the room, never in the URL', async () => {
    const calls: FetchCall[] = [];
    const server = new FakeServer(FLOW);
    const { client } = await startTools({ OAK_SERVER_URL: SERVER, OAK_TOKEN: 'tk' }, server, calls);
    expect((await call(client, 'cloud_list_docs')).isError).toBeFalsy();
    await call(client, 'cloud_read_doc', { id: DOC_ID });
    expect(calls.map((c) => c.headers.get('authorization'))).toEqual(['Bearer tk']);
    expect(server.connections[0]?.url).toBe('ws://oak.test:4999/sync/d1');
    expect(server.connections[0]?.headers.authorization).toBe('Bearer tk');
  });

  it('stays in the room for a while after an edit, pointing at what it changed', async () => {
    const server = new FakeServer(FLOW);
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, server, [], 80);
    const ops = [
      { op: 'command', name: 'style', args: { ids: ['b'], fill: '#ffffff' } },
      { op: 'command', name: 'add_node', args: { id: 'c', label: 'C' } },
    ];
    const res = await call(client, 'cloud_edit_doc', { id: DOC_ID, ops });
    expect(res.isError, text(res)).toBeFalsy();
    await tick();
    expect(agentState(server.awareness.getStates())).toMatchObject({ user: { id: AGENT_USER.id }, selection: ['b', 'c'] });
    await new Promise((done) => setTimeout(done, 150));
    expect(server.hasAgent()).toBe(false);
  });

  it('passes on the reason of a server error', async () => {
    const refusing: typeof fetch = async () => Response.json({ error: 'No tienes acceso a este documento.' }, { status: 403 });
    const client = new CloudClient({ url: SERVER, token: 'tk' }, { fetch: refusing });
    await expect(client.listDocs()).rejects.toThrow('GET /api/cloud/docs: the server answered HTTP 403: No tienes acceso a este documento.');
  });

  it('reads the live document through the room', async () => {
    const server = new FakeServer(FLOW);
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, server);
    const res = await call(client, 'cloud_read_doc', { id: DOC_ID });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({ id: DOC_ID, title: 'Pedido', type: 'flow', format: 'json', text: JSON.stringify(FLOW, null, 2) });
    expect(server.connections[0]?.headers.cookie).toBe('oak_session=s3cret');
  });

  it('edits as Claude, visible in the room, and converges with a concurrent human edit', async () => {
    const server = new FakeServer(FLOW);
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, server);
    const human = connectDoc(SERVER, DOC_ID, {}, { socket: server.socket, user: { id: 'u1', name: 'Ana', color: '#336699' } });
    rooms.push(human);
    await human.synced;
    const humanSawClaude: boolean[] = [];
    human.awareness.on('change', () => humanSawClaude.push([...human.awareness.getStates().values()].some(isAgent)));

    const pending = call(client, 'cloud_edit_doc', {
      id: DOC_ID,
      ops: [
        { op: 'set', id: 'b', fields: { label: 'Beta' } },
        { op: 'add', to: 'nodes', item: { id: 'c', label: 'C' } },
      ],
    });
    const nodes = human.doc.getMap('doc').get('nodes');
    const first = nodes instanceof Y.Array ? nodes.get(0) : undefined;
    if (!(first instanceof Y.Map)) throw new Error('nodes.0 should be a Y.Map');
    first.set('label', 'Alfa');

    const res = await pending;
    expect(res.isError, text(res)).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ id: DOC_ID, changed: true, type: 'flow', title: 'Pedido', done: [{ command: 'set', ids: ['b'] }, { command: 'add', ids: ['c'] }] });
    await human.flush();
    await tick();

    const expected = { ...FLOW, nodes: [{ id: 'a', label: 'Alfa' }, { id: 'b', label: 'Beta' }, { id: 'c', label: 'C' }] };
    expect(sync.readDoc(server.doc)).toEqual(expected);
    expect(sync.readDoc(human.doc)).toEqual(expected);
    expect(server.agentPresentOnUpdate).toContain(true);
    expect(humanSawClaude).toEqual([true, true, false]);
    expect(server.hasAgent()).toBe(false);
    expect([...human.awareness.getStates().values()].some(isAgent)).toBe(false);
  });

  it('gives movement to a live document with commands, and explains it', async () => {
    const server = new FakeServer(FLOW);
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, server);
    const command = (name: string, args: Record<string, unknown>) => ({ op: 'command', name, args });
    const ops = [
      command('motion_define', { action: 'set', name: 'latido', durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.1 }] }),
      command('packet_define', { action: 'set_packet', name: 'pedido', packet: { label: 'Pedido' } }),
      command('animation_edit', { action: 'add_step', ids: ['a'], label: 'Sale' }),
    ];
    const res = await call(client, 'cloud_edit_doc', { id: DOC_ID, ops });
    expect(res.isError, text(res)).toBeFalsy();
    expect(sync.readDoc(server.doc)).toMatchObject({ format: 2, motions: { latido: { durationMs: 600 } }, packets: { pedido: { label: 'Pedido' } }, animate: { steps: [{ label: 'Sale' }] } });
    const explained = await call(client, 'cloud_read_doc', { id: DOC_ID, explain: 'packet pedido' });
    expect(explained.structuredContent).toEqual({ id: DOC_ID, explain: expect.anything() });
    expect(text(explained)).toContain('Pedido');
    const wrong = await call(client, 'cloud_read_doc', { id: DOC_ID, explain: 'motion latdo' });
    expect(wrong.isError).toBe(true);
    expect(text(wrong)).toContain('latido');
  });

  it('keeps human edits that arrive while the agent validates its change', async () => {
    const server = new FakeServer(FLOW);
    const agent = connectDoc(SERVER, DOC_ID, {}, { socket: server.socket, user: AGENT_USER });
    const human = connectDoc(SERVER, DOC_ID, {}, { socket: server.socket });
    rooms.push(agent, human);
    await Promise.all([agent.synced, human.synced]);
    const label = (doc: Y.Doc, at: number): unknown => {
      const node: unknown = sync.readDoc(doc).nodes;
      return Array.isArray(node) && typeof node[at] === 'object' && node[at] !== null && 'label' in node[at] ? node[at].label : undefined;
    };
    const humanEditsDuringCheck: typeof checkDoc = async (doc, refs) => {
      const nodes = human.doc.getMap('doc').get('nodes');
      const second = nodes instanceof Y.Array ? nodes.get(1) : undefined;
      if (!(second instanceof Y.Map)) throw new Error('nodes.1 should be a Y.Map');
      second.set('label', 'Humano');
      await human.flush();
      await vi.waitFor(() => expect(label(agent.doc, 1)).toBe('Humano'));
      return checkDoc(doc, refs);
    };
    await editRoom(agent, DOC_ID, [{ op: 'set', id: 'a', fields: { label: 'Agente' } }], humanEditsDuringCheck);
    await vi.waitFor(() => expect(label(server.doc, 0)).toBe('Agente'));
    expect(label(server.doc, 1)).toBe('Humano');
  });

  it('puts back its positions when a person created them at the same time and won', async () => {
    const start = sync.docFromJson(FLOW);
    const docWith = (clientID: number): Y.Doc => {
      const doc = new Y.Doc();
      doc.clientID = clientID;
      Y.applyUpdate(doc, Y.encodeStateAsUpdate(start));
      return doc;
    };
    const agentDoc = docWith(1);
    const human = docWith(2);
    human.transact(() => sync.applyChanges(human.getMap('doc'), FLOW, { ...FLOW, positions: { b: { x: 5, y: 5 } } }));
    const exchange = async (): Promise<void> => {
      Y.applyUpdate(human, Y.encodeStateAsUpdate(agentDoc, Y.encodeStateVector(human)));
      Y.applyUpdate(agentDoc, Y.encodeStateAsUpdate(human, Y.encodeStateVector(agentDoc)));
    };
    const conn: DocConnection = { doc: agentDoc, awareness: new awarenessProtocol.Awareness(agentDoc), synced: Promise.resolve(), flush: exchange, close: () => undefined };
    await editRoom(conn, DOC_ID, [{ op: 'move', id: 'a', x: 10, y: 20 }]);
    conn.awareness.destroy();
    expect(sync.readDoc(human).positions).toEqual({ a: { x: 10, y: 20 }, b: { x: 5, y: 5 } });
    expect(sync.readDoc(agentDoc)).toEqual(sync.readDoc(human));
  });

  it('rejects an invalid edit without touching the room', async () => {
    const server = new FakeServer(FLOW);
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, server);
    const res = await call(client, 'cloud_edit_doc', { id: DOC_ID, ops: [{ op: 'set', id: 'nada', fields: { label: 'x' } }] });
    expect(res.isError).toBe(true);
    expect(text(res)).toMatch(/element.*nada/);
    expect(sync.readDoc(server.doc)).toEqual(FLOW);
  });

  it('offers the data model (er) as a connector option', async () => {
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, new FakeServer(FLOW));
    const tool = (await client.listTools()).tools.find((t) => t.name === 'cloud_link_repo');
    expect(tool?.inputSchema.properties?.only).toMatchObject({ enum: ['arch', 'classes', 'er'] });
    const res = await call(client, 'cloud_link_repo', { repo: 'D:/repo', only: 'er' });
    expect(res.isError, text(res)).toBeFalsy();
    expect(runLink).toHaveBeenCalledWith(expect.objectContaining({ only: 'er' }));
  });

  it('runs the local connector against the server', async () => {
    const { client } = await startTools({ OAK_SERVER_URL: SERVER, OAK_TOKEN: 'tk' }, new FakeServer(FLOW));
    const res = await call(client, 'cloud_link_repo', { repo: 'D:/repo', only: 'arch' });
    expect(res.isError, text(res)).toBeFalsy();
    expect(res.structuredContent).toEqual({
      repo: 'D:/repo',
      server: SERVER,
      counts: { created: 1, proposed: 1, unchanged: 1, unreadable: 1, obsolete: 1 },
      documents: [
        { id: 'l1', title: 'repo · Arquitectura', status: 'created' },
        { id: 'l2', title: 'repo · Clases', status: 'proposed', changes: 3 },
        { id: 'l3', title: 'repo · Datos', status: 'unchanged' },
        { id: 'l4', title: 'repo · Clases · a', status: 'unreadable' },
        { id: 'l5', title: 'repo · Clases · b', status: 'obsolete' },
      ],
    });
    expect(runLink).toHaveBeenCalledWith({ repo: 'D:/repo', only: 'arch', watch: false, to: SERVER, token: 'tk' });
  });

  it('passes propose to the connector and says a watching connector leaves proposals', async () => {
    const { client } = await startTools({ OAK_SERVER_URL: SERVER }, new FakeServer(FLOW));
    const once = await call(client, 'cloud_link_repo', { repo: 'D:/repo', only: 'er', propose: true });
    expect(once.isError, text(once)).toBeFalsy();
    expect(runLink).toHaveBeenLastCalledWith({ repo: 'D:/repo', only: 'er', watch: false, propose: true, to: SERVER });
    const watching = await call(client, 'cloud_link_repo', { repo: 'D:/repo', watch: true });
    expect(watching.structuredContent).toEqual({ repo: 'D:/repo', server: SERVER, watching: true, mode: 'propose' });
    const applying = await call(client, 'cloud_link_repo', { repo: 'D:/repo', watch: true, propose: false });
    expect(applying.structuredContent).toMatchObject({ watching: true, mode: 'apply' });
  });
});

describe('connectDoc', () => {
  it('fails when the server never sends the document', async () => {
    const silent: SocketFactory = (_url, _headers, on) => {
      queueMicrotask(() => on.open());
      return { send: () => undefined, close: () => undefined };
    };
    const conn = connectDoc(SERVER, DOC_ID, {}, { socket: silent, timeoutMs: 20 });
    rooms.push(conn);
    await expect(conn.synced).rejects.toThrow('did not send the document');
  });
});
