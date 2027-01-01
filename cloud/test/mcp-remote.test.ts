import type { Client as McpClient } from '@modelcontextprotocol/sdk/client/index.js';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { CloudApp } from '../src/app.js';
import { MAX_PNG_BYTES } from '../src/mcp/picture.js';
import { App, call, connectApp, openMcp, textOf } from './app-client.js';
import { createDoc, guest, joinRoom, startApp, until, type Client } from './helpers.js';

const TOOLS = [
  'cloud_create_doc',
  'cloud_delete_doc',
  'cloud_edit_doc',
  'cloud_list_docs',
  'cloud_look',
  'cloud_read_doc',
  'cloud_rename_doc',
  'cloud_save_version',
  'cloud_share_doc',
  'cloud_version_compare',
  'cloud_version_restore',
  'cloud_versions',
  'command_help',
  'find_icons_for',
  'get_starter_template',
  'guide',
  'list_icons',
  'list_shapes',
  'list_starter_templates',
  'list_tech',
  'validate',
];

/** What an answer says and is not the name of a tool. */
const VALUES = ['cannot_ask'];

let server: CloudApp;
let ana: Client;
let beto: Client;
let anaApp: App;
const opened: McpClient[] = [];
const enter = async (app: App): Promise<McpClient> => {
  const client = await openMcp(server.url, app);
  opened.push(client);
  return client;
};

const peersOf = (docId: string): string[] => {
  const names: string[] = [];
  server.rooms.kick((peer, doc) => {
    if (doc === docId) names.push(peer.sessionToken);
    return false;
  });
  return names;
};

beforeAll(async () => {
  server = await startApp({ mode: 'cloud' });
  [ana, beto] = await Promise.all([guest(server.url, 'Ana'), guest(server.url, 'Beto')]);
  anaApp = await connectApp(ana);
});
afterEach(async () => {
  await Promise.all(opened.splice(0).map((client) => client.close()));
});
afterAll(() => server.close());

describe('the tools of an app over the internet', () => {
  it('are the ones of the account and the ones that explain, and nothing else', async () => {
    const { tools } = await (await enter(anaApp)).listTools();
    expect(tools.map(({ name }) => name).sort()).toEqual(TOOLS);
  });

  it('take no path, repository, address or program', async () => {
    const { tools } = await (await enter(anaApp)).listTools();
    const fields = tools.flatMap(({ name, inputSchema }) => Object.keys(inputSchema.properties ?? {}).map((field) => `${name}.${field}`));
    expect(fields.filter((field) => /path|file|repo|url|dir|command$|outPath|dsn/i.test(field))).toEqual([]);
  });

  it('tell what they do before they run', async () => {
    const { tools } = await (await enter(anaApp)).listTools();
    for (const { name, title, annotations } of tools) {
      expect(title, name).toBeTruthy();
      expect(annotations, name).toMatchObject({ readOnlyHint: expect.any(Boolean), destructiveHint: expect.any(Boolean), openWorldHint: expect.any(Boolean) });
    }
  });

  it('are the only ones that the instructions and the descriptions name', async () => {
    const client = await enter(anaApp);
    const { tools } = await client.listTools();
    const commands = textOf(await call(client, 'command_help'));
    const words = [client.getInstructions() ?? '', ...tools.map(({ description }) => description ?? '')].join('\n');
    const named = [...new Set(words.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])];
    expect(named.filter((name) => ![...TOOLS, ...VALUES].includes(name) && !commands.includes(name))).toEqual([]);
  });

  it('do not read a file of the server, whatever way it is asked', async () => {
    const client = await enter(anaApp);
    const path = new URL('../package.json', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
    const pages = { type: 'pages', pages: [{ id: 'p', diagram: { file: path } }] };
    const answers = [await call(client, 'validate', { path }), await call(client, 'cloud_create_doc', { path }), await call(client, 'validate', { spec: pages }), await call(client, 'cloud_create_doc', { spec: pages })];
    for (const answer of answers) {
      expect(answer.isError).toBe(true);
      expect(textOf(answer)).not.toContain('open-arch-kit-cloud');
    }
    await expect(call(client, 'cloud_link_repo', { repo: path }).then(({ isError }) => isError)).resolves.toBe(true);
  });
});

describe('a diagram from an app', () => {
  it('is made, seen, changed and kept in the account of the person', async () => {
    const client = await enter(anaApp);
    const { structuredContent: made } = await call(client, 'cloud_create_doc', { title: 'Compra', text: 'flow right\nstart s\nnode a "Pagar"\nend e\ns -> a\na -> e' });
    const id = String(made?.id);
    expect(made).toMatchObject({ title: 'Compra', type: 'flow', url: `${server.url}/#/d/${id}` });

    const changed = await call(client, 'cloud_edit_doc', { id, ops: [{ op: 'command', name: 'set_text', args: { id: 'a', text: 'Cobrar' } }] });
    expect(changed.structuredContent).toMatchObject({ id, changed: true, done: [{ command: 'set_text', ids: ['a'] }] });
    expect(changed.isError ?? false, textOf(changed)).toBe(false);
    expect(textOf(await call(client, 'cloud_read_doc', { id }))).toContain('Cobrar');

    const seen = await call(client, 'cloud_look', { id });
    const image = seen.content.find((item) => item.type === 'image');
    const png = Buffer.from(image?.type === 'image' ? image.data : '', 'base64');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.length).toBeLessThanOrEqual(MAX_PNG_BYTES);
    expect((await ana.json<{ id: string }[]>('GET', '/api/cloud/docs')).map((row) => row.id)).toContain(id);
  });

  it('is not seen, changed or listed by the app of another person', async () => {
    const { id } = await createDoc(ana);
    const client = await enter(await connectApp(beto));
    expect((await call(client, 'cloud_list_docs')).structuredContent).toEqual({ docs: [] });
    for (const [name, args] of [
      ['cloud_read_doc', {}],
      ['cloud_look', {}],
      ['cloud_edit_doc', { ops: [{ op: 'command', name: 'set_text', args: { id: 'a', text: 'X' } }] }],
      ['cloud_rename_doc', { title: 'Mío' }],
      ['cloud_delete_doc', {}],
      ['cloud_versions', {}],
    ] as const) {
      const answer = await call(client, name, { id, ...args });
      expect(answer.isError, name).toBe(true);
      expect(textOf(answer), name).not.toContain('Recibir');
      // The reason of the server comes in the language of the agent.
      if (name === 'cloud_versions') expect(textOf(answer)).toMatch(/the server answered HTTP 404: The document/);
    }
    expect(await ana.json('GET', `/api/cloud/docs/${id}`)).toMatchObject({ title: 'Pedido' });
  });

  it('is not deleted or shared by the app, which says where the person does it', async () => {
    const { id } = await createDoc(ana);
    const client = await enter(anaApp);
    const [deleted, shared] = [await call(client, 'cloud_delete_doc', { id }), await call(client, 'cloud_share_doc', { id, role: 'view' })];
    expect([deleted.isError, shared.isError]).toEqual([true, true]);
    expect(deleted.structuredContent).toEqual({ deleted: false, reason: 'cannot_ask', url: `${server.url}/#/` });
    expect(shared.structuredContent).toEqual({ shared: false, reason: 'cannot_ask', url: `${server.url}/#/d/${id}` });
    expect(await ana.status('GET', `/api/cloud/docs/${id}`)).toBe(200);
    expect(await ana.json('GET', `/api/cloud/docs/${id}/links`)).toEqual([]);
  });

  it('is changed with the name of the app in the room', async () => {
    const { id } = await createDoc(ana);
    const client = await enter(anaApp);
    await call(client, 'cloud_edit_doc', { id, ops: [{ op: 'command', name: 'start_thread', args: { on: 'a', text: '¿Seguro?' } }] });
    expect(textOf(await call(client, 'cloud_read_doc', { id }))).toContain('Pruebas');
  });
});

describe('the connected app', () => {
  it('is in the list of the account, and out as soon as the person removes it', async () => {
    const carla = await guest(server.url, 'Carla');
    const { id: docId } = await createDoc(carla);
    const app = await connectApp(carla, new App(undefined, 'Claude'));
    const client = await enter(app);
    await call(client, 'cloud_list_docs');
    const [row] = await carla.json<{ id: string; name: string; lastUsedAt: string | null }[]>('GET', '/api/cloud/tokens');
    expect(row).toMatchObject({ name: 'Claude · localhost', lastUsedAt: expect.any(String) });

    await call(client, 'cloud_edit_doc', { id: docId, ops: [{ op: 'command', name: 'set_text', args: { id: 'a', text: 'X' } }] });
    expect(peersOf(docId)).toHaveLength(1);
    expect(await carla.status('DELETE', `/api/cloud/tokens/${row?.id}`)).toBe(204);
    await until(() => peersOf(docId).length === 0, 1000);
    const res = await fetch(`${server.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${app.saved?.access_token}`, 'content-type': 'application/json' }, body: '{}' });
    expect(res.status).toBe(401);
    const again = await fetch(`${server.url}/oauth/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: app.saved?.refresh_token ?? '', client_id: app.information?.client_id ?? '' }) });
    expect([again.status, await again.json()]).toEqual([400, expect.objectContaining({ error: 'invalid_grant' })]);
  });

  it('cannot use its token outside MCP, nor a personal token inside', async () => {
    const mine = { authorization: `Bearer ${anaApp.saved?.access_token}` };
    expect((await fetch(`${server.url}/api/cloud/docs`, { headers: mine })).status).toBe(401);
    expect(await joinRoom(server.url, (await createDoc(ana)).id, mine)).toBe('401');
    const { token } = await ana.json<{ token: string }>('POST', '/api/cloud/tokens', { name: 'mío' }, 201);
    const res = await fetch(`${server.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
    expect(res.status).toBe(401);
  });
});

describe('a request that is too much', () => {
  const flowOf = (count: number): Record<string, unknown> => {
    const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}`, label: `Paso ${i}` }));
    return { type: 'flow', nodes, edges: nodes.slice(1).map(({ id }, i) => ({ from: `n${i}`, to: id })) };
  };

  it('for the memory of a process is stopped, says why, and leaves the server working', async () => {
    const small = await startApp({ mode: 'cloud', mcp: { memoryMb: 60 } });
    try {
      const { saved } = await connectApp(await guest(small.url, 'Ana'));
      const headers = { authorization: `Bearer ${saved?.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
      const body = JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'validate', arguments: { spec: flowOf(2000) } } });
      for (let i = 0; i < 2; i++) {
        const res = await fetch(`${small.url}/mcp`, { method: 'POST', headers, body });
        const error = { code: 'failed', message: expect.stringContaining('more memory') };
        expect([res.status, await res.json()]).toEqual([200, { jsonrpc: '2.0', id: 7, result: { isError: true, content: [{ type: 'text', text: expect.stringContaining('more memory') }], structuredContent: { error } } }]);
      }
      expect((await fetch(`${small.url}/api/cloud/config`)).status).toBe(200);
    } finally {
      await small.close();
    }
  });

  it('for a reader is refused before a process works on it', async () => {
    const client = await enter(anaApp);
    const long = await call(client, 'validate', { text: `flow right\n${'zz '.repeat(60_000)}` });
    expect(long.isError).toBe(true);
    expect(textOf(long)).toMatch(/180011 letters.*up to 150000/);
    expect(textOf(await call(client, 'validate', { text: `flow right\n${'zz '.repeat(20_000)}` }))).toMatch(/line of 60000 letters/);
  });

  it('of two people does not stop a third one', async () => {
    const wide = (from: string): string => Array.from({ length: 3000 }, (_, i) => `${from}${i}`).join(' & ');
    const bad = [
      `sequenceDiagram\nA${' '.repeat(49_000)}x`,
      `flowchart TD\n${wide('a')} --> ${wide('b')}`,
      `${'a.'.repeat(24_000)}b -> c`,
      `flow right\n${'zz qq\n'.repeat(20_000)}`,
    ];
    const three = await startApp({ mode: 'cloud' });
    try {
      const [one, two, other] = await Promise.all(
        ['Uno', 'Dos', 'Tres'].map(async (name) => {
          const { saved } = await connectApp(await guest(three.url, name));
          return async (text: string): Promise<{ status: number; body: string; ms: number }> => {
            const start = performance.now();
            const res = await fetch(`${three.url}/mcp`, {
              method: 'POST',
              headers: { authorization: `Bearer ${saved?.access_token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
              body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'validate', arguments: { text } } }),
            });
            return { status: res.status, body: await res.text(), ms: performance.now() - start };
          };
        }),
      );
      const crowd = [one, two].flatMap((ask) => bad.map((text) => ask?.(text)));
      const mine = await other?.('flow right\nnode a "Pagar"');
      expect(mine).toMatchObject({ status: 200, body: expect.not.stringContaining('isError') });
      expect(mine?.ms).toBeLessThan(15_000);
      for (const answer of await Promise.all(crowd)) expect(answer?.body).not.toMatch(/It took more|more memory|interrupted/);
    } finally {
      await three.close();
    }
  }, 60_000);

  it('for a drawing is refused before it is drawn, and the document can still be read', async () => {
    const { id } = await ana.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Enorme', format: 'json', content: flowOf(2600) }, 201);
    const client = await enter(anaApp);
    for (const answer of [await call(client, 'cloud_look', { id }), await call(client, 'cloud_create_doc', { spec: flowOf(2600) })]) {
      expect(answer.isError).toBe(true);
      expect(textOf(answer)).toMatch(/5200 pieces.*5000/);
    }
    expect((await call(client, 'cloud_read_doc', { id })).isError ?? false).toBe(false);
  });

  it('for the client is cut, the image and its text together', async () => {
    const nodes = Array.from({ length: 150 }, (_, i) => ({ id: `n${i}`, label: `Paso ${i}`, class: `falta_${i}_${'x'.repeat(400)}` }));
    const content = { type: 'flow', format: 2, nodes, edges: nodes.slice(1).map(({ id }, i) => ({ from: `n${Math.floor(i / 3)}`, to: id })) };
    const { id } = await ana.json<{ id: string }>('POST', '/api/cloud/docs', { title: 'Con avisos', format: 'json', content }, 201);
    const seen = await call(await enter(anaApp), 'cloud_look', { id });
    expect(seen.content.map(({ type }) => type)).toEqual(['text', 'image']);
    expect(seen.structuredContent).toMatchObject({ id, cut: { field: 'warnings', length: 150 } });
    expect(JSON.parse(textOf(seen))).toEqual(seen.structuredContent);
    expect(JSON.stringify(seen.content).length).toBeLessThan(150_000);
  });
});
