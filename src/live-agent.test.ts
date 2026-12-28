import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ChatLineSchema, type ChatLine } from './assist/wire.js';
import { agentRoutes } from './live-agent.js';
import { runRoute } from './live.js';
import { completionText } from './test-utils/model-service.js';

/* The editor asks this server, and this server asks a model that is another server of this test. */

const listen = async (server: Server): Promise<string> => {
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

let asked: { headers: IncomingMessage['headers']; body: string }[] = [];
let stopped = 0;
let hangs = false;

const model = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk: Buffer) => (body += chunk.toString()));
  req.on('end', () => {
    asked.push({ headers: req.headers, body });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.on('close', () => void (res.writableFinished || stopped++));
    const text = completionText([{ content: 'Hola' }, { content: ' ñandú' }]);
    if (hangs) res.write(text.slice(0, text.indexOf('\n\n') + 2));
    else res.end(text);
  });
});

const chatRoute = agentRoutes({ root: '.', targetFile: () => ({ abs: '', rel: '' }), emit: () => undefined })['POST /api/assist/chat'];
const editor = createServer((req, res) => {
  if (chatRoute !== undefined) runRoute(chatRoute, req, res, new URL(req.url ?? '/', 'http://localhost'));
});

let modelUrl = '';
let editorUrl = '';

const CHAT = { system: 'sys', turns: [{ role: 'user', parts: [{ type: 'text', text: 'hola' }] }], tools: [] };
const post = (body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Response> =>
  fetch(editorUrl, { method: 'POST', headers: { 'content-type': 'application/json', 'x-oak-ai-provider': 'openai-compatible', 'x-oak-ai-model': 'm', ...headers }, body: JSON.stringify(body), signal });

const linesOf = (text: string): ChatLine[] =>
  text
    .trimEnd()
    .split('\n')
    .map((line) => ChatLineSchema.parse(JSON.parse(line)));

beforeAll(async () => {
  modelUrl = await listen(model);
  editorUrl = await listen(editor);
});

afterEach(() => {
  asked = [];
  stopped = 0;
  hangs = false;
});

afterAll(() => {
  for (const server of [model, editor]) {
    server.closeAllConnections();
    server.close();
  }
});

describe('POST /api/assist/chat', () => {
  it('asks the model with the key of the header and tells its answer by lines', async () => {
    const res = await post({ ...CHAT, baseUrl: modelUrl }, { 'x-oak-ai-key': 'sk-1' });
    expect(res.headers.get('content-type')).toContain('application/x-ndjson');
    const lines = linesOf(await res.text());
    expect(lines).toMatchObject([{ type: 'text', piece: 'Hola' }, { type: 'text', piece: ' ñandú' }, { type: 'done', reply: { stop: 'end', turn: { text: 'Hola ñandú' } } }]);
    expect(asked[0]?.headers.authorization).toBe('Bearer sk-1');
    expect(asked[0]?.body).not.toContain('sk-1');
    expect(JSON.stringify(lines)).not.toContain('sk-1');
  });

  it('stops the request to the model when the editor goes away', async () => {
    hangs = true;
    const control = new AbortController();
    const res = await post({ ...CHAT, baseUrl: modelUrl }, {}, control.signal);
    const reader = res.body?.getReader();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toContain('Hola');
    expect(stopped).toBe(0);
    control.abort();
    await vi.waitFor(() => expect(stopped).toBe(1));
  });

  it('answers with its status what is wrong before asking', async () => {
    const wrong = await post(CHAT, { 'x-oak-ai-provider': 'nope', 'x-oak-ai-key': 'secreto' });
    expect(wrong.status).toBe(400);
    const error = await wrong.text();
    expect(error).toContain('nope');
    expect(error).not.toContain('secreto');
    expect((await post({ system: 'x' })).status).toBe(400);
    expect((await post({ ...CHAT, baseUrl: 'http://169.254.169.254/v1' })).status).toBe(400);
    expect(asked).toEqual([]);
  });

  it('takes the images of a conversation, more than another request can hold', async () => {
    const image = { type: 'image', media: 'image/png', data: 'A'.repeat(3_000_000) };
    const res = await post({ ...CHAT, turns: [{ role: 'user', parts: [image, image] }], baseUrl: modelUrl });
    expect(linesOf(await res.text()).at(-1)).toMatchObject({ type: 'done' });
    const huge = await post({ ...CHAT, turns: [{ role: 'user', parts: Array(6).fill({ ...image, data: 'A'.repeat(6_000_000) }) }], baseUrl: modelUrl });
    expect(huge.status).toBe(413);
  });
});
