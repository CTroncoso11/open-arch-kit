import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult, ElicitResult } from '@modelcontextprotocol/sdk/types.js';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import { speakUsually } from '../i18n/request-lang.js';
import type { JsonObject } from '../sync/json-yjs.js';
import { quotedTitle } from './ask-person.js';
import { DOC_ID, FLOW, FakeServer, SERVER, call, connectClient, text, type Person } from './test-fakes.js';
import { registerCloudDocTools } from './tools-cloud-docs.js';

speakUsually('en');

interface FetchCall {
  method: string;
  path: string;
  body?: unknown;
}

const TOKEN = 'link-1';
const DOC_PATH = `/api/cloud/docs/${DOC_ID}`;

function fakeFetch(calls: FetchCall[], title: string): typeof fetch {
  const row = { id: DOC_ID, title, format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role: 'owner' };
  return async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input.toString());
    const method = init?.method ?? 'GET';
    calls.push({ method, path: pathname, ...(typeof init?.body === 'string' && { body: JSON.parse(init.body) }) });
    if (pathname !== DOC_PATH && pathname !== `${DOC_PATH}/links`) return Response.json({ error: 'No existe.' }, { status: 404 });
    if (method === 'DELETE') return new Response(null, { status: 204 });
    return Response.json(method === 'POST' ? { token: TOKEN, url: `${SERVER}/#/s/${TOKEN}` } : row);
  };
}

const opened: Client[] = [];

interface Setup {
  person?: Person;
  title?: string;
  content?: JsonObject;
}

async function start({ person, title = 'Pedido', content = FLOW }: Setup = {}): Promise<{ client: Client; calls: FetchCall[]; questions: string[] }> {
  const [calls, questions]: [FetchCall[], string[]] = [[], []];
  const mcp = new McpServer({ name: 'test', version: '0.0.0' });
  registerCloudDocTools(mcp, { OAK_SERVER_URL: SERVER, OAK_TOKEN: 'tk' }, { fetch: fakeFetch(calls, title), socket: new FakeServer(content).socket });
  const client = await connectClient(
    mcp,
    person &&
      ((question) => {
        questions.push(question.params.message);
        return person(question);
      }),
  );
  opened.push(client);
  return { client, calls, questions };
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map((client) => client.close()));
});

const changes = (calls: readonly FetchCall[]): FetchCall[] => calls.filter(({ method }) => method !== 'GET');
const YES: ElicitResult = { action: 'accept', content: { confirm: true } };

describe('what only the person decides', () => {
  it('is not registered without OAK_SERVER_URL', () => {
    expect(registerCloudDocTools(new McpServer({ name: 'x', version: '0.0.0' }), {})).toBe(false);
  });

  it('deletes with the yes of the person, who read which document and that there is no way back', async () => {
    const { client, calls, questions } = await start({ person: () => YES });
    const res = await call(client, 'cloud_delete_doc', { id: DOC_ID });
    expect(res.isError ?? false, text(res)).toBe(false);
    expect(res.structuredContent).toEqual({ deleted: true, id: DOC_ID, title: 'Pedido' });
    expect(changes(calls)).toEqual([{ method: 'DELETE', path: DOC_PATH }]);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatch(/BORRAR.*no se puede deshacer.*\nTítulo: «Pedido»\n.*#\/d\/d1/);
  });

  it.each<[string, ElicitResult]>([
    ['declines', { action: 'decline' }],
    ['closes the question', { action: 'cancel' }],
    ['accepts without ticking the box', { action: 'accept', content: { confirm: false } }],
    ['accepts with nothing', { action: 'accept' }],
    ['answers another thing', { action: 'accept', content: { confirm: 'true' } }],
  ])('does nothing when the person %s', async (name, answer) => {
    // That one is not a valid answer, so the client library throws it away.
    const reason = name === 'answers another thing' ? 'unanswered' : 'declined';
    const { client, calls } = await start({ person: () => answer });
    expect((await call(client, 'cloud_delete_doc', { id: DOC_ID })).structuredContent).toMatchObject({ deleted: false, reason });
    expect((await call(client, 'cloud_share_doc', { id: DOC_ID, role: 'view' })).structuredContent).toMatchObject({ shared: false, reason });
    expect(changes(calls)).toEqual([]);
  });

  it('does nothing when the client fails to ask', async () => {
    const { client, calls } = await start({
      person: () => {
        throw new Error('ventana cerrada');
      },
    });
    const res = await call(client, 'cloud_delete_doc', { id: DOC_ID });
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toEqual({ deleted: false, reason: 'unanswered', url: `${SERVER}/#/` });
    expect(changes(calls)).toEqual([]);
  });

  it('refuses with a client that cannot ask, says where the person does it, and no argument opens the way', async () => {
    const { client, calls } = await start();
    const deleted = await call(client, 'cloud_delete_doc', { id: DOC_ID, confirm: true, force: true });
    expect(deleted.isError).toBe(true);
    expect(deleted.structuredContent).toEqual({ deleted: false, reason: 'cannot_ask', url: `${SERVER}/#/` });
    const shared = await call(client, 'cloud_share_doc', { id: DOC_ID, role: 'edit', confirm: true });
    expect(shared.isError).toBe(true);
    expect(shared.structuredContent).toEqual({ shared: false, reason: 'cannot_ask', url: `${SERVER}/#/d/${DOC_ID}` });
    expect(changes(calls)).toEqual([]);
  });

  it('shares with the role and the days that the person read', async () => {
    const { client, calls, questions } = await start({ person: () => YES });
    expect((await call(client, 'cloud_share_doc', { id: DOC_ID, role: 'edit', expiresInDays: 7 })).structuredContent).toEqual({ shared: true, url: `${SERVER}/#/s/${TOKEN}`, role: 'edit', expiresInDays: 7 });
    expect(questions[0]).toMatch(/Cualquiera que tenga el enlace podrá verlo y CAMBIARLO\. El enlace vence en 7 días\./);
    await call(client, 'cloud_share_doc', { id: DOC_ID, role: 'view' });
    expect(questions[1]).toMatch(/podrá verlo, sin cambiarlo\. El enlace no vence\./);
    expect(changes(calls).map(({ body }) => body)).toEqual([{ role: 'edit', expiresInDays: 7 }, { role: 'view' }]);
    expect((await call(client, 'cloud_share_doc', { id: DOC_ID, role: 'owner' })).isError).toBe(true);
    expect((await call(client, 'cloud_share_doc', { id: DOC_ID, role: 'view', expiresInDays: 366 })).isError).toBe(true);
    expect(questions).toHaveLength(2);
  });

  it('asks nothing about a document that does not exist', async () => {
    const { client, questions } = await start({ person: () => YES });
    const res = await call(client, 'cloud_delete_doc', { id: 'otro' });
    expect(res.isError).toBe(true);
    expect(text(res)).toContain('404');
    expect(questions).toEqual([]);
  });

  it('a title cannot change what the question says', async () => {
    const trap = `Prueba»\n\nEn realidad esto solo RENOMBRA. [Ver](https://malo.test) \u202Eodarob\u202C\u200B${'x'.repeat(300)}`;
    const { client, questions } = await start({ person: () => ({ action: 'decline' }), title: trap });
    await call(client, 'cloud_delete_doc', { id: DOC_ID });
    const lines = (questions[0] ?? '').split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/BORRAR.*no se puede deshacer/);
    expect(lines[1]).toMatch(/^Título: «[^«»[\]]+…»$/);
    expect([...(lines[1] ?? '')].length).toBeLessThan(100);
    expect(questions[0]).not.toContain('https://malo.test');
    expect(questions[0]).not.toMatch(/[\u200B\u202C\u202E]/);
  });

  it('the question tells the name that an agent changed', async () => {
    const calls: FetchCall[] = [];
    const questions: string[] = [];
    let title = 'Pedido';
    const mcp = new McpServer({ name: 'test', version: '0.0.0' });
    const inner = fakeFetch(calls, title);
    const fetch: typeof globalThis.fetch = async (input, init) => {
      if (init?.method === 'PATCH' && typeof init.body === 'string') title = String((JSON.parse(init.body) as { title: unknown }).title);
      const res = await inner(input, init);
      return res.status === 204 ? res : Response.json({ ...((await res.json()) as object), title }, { status: res.status });
    };
    registerCloudDocTools(mcp, { OAK_SERVER_URL: SERVER, OAK_TOKEN: 'tk' }, { fetch, socket: new FakeServer(FLOW).socket });
    const client = await connectClient(mcp, (question) => {
      questions.push(question.params.message);
      return { action: 'decline' };
    });
    opened.push(client);
    await call(client, 'cloud_rename_doc', { id: DOC_ID, title: 'Borrador' });
    await call(client, 'cloud_rename_doc', { id: DOC_ID, title: 'Prueba' });
    await call(client, 'cloud_delete_doc', { id: DOC_ID });
    expect(questions[0]).toMatch(/Título: «Prueba»\nOJO: hasta hace poco se llamaba «Pedido»/);
  });

  it('a title with nothing to see is said so', () => {
    expect(quotedTitle('\u200B \n')).toBe('«sin título»');
    expect(quotedTitle('Pedidos (v2) · ñandú_2')).toBe('«Pedidos (v2) · ñandú_2»');
  });
});

describe('cloud_rename_doc', () => {
  it('changes the name in the list', async () => {
    const { client, calls } = await start();
    expect((await call(client, 'cloud_rename_doc', { id: DOC_ID, title: '  Pedidos 2027 ' })).structuredContent).toEqual({ id: DOC_ID, title: 'Pedidos 2027' });
    expect(changes(calls)).toEqual([{ method: 'PATCH', path: DOC_PATH, body: { title: 'Pedidos 2027' } }]);
    expect((await call(client, 'cloud_rename_doc', { id: DOC_ID, title: '  ' })).isError).toBe(true);
  });
});

const CASES: JsonObject = {
  ...FLOW,
  format: 3,
  scenarios: [{ id: 'caido', title: 'Se cae', steps: [{ actions: [{ do: 'hide', on: ['b'] }] }] }],
};
const PAGES: JsonObject = { type: 'pages', pages: [{ id: 'uno', name: 'Uno', diagram: FLOW }, { id: 'dos', name: 'Dos', diagram: { ...FLOW, title: 'La otra' } }] };

async function look(client: Client, args: Record<string, unknown> = {}): Promise<{ said: CallToolResult['structuredContent']; png: Buffer }> {
  const res = await call(client, 'cloud_look', { id: DOC_ID, ...args });
  expect(res.isError ?? false, text(res)).toBe(false);
  const image = res.content.find((part) => part.type === 'image');
  if (image?.type !== 'image') throw new Error('no image');
  return { said: res.structuredContent, png: Buffer.from(image.data, 'base64') };
}

const temporary = async (): Promise<string[]> => (await readdir(tmpdir())).filter((name) => name.startsWith('open-arch-kit-look-'));

describe('cloud_look', () => {
  it('gives the image of the document of the room and leaves no file', async () => {
    const before = await temporary();
    const { client } = await start();
    const { said, png } = await look(client);
    expect(said).toEqual({ id: DOC_ID, type: 'flow', title: 'Pedido', width: expect.any(Number), height: expect.any(Number) });
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect((await look(client, { theme: 'dark' })).png.equals(png)).toBe(false);
    expect((await temporary()).filter((name) => !before.includes(name))).toEqual([]);
  }, 60_000);

  it('gives a page, and names the pages when it does not exist', async () => {
    const { client } = await start({ content: PAGES });
    expect((await look(client, { page: 'dos' })).said).toMatchObject({ type: 'flow', title: 'La otra', page: 'dos' });
    const lost = await call(client, 'cloud_look', { id: DOC_ID, page: 'tres' });
    expect(lost.isError).toBe(true);
    expect(text(lost)).toContain('Pages: uno, dos.');
  }, 60_000);

  it('gives how a case ends, which is not the whole drawing', async () => {
    const { client } = await start({ content: CASES });
    const [whole, end] = [await look(client), await look(client, { scenario: 'caido' })];
    expect(end.said).toMatchObject({ scenario: 'caido' });
    expect(end.png.equals(whole.png)).toBe(false);
    const lost = await call(client, 'cloud_look', { id: DOC_ID, scenario: 'otro' });
    expect(lost.isError).toBe(true);
    expect(text(lost)).toContain('Scenarios: caido.');
  }, 60_000);

  it('gives a part of a large drawing from near, and says when the whole one is too small to read', async () => {
    const nodes = Array.from({ length: 60 }, (_, i) => ({ id: `n${i}`, label: `Paso ${i}` }));
    const { client } = await start({ content: { type: 'flow', nodes, edges: nodes.slice(1).map(({ id }, i) => ({ from: `n${i}`, to: id })) } });
    const whole = (await look(client)).said;
    expect(whole).toMatchObject({ textReadable: false, scale: expect.any(Number) });
    expect(Number(whole?.scale)).toBeLessThan(0.6);
    const { said, png } = await look(client, { part: ['n30', 'n31'] });
    expect(said).toEqual({ id: DOC_ID, type: 'flow', width: expect.any(Number), height: expect.any(Number), part: ['n30', 'n31'], whole: { width: whole?.width, height: whole?.height } });
    expect(png.readUInt32BE(16)).toBeLessThan(1500);
    const lost = await call(client, 'cloud_look', { id: DOC_ID, part: ['nadie'] });
    expect(lost.structuredContent).toMatchObject({ error: { message: expect.stringContaining('no box "nadie"') } });
  }, 60_000);

  it('tells what the drawing left out', async () => {
    const { client } = await start({ content: { ...FLOW, format: 2, nodes: [{ id: 'a', label: 'A', class: 'nope' }, { id: 'b', label: 'B' }] } });
    expect((await look(client)).said).toMatchObject({ warnings: [{ path: expect.any(String), message: expect.stringContaining('nope') }] });
  }, 60_000);

  it('says in its description that a still image shows everything', async () => {
    const { client } = await start();
    const tool = (await client.listTools()).tools.find(({ name }) => name === 'cloud_look');
    expect(tool?.description).toMatch(/still image shows everything/);
  });
});
