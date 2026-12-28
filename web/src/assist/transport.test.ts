import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatRequest } from '../../../src/assist/chat.ts';
import type { ChatLine } from '../../../src/assist/wire.ts';
import { AssistError } from '../../../src/assist/errors.ts';
import { bodyOf, bytesOf, claudeSays, completionSays, modelService, refusal, type ServiceCall, type ServiceReply } from '../../../src/test-utils/model-service.ts';
import { useMode, type Mode } from '../sync/mode';
import { chatOf, testConnection, type Connection } from './transport';

const KEY = 'sk-secret-value';
const ASKED: ChatRequest = { system: 'system', turns: [{ role: 'user', parts: [{ type: 'text', text: 'hola' }] }], tools: [] };

const setMode = (mode: Mode): void => useMode.setState({ mode, google: false, guestDays: 7 });

function service(...replies: ServiceReply[]): ServiceCall[] {
  const { fetch, calls } = modelService(...replies);
  vi.stubGlobal('fetch', fetch);
  return calls;
}

const claude = (over: Partial<Connection> = {}): Connection => ({ provider: 'anthropic', model: '', key: KEY, ...over });
const compatible = (over: Partial<Connection> = {}): Connection => ({ provider: 'openai-compatible', model: 'm', key: KEY, name: 'Example', ...over });

beforeEach(() => setMode('cloud'));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('chatOf in the collaborative editor', () => {
  it('asks the service straight, with the key only in its headers', async () => {
    const calls = service(claudeSays('ok'));
    expect(await chatOf(claude())(ASKED)).toMatchObject({ stop: 'end', turn: { text: 'ok' } });
    const [call] = calls;
    expect(call).toMatchObject({ url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': KEY, 'anthropic-dangerous-direct-browser-access': 'true' }, body: { model: 'claude-sonnet-5-6' } });
    expect(call?.url).not.toContain(KEY);
    expect(JSON.stringify(call?.body)).not.toContain(KEY);
  });

  it('asks an OpenAI-compatible service at its address, with its key when it has one', async () => {
    const calls = service(completionSays('ok'));
    await chatOf(compatible({ baseUrl: 'https://api.example/v1/' }))(ASKED);
    await chatOf(compatible({ key: '   ' }))(ASKED);
    expect(calls.map(({ url }) => url)).toEqual(['https://api.example/v1/chat/completions', 'https://api.openai.com/v1/chat/completions']);
    expect(calls.map(({ headers }) => headers.authorization)).toEqual([`Bearer ${KEY}`, undefined]);
    expect(calls[0]?.headers).not.toHaveProperty('anthropic-dangerous-direct-browser-access');
  });

  it('fails clearly without a key or a model, and never asks', async () => {
    const calls = service(claudeSays('ok'));
    await expect(chatOf(claude({ key: '  ' }))(ASKED)).rejects.toMatchObject({ status: 401 });
    await expect(chatOf(compatible({ model: ' ' }))(ASKED)).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(0);
  });

  it('never echoes the key in an error of the service', async () => {
    service(refusal(401, { error: { message: KEY } }));
    const err: unknown = await chatOf(claude())(ASKED).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 401 });
    expect(String(err)).not.toContain(KEY);
  });

  it.each([
    'https://169.254.169.254/latest/meta-data',
    'https://127.0.0.1:11434/v1',
    'https://localhost:11434/v1',
    'https://192.168.1.5/v1',
    'https://[::1]:11434/v1',
    'https://[fe80::1]/v1',
    'http://api.example/v1',
    'not a url',
  ])('refuses the address %s', async (baseUrl) => {
    const calls = service(completionSays('ok'));
    await expect(chatOf(compatible({ baseUrl }))(ASKED)).rejects.toMatchObject({ status: 400 });
    await expect(testConnection(compatible({ baseUrl }))).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(0);
  });

  it('asks a model on the same machine when the server is one of your own', async () => {
    setMode('local');
    const calls = service(completionSays('ok'));
    await chatOf(compatible({ key: '', baseUrl: 'http://127.0.0.1:11434/v1' }))(ASKED);
    expect(calls[0]?.url).toBe('http://127.0.0.1:11434/v1/chat/completions');
  });
});

describe('chatOf through the local server', () => {
  const lines = (...all: ChatLine[]): string => all.map((line) => `${JSON.stringify(line)}\n`).join('');
  const reply = { turn: { role: 'assistant', text: 'Hola ñandú', calls: [{ id: 'a', name: 'read', input: { ref: 'x' } }], raw: [{ type: 'text', z: null }] }, stop: 'tools', usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } } as const;
  const ANSWER = lines({ type: 'text', piece: 'Hola ' }, { type: 'text', piece: 'ñandú' }, { type: 'done', reply: { ...reply, turn: { ...reply.turn, calls: [...reply.turn.calls] } } });

  beforeEach(() => setMode('files'));

  it('sends the conversation in the body and the key only in a header', async () => {
    const calls = service(new Response(ANSWER));
    await chatOf(compatible({ baseUrl: ' http://127.0.0.1:11434/v1 ' }))(ASKED);
    await chatOf(claude({ key: ' ' }))({ ...ASKED, onText: () => undefined });
    expect(calls[0]).toMatchObject({ url: '/api/assist/chat', headers: { 'content-type': 'application/json', 'x-oak-ai-provider': 'openai-compatible', 'x-oak-ai-model': 'm', 'x-oak-ai-key': KEY } });
    expect(calls[0]?.body).toEqual({ ...ASKED, baseUrl: 'http://127.0.0.1:11434/v1' });
    expect(calls[1]?.headers).toEqual({ 'content-type': 'application/json', 'x-oak-ai-provider': 'anthropic' });
    expect(calls[1]?.body).toEqual(ASKED);
  });

  it('reads the same reply wherever the answer is cut', async () => {
    const whole = bytesOf(ANSWER);
    for (let at = 1; at < whole.length; at++) {
      const said: string[] = [];
      service(new Response(bodyOf([whole.slice(0, at), whole.slice(at)])));
      expect(await chatOf(claude())({ ...ASKED, onText: (piece) => said.push(piece) })).toEqual(reply);
      expect(said).toEqual(['Hola ', 'ñandú']);
    }
  });

  it.each<[string, ServiceReply, object]>([
    ['the model, with what it does not take', new Response(lines({ type: 'error', status: 400, message: 'No', missing: 'tools' })), { status: 400, message: 'No', missing: 'tools' }],
    ['the server before asking', refusal(401, { error: 'Falta la clave' }), { status: 401, message: 'Falta la clave' }],
    ['the network', new TypeError('Failed to fetch'), { status: 502 }],
    ['an answer without its end', new Response(ANSWER.slice(0, -40)), { status: 502, message: expect.stringContaining('se cortó') as string }],
    ['an answer without its last line', new Response(lines({ type: 'text', piece: 'x' })), { status: 502, message: expect.stringContaining('se cortó') as string }],
  ])('tells a failure of %s', async (_what, answer, failure) => {
    service(answer);
    const err: unknown = await chatOf(claude())(ASKED).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AssistError);
    expect(err).toMatchObject(failure);
  });

  it('stops when the person stops it', async () => {
    const control = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_ok, fail) => init.signal?.addEventListener('abort', () => fail(new Error('gone'))))),
    );
    const pending = chatOf(claude())({ ...ASKED, signal: control.signal });
    control.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('testConnection', () => {
  it('asks the service one word, straight from the browser in every mode', async () => {
    setMode('files');
    const calls = service(completionSays('ok'));
    await testConnection(compatible({ baseUrl: 'https://api.example/v1' }));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ url: 'https://api.example/v1/chat/completions', body: { messages: [{ role: 'system' }, { role: 'user', content: 'ok' }] } });
  });

  it('says that nobody answered when it takes too long', async () => {
    vi.useFakeTimers();
    try {
      const calls = service(() => new Promise<Response>(() => undefined));
      const pending = testConnection(compatible()).catch((err: unknown) => err);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(await pending).toMatchObject({ status: 502, message: expect.stringContaining('Example: timeout, 30 s') as string });
      expect(calls[0]?.signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
