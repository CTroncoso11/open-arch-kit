import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { followImports } from 'oak-format/engine/testing/import-graph.js';
import { bodyOf, bytesOf, claudeSays, claudeText, completionSays, completionText, eventStream, modelService, refusal, type ServiceReply } from '../test-utils/model-service.js';
import type { ChatReply, ChatRequest } from './chat.js';
import { AssistError, chatWith, PROVIDERS, type FetchLike, type ProviderConfig, type ProviderId } from './providers.js';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'sk-secret-value';

const isConsoleMethod = (key: PropertyKey): key is keyof Console =>
  typeof key === 'string' && key !== 'Console' && !key.startsWith('_') && typeof Reflect.get(console, key) === 'function';

function consoleMethods(): (keyof Console)[] {
  const names = new Set<keyof Console>();
  let target: object | null = console;
  while (target !== null && target !== Object.prototype) {
    for (const key of Reflect.ownKeys(target)) {
      if (isConsoleMethod(key)) names.add(key);
    }
    target = Reflect.getPrototypeOf(target);
  }
  return [...names];
}

/** Runs `action` while spying on every console method and fails if any output contains the key. */
async function withoutConsoleKey(action: () => Promise<void>): Promise<void> {
  const spies = consoleMethods().map((method) => {
    const spy = vi.spyOn(console, method);
    return {
      calls: (): readonly (readonly unknown[])[] => spy.mock.calls,
      restore: (): void => {
        spy.mockRestore();
      },
    };
  });
  expect(spies.length).toBeGreaterThan(0);
  try {
    await action();
    for (const spy of spies) {
      for (const call of spy.calls()) expect(format(...call)).not.toContain(KEY);
    }
  } finally {
    for (const spy of spies) spy.restore();
  }
}

const says = (provider: ProviderId): Response => (provider === 'anthropic' ? claudeSays('ok') : completionSays('ok'));
const textOf = (provider: ProviderId): string => (provider === 'anthropic' ? claudeText([{ type: 'text', text: 'ok' }]) : completionText([{ content: 'ok' }]));

const ASKED: ChatRequest = { system: 'system', turns: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }], tools: [] };
const WITH_ALL: ChatRequest = {
  ...ASKED,
  turns: [{ role: 'user', parts: [{ type: 'image', media: 'image/png', data: 'AAAA' }] }],
  tools: [{ name: 'read', description: '', schema: { type: 'object' } }],
};

const configured = (provider: ProviderId, fetch: FetchLike, over: Partial<ProviderConfig> = {}): ProviderConfig => ({ provider, model: 'test-model', key: KEY, baseUrl: 'https://api.example/v1', name: 'Example', fetch, ...over });

/** Asks and lets the waits between tries go by. */
async function outcome(cfg: ProviderConfig, request = ASKED): Promise<ChatReply | Error> {
  const answer = chatWith(cfg)(request).catch((err: Error) => err);
  await vi.runAllTimersAsync();
  return answer;
}

async function askedOf(provider: ProviderId, replies: ServiceReply[], request?: ChatRequest) {
  const { fetch, calls } = modelService(...replies);
  return { calls, result: await outcome(configured(provider, fetch), request) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const never: FetchLike = () => new Promise<Response>(() => undefined);

describe('providers', () => {
  it('imports no Node module and reads no environment variable', () => {
    const graph = followImports([join(SRC, 'assist/providers.ts')], { base: SRC });
    expect(graph.node).toEqual([]);
    const offenders = graph.modules.filter((module) => /\bprocess\.env\b/.test(readFileSync(join(SRC, module), 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe.each(PROVIDERS)('the key of %s', (provider) => {
  it('goes only in a header, never in the URL or the body of the request', async () => {
    const { calls, result } = await askedOf(provider, [says(provider)]);
    expect(result).toMatchObject({ turn: { text: 'ok' }, stop: 'end' });
    const [call] = calls;
    expect(call?.url).not.toContain(KEY);
    expect(JSON.stringify(call?.body)).not.toContain(KEY);
    expect(provider === 'anthropic' ? call?.headers['x-api-key'] : call?.headers.authorization).toContain(KEY);
  });

  it.each<[string, ServiceReply, number]>([
    ['the network', new Error(`connection reset while sending ${KEY}`), 502],
    ['what wraps it', new Error('fetch failed', { cause: new Error(KEY) }), 502],
    ['a refusal', refusal(401, { error: { message: KEY } }), 401],
    ['a failure of the service', refusal(500, { error: KEY }), 502],
    ['a failure inside the answer', eventStream(`data: ${JSON.stringify({ type: 'error', error: { type: KEY, message: KEY } })}\n\n`), 502],
    ['an answer that is not JSON', eventStream(`data: ${KEY}\n\n`), 502],
    ['a cut in the middle', () => eventStream(textOf(provider).slice(0, 60), new Error(KEY)), 502],
  ])('is never in an error nor in the console, even when %s carries it', async (_what, reply, status) => {
    await withoutConsoleKey(async () => {
      const { result } = await askedOf(provider, [reply]);
      expect(result).toBeInstanceOf(AssistError);
      expect(result).toMatchObject({ status });
      expect(format(result)).not.toContain(KEY);
    });
  });
});

describe('what goes wrong', () => {
  const t = serverTexts().assist;

  it('a 400 that blames the key says so without showing the answer (Gemini)', async () => {
    const gemini = (message: string) => askedOf('openai-compatible', [refusal(400, [{ error: { code: 400, message } }])], WITH_ALL);
    expect((await gemini('Please pass a valid API key')).result).toMatchObject({ status: 401, message: t.keyRejected('Example', 400) });
    expect((await gemini('Wrong field')).result).toMatchObject({ status: 502, message: t.answered('Example', 400), missing: undefined });
  });

  it.each([
    [400, 'registry.ollama.ai/library/gemma:2b does not support tools', 'tools'],
    [404, 'No endpoints found that support tool use', 'tools'],
    [400, '"auto" tool choice requires --enable-auto-tool-choice', 'tools'],
    [404, 'No endpoints found that support image input', 'images'],
    [400, 'messages[1]: unknown variant `image_url`, expected `text`', 'images'],
    [500, 'image input is not supported - hint: you may need to provide the mmproj', 'images'],
    [404, 'The model does not exist', undefined],
    [400, 'messages.3: tool_use ids were found without tool_result blocks', undefined],
    [500, 'The tool crashed', undefined],
  ])('%s with "%s" is missing: %s', async (status, message, missing) => {
    const { result } = await askedOf('openai-compatible', [refusal(status, { error: { message } })], WITH_ALL);
    expect(result).toBeInstanceOf(AssistError);
    expect(result).toMatchObject({ missing });
    expect(String(result)).not.toContain(message);
  });

  it('nothing is missing that was not asked for', async () => {
    const { result } = await askedOf('openai-compatible', [refusal(404, { error: { message: 'does not support tools or images' } })]);
    expect(result).toMatchObject({ missing: undefined, message: t.notFound('Example') });
  });

  it('a web page is not an answer', async () => {
    const page = new Response('<!doctype html><p>data: hi</p>', { headers: { 'content-type': 'text/html' } });
    expect((await askedOf('openai-compatible', [page])).result).toMatchObject({ status: 502, message: t.notJson('Example') });
  });

  it('explains that a provider may refuse web pages when the browser blocks the request', async () => {
    const { fetch } = modelService(new TypeError('Failed to fetch'));
    expect(await outcome(configured('anthropic', fetch, { browser: true }))).toMatchObject({ message: t.refusesBrowser('Anthropic') });
  });
});

describe.each(PROVIDERS)('trying again with %s', (provider) => {
  const busy = (status: number, headers?: Record<string, string>): Response => refusal(status, { error: {} }, headers);

  it.each<[string, ServiceReply]>([
    ['429', busy(429)],
    ['503', busy(503)],
    ['529', busy(529)],
    ['a lost connection', new Error('reset')],
    ['a cut before the answer', () => new Response(bodyOf([bytesOf(': wait\n\n')], new Error('reset')))],
  ])('goes on after %s', async (_what, reply) => {
    const { calls, result } = await askedOf(provider, [reply, reply, says(provider)]);
    expect(result).toMatchObject({ turn: { text: 'ok' } });
    expect(calls).toHaveLength(3);
  });

  it('stops after two more tries', async () => {
    const { calls, result } = await askedOf(provider, [busy(429)]);
    expect(result).toMatchObject({ status: 429 });
    expect(calls).toHaveLength(3);
  });

  it.each([400, 401, 404, 500])('does not repeat a %s', async (status) => {
    expect((await askedOf(provider, [busy(status)])).calls).toHaveLength(1);
  });

  it('does not repeat an answer that had begun', async () => {
    const said: string[] = [];
    const text = textOf(provider);
    const { calls } = await askedOf(provider, [() => eventStream(text.slice(0, text.indexOf('\n\n', text.indexOf('"ok"')) + 2), new Error('reset'))], { ...ASKED, onText: (piece) => said.push(piece) });
    expect(calls).toHaveLength(1);
    expect(said).toEqual(['ok']);
  });

  it('waits what the service asks, and does not wait more than 20 seconds', async () => {
    const { fetch, calls } = modelService(busy(429, { 'retry-after': '20' }), busy(503, { 'retry-after': '21' }));
    const pending = chatWith(configured(provider, fetch))(ASKED).catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(19_900);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toHaveLength(2);
    expect(await pending).toBeInstanceOf(AssistError);
    expect(calls).toHaveLength(2);
  });

  it('understands a date as the time to wait', async () => {
    const { fetch, calls } = modelService(busy(429, { 'retry-after': new Date(Date.now() + 5000).toUTCString() }), says(provider));
    const pending = chatWith(configured(provider, fetch))(ASKED);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2100);
    expect(await pending).toMatchObject({ stop: 'end' });
  });
});

describe.each(PROVIDERS)('giving up with %s', (provider) => {
  const stopped = async (fetch: FetchLike, calls: { signal?: AbortSignal | null }[]): Promise<void> => {
    await withoutConsoleKey(async () => {
      const control = new AbortController();
      const pending = chatWith(configured(provider, fetch))({ ...ASKED, signal: control.signal }).catch((err: unknown) => err);
      await vi.advanceTimersByTimeAsync(10);
      control.abort();
      expect(await pending).toMatchObject({ name: 'AbortError' });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.signal?.aborted).toBe(true);
      await vi.runAllTimersAsync();
      expect(calls).toHaveLength(1);
    });
  };

  it.each<[string, () => Response | Promise<Response>]>([
    ['before the answer', () => new Promise<Response>(() => undefined)],
    ['in the middle of the answer', () => new Response(new ReadableStream({ start: (control) => control.enqueue(bytesOf(textOf(provider).slice(0, 90))) }))],
    ['while it waits to try again', () => refusal(429, {}, { 'retry-after': '15' })],
  ])('stops at once %s, and cancels the request', async (_when, reply) => {
    const { fetch, calls } = modelService(reply);
    await stopped(fetch, calls);
  });

  it('asks nothing when it was already stopped', async () => {
    const { fetch, calls } = modelService(says(provider));
    await expect(chatWith(configured(provider, fetch))({ ...ASKED, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toHaveLength(0);
  });

  it('gives up after 180 seconds with nothing new, and cancels the request', async () => {
    let seen: AbortSignal | null | undefined;
    const pending = chatWith(
      configured(provider, (url, init) => {
        seen = init.signal;
        return never(url, init);
      }),
    )(ASKED).catch((err: unknown) => err);
    await vi.advanceTimersByTimeAsync(179_000);
    expect(seen?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toMatchObject({ status: 502, message: serverTexts().assist.unreachable(provider === 'anthropic' ? 'Anthropic' : 'Example', 'timeout, 180 s') });
    expect(seen?.aborted).toBe(true);
  });

  it('lets an answer take as long as it needs while something comes', async () => {
    const pieces = [...[1, 2, 3, 4].map(() => ': still here\n\n'), textOf(provider)];
    const slow = new ReadableStream<Uint8Array>({
      async pull(control) {
        await new Promise((ok) => setTimeout(ok, 100_000));
        const piece = pieces.shift();
        if (piece === undefined) control.close();
        else control.enqueue(bytesOf(piece));
      },
    });
    const { result } = await askedOf(provider, [() => new Response(slow)]);
    expect(result).toMatchObject({ turn: { text: 'ok' } });
  });
});
