import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import * as Y from 'yjs';
import { afterEach, describe, expect, it } from 'vitest';
import type { SavedVersion } from '../cloud-api.js';
import { DOC_META, jsonSync, type JsonObject } from '../sync/json-yjs.js';
import { PROPOSAL_KEY } from '../sync/proposal.js';
import { DOC_ID, FLOW, FakeServer, SERVER, call, text } from './test-fakes.js';
import { compareDocs, registerCloudAdminTools } from './tools-cloud-admin.js';

const sync = jsonSync(Y);
const OLD: JsonObject = { ...FLOW, nodes: [{ id: 'a', label: 'A' }], edges: [] };
const PROPOSED: JsonObject = { ...FLOW, nodes: [...(FLOW.nodes as JsonObject[]), { id: 'c', label: 'C' }] };
const PROPOSAL: JsonObject = {
  source: { repo: 'D:/repo', commit: 'abc', at: '2026-12-18T10:00:00Z' },
  summary: { added: 1, removed: 0, changed: 0 },
  base: FLOW,
  content: PROPOSED,
};

interface FetchCall {
  method: string;
  path: string;
  body: string | undefined;
}

const TEAM = { id: 't1', name: 'Plataforma', role: 'admin', members: 1, createdAt: '2026-12-01T00:00:00Z' };
const MEMBER = { id: 'u1', name: 'Ana', kind: 'google', role: 'admin', joinedAt: '2026-12-01T00:00:00Z' };
const VERSION = { id: 'v1', name: 'Antes', auto: false, createdAt: '2026-12-17T10:00:00Z', author: 'Ana' };
const DOCS = [
  { id: DOC_ID, title: 'Pedido', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role: 'owner' },
  { id: 'ro', title: 'Solo lectura', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role: 'view' },
];

function fakeFetch(calls: FetchCall[], saved: SavedVersion): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const method = init?.method ?? 'GET';
    calls.push({ method, path: url.pathname, body: typeof init?.body === 'string' ? init.body : undefined });
    const routes: Record<string, unknown> = {
      'POST /api/cloud/auth/local': {},
      [`GET /api/cloud/docs`]: DOCS,
      [`GET /api/cloud/docs/${DOC_ID}/versions`]: [VERSION],
      [`POST /api/cloud/docs/${DOC_ID}/versions`]: saved,
      [`GET /api/cloud/docs/${DOC_ID}/versions/v1`]: { content: OLD },
      'GET /api/cloud/teams': [TEAM],
      'GET /api/cloud/teams/t1/members': [MEMBER],
    };
    const body = routes[`${method} ${url.pathname}`];
    if (body === undefined) return new Response('', { status: 404 });
    return Response.json(body, { headers: { 'set-cookie': 'oak_session=s3cret; Path=/' } });
  };
}

const opened: Array<{ close(): Promise<void> }> = [];

async function start(server: FakeServer, calls: FetchCall[] = [], saved: SavedVersion = { id: 'v2' }): Promise<Client> {
  const mcp = new McpServer({ name: 'cloud-admin-test', version: '0.0.0' });
  registerCloudAdminTools(mcp, { OAK_SERVER_URL: SERVER }, { fetch: fakeFetch(calls, saved), socket: server.socket });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'cloud-admin-test-client', version: '0.0.0' });
  await Promise.all([mcp.connect(serverSide), client.connect(clientSide)]);
  opened.push(client, mcp);
  return client;
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((o) => o.close()));
});

describe('cloud admin tools', () => {
  it('are not registered without OAK_SERVER_URL', () => {
    expect(registerCloudAdminTools(new McpServer({ name: 'x', version: '0.0.0' }), {})).toBe(false);
  });

  it('lists versions and saves one by name', async () => {
    const calls: FetchCall[] = [];
    const client = await start(new FakeServer(FLOW), calls);
    expect(JSON.parse(text(await call(client, 'cloud_versions', { id: DOC_ID })))).toEqual([VERSION]);
    expect(text(await call(client, 'cloud_save_version', { id: DOC_ID, name: 'Hito' }))).toContain('id v2');
    expect(calls.find((c) => c.method === 'POST' && c.path.endsWith('/versions'))?.body).toBe(JSON.stringify({ name: 'Hito' }));
  });

  it('says that nothing changed when the server did not save another version', async () => {
    const client = await start(new FakeServer(FLOW), [], { id: 'v1', same: 'Antes' });
    const res = await call(client, 'cloud_save_version', { id: DOC_ID, name: 'Hito' });
    expect(res.isError, text(res)).toBeFalsy();
    expect(text(res)).toContain('nada cambió desde la versión "Antes" (id v1)');
  });

  it('detects a move against the auto layout when only the current side pins the element', async () => {
    const pinned: JsonObject = { ...FLOW, nodes: [{ id: 'a', label: 'A' }], edges: [], positions: { a: { x: 900, y: 700 } } };
    const client = await start(new FakeServer(pinned));
    const res = await call(client, 'cloud_version_compare', { id: DOC_ID, versionId: 'v1' });
    expect(res.isError, text(res)).toBeFalsy();
    expect(text(res)).toContain('changed node A (posición)');
  });

  it('compares a version with the live room', async () => {
    const client = await start(new FakeServer(FLOW));
    const res = await call(client, 'cloud_version_compare', { id: DOC_ID, versionId: 'v1' });
    expect(res.isError, text(res)).toBeFalsy();
    expect(text(res)).toContain('2 agregados');
    expect(text(res)).toContain('added node B');
  });

  it('compares what is drawn: a shared style that changes marks the elements that use it', async () => {
    const pages = (weight: number): JsonObject => ({
      type: 'pages',
      format: 2,
      styles: { '.critico': { order: 1, weight } },
      pages: [{ id: 'p', name: 'P', diagram: { ...FLOW, nodes: [{ id: 'a', label: 'A', class: 'critico' }, { id: 'b', label: 'B' }] } }],
    });
    expect(await compareDocs(pages(2), pages(4), 'p')).toBe('1 cambiado\nchanged node A (estilo)');
  });

  it('says in words what changed in the definitions of format 4, also of what is not a graph', async () => {
    const flow = (version: string): JsonObject => ({ ...FLOW, format: 4, values: { version }, packages: { 'acme/brand': { version: Number(version), order: 1 } } });
    expect(await compareDocs(flow('1'), flow('2'))).toBe('constante version: "1" → "2" · paquete acme/brand: versión 1 → 2');
    const sequence = (version: string): JsonObject => ({ type: 'sequence', format: 4, values: { version }, participants: [{ id: 'a', label: 'A' }], messages: [] });
    expect(await compareDocs(sequence('1'), sequence('2'))).toContain('constante version: "1" → "2"');
  });

  it('restores a version into the room as one replace', async () => {
    const server = new FakeServer(FLOW);
    const client = await start(server);
    const res = await call(client, 'cloud_version_restore', { id: DOC_ID, versionId: 'v1' });
    expect(res.isError, text(res)).toBeFalsy();
    await new Promise((done) => setTimeout(done, 0));
    expect(sync.readDoc(server.doc)).toEqual(OLD);
  });

  it('lists the proposal of one document and scans only editable documents without id', async () => {
    const server = new FakeServer(FLOW, PROPOSAL);
    const client = await start(server);
    expect(JSON.parse(text(await call(client, 'cloud_proposals', { id: DOC_ID })))).toMatchObject({ repo: 'D:/repo', commit: 'abc', added: 1, applicable: true });
    const all = JSON.parse(text(await call(client, 'cloud_proposals')));
    expect(all.map((p: { id: string }) => p.id)).toEqual([DOC_ID]);
  });

  it('accepts a proposal three-way and clears it', async () => {
    const server = new FakeServer(FLOW, PROPOSAL);
    const client = await start(server);
    const res = await call(client, 'cloud_proposal_accept', { id: DOC_ID });
    expect(res.isError, text(res)).toBeFalsy();
    expect(text(res)).toContain('aplicada');
    await new Promise((done) => setTimeout(done, 0));
    expect(sync.readDoc(server.doc)).toEqual(PROPOSED);
    expect(server.doc.getMap(DOC_META).get(PROPOSAL_KEY)).toBeUndefined();
  });

  it('rejects a proposal without touching the diagram', async () => {
    const server = new FakeServer(FLOW, PROPOSAL);
    const client = await start(server);
    expect(text(await call(client, 'cloud_proposal_reject', { id: DOC_ID }))).toContain('descartada');
    await new Promise((done) => setTimeout(done, 0));
    expect(sync.readDoc(server.doc)).toEqual(FLOW);
    expect(server.doc.getMap(DOC_META).get(PROPOSAL_KEY)).toBeUndefined();
  });

  it('says so when there is no proposal', async () => {
    const client = await start(new FakeServer(FLOW));
    expect(text(await call(client, 'cloud_proposal_accept', { id: DOC_ID }))).toContain('no hay una propuesta');
  });

  it('lists teams and their members', async () => {
    const client = await start(new FakeServer(FLOW));
    expect(JSON.parse(text(await call(client, 'cloud_teams')))).toEqual([TEAM]);
    expect(JSON.parse(text(await call(client, 'cloud_team_members', { teamId: 't1' })))).toEqual([MEMBER]);
  });
});
