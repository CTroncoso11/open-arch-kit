import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatRequest } from './assist/chat.js';
import { AssistError } from './assist/providers.js';
import { ChatBodySchema, type ChatLine } from './assist/wire.js';
import { answerChat, chatFor, type ChatOptions } from './live-assist.js';
import { claudeAnswer, claudeSays, completionSays, modelService, refusal } from './test-utils/model-service.js';

const ASKED: ChatRequest = { system: 'system', turns: [{ role: 'user', parts: [{ type: 'text', text: 'hola' }] }], tools: [] };

const ask = async (opts: ChatOptions, baseUrl?: string) => (await chatFor(baseUrl, opts))(ASKED);

beforeEach(() => {
  for (const name of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'OPENAI_MODEL']) vi.stubEnv(name, '');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const portOf = (server: Server): number => {
  const address = server.address();
  return typeof address === 'object' && address !== null ? address.port : 0;
};

describe('chatFor', () => {
  it('asks Claude with the default model, or with the one of the request', async () => {
    const { fetch, calls } = modelService(claudeSays('ok'));
    await ask({ key: ' sk-secret ', fetch });
    await ask({ key: 'k', model: 'claude-haiku-5-5', fetch });
    expect(calls[0]).toMatchObject({ url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': 'sk-secret' }, body: { model: 'claude-sonnet-5-6' } });
    expect(calls[0]?.headers).not.toHaveProperty('anthropic-dangerous-direct-browser-access');
    expect(calls[1]?.body.model).toBe('claude-haiku-5-5');
  });

  it('falls back to ANTHROPIC_API_KEY and fails clearly without any key', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-env');
    const { fetch, calls } = modelService(claudeSays('ok'));
    await ask({ fetch });
    expect(calls[0]?.headers['x-api-key']).toBe('sk-env');
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    await expect(ask({ fetch })).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(1);
  });

  it('talks to an OpenAI-compatible base URL, and lends the key of the server only to its own', async () => {
    const { fetch, calls } = modelService(completionSays('ok'));
    const openai = { provider: 'openai-compatible', model: 'm', fetch };
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai');
    await ask(openai, 'http://127.0.0.1:11434/v1/');
    await ask(openai);
    await ask({ ...openai, resolve: async () => ['93.184.216.34'] }, 'https://otro.example/v1');
    expect(calls.map(({ url }) => url)).toEqual(['http://127.0.0.1:11434/v1/chat/completions', 'https://api.openai.com/v1/chat/completions', 'https://otro.example/v1/chat/completions']);
    expect(calls.map(({ headers }) => headers.authorization)).toEqual([undefined, 'Bearer sk-openai', undefined]);
  });

  it('never sends the prompt to a link-local address, nor to local ones for a caller on another machine', async () => {
    const { fetch, calls } = modelService(completionSays('ok'));
    const openai = { provider: 'openai-compatible', model: 'm', fetch };
    await expect(ask(openai, 'http://169.254.169.254/latest/meta-data#')).rejects.toMatchObject({ status: 400 });
    await expect(ask({ ...openai, remote: true }, 'http://127.0.0.1:4980/api/cloud/docs#')).rejects.toMatchObject({ status: 400 });
    await expect(ask({ ...openai, remote: true }, 'http://localhost:11434/v1')).rejects.toMatchObject({ status: 400 });
    await expect(ask({ ...openai, remote: true, resolve: async () => ['192.168.1.10'] }, 'http://interno.example/v1')).rejects.toMatchObject({ status: 400 });
    await expect(ask({ ...openai, remote: true }, 'http://[64:ff9b::7f00:1]/v1')).rejects.toMatchObject({ status: 400 });
    await expect(ask({ ...openai, remote: true, resolve: () => Promise.reject(new Error('ENOTFOUND')) }, 'http://nadie.example/v1')).rejects.toMatchObject({ status: 502 });
    expect(calls).toHaveLength(0);
    await ask({ ...openai, remote: true, resolve: async () => ['93.184.216.34'] }, 'https://api.example/v1');
    expect(calls).toHaveLength(1);
  });

  it('goes to the address that it checked, and does not ask for the name again', async () => {
    const hosts: (string | undefined)[] = [];
    const server = createServer((req, res) => {
      hosts.push(req.headers.host);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }] }));
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    try {
      const resolve = vi.fn(async () => ['127.0.0.1']);
      // Nobody has this name: only the address that was checked can answer.
      await ask({ provider: 'openai-compatible', model: 'm', resolve }, `http://models.invalid:${portOf(server)}/v1`).catch((err: unknown) => {
        if (hosts.length === 0) throw err;
      });
      expect(hosts).toEqual([`models.invalid:${portOf(server)}`]);
      expect(resolve).toHaveBeenCalledTimes(1);
    } finally {
      server.close();
    }
  });

  it('refuses a name that leads to a link-local address, also for a caller on this machine', async () => {
    const { fetch, calls } = modelService(completionSays('ok'));
    await expect(ask({ provider: 'openai-compatible', model: 'm', fetch, resolve: async () => ['169.254.169.254'] }, 'http://metadata.example/v1')).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(0);
  });

  it('does not follow an answer that sends to another address', async () => {
    const reached: string[] = [];
    const inner = createServer((req, res) => {
      reached.push(req.url ?? '');
      res.end('{}');
    });
    const outer = createServer((_req, res) => res.writeHead(307, { location: `http://127.0.0.1:${portOf(inner)}/v1/chat/completions` }).end());
    await Promise.all([inner, outer].map((server) => new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))));
    try {
      await expect(ask({ provider: 'openai-compatible', model: 'm' }, `http://127.0.0.1:${portOf(outer)}/v1`)).rejects.toMatchObject({ status: 502 });
      expect(reached).toEqual([]);
    } finally {
      inner.close();
      outer.close();
    }
  });

  it('does not lend the server key to a caller on another machine', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-env');
    const { fetch, calls } = modelService(claudeSays('ok'));
    await expect(ask({ fetch, remote: true })).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(0);
  });

  it('refuses an unknown provider and a missing OpenAI-compatible model', async () => {
    const { fetch, calls } = modelService(claudeSays('ok'));
    await expect(ask({ provider: 'gemini', fetch })).rejects.toMatchObject({ status: 400 });
    await expect(ask({ provider: 'openai-compatible', fetch })).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(0);
  });
});

describe('answerChat', () => {
  const linesOf = async (opts: ChatOptions, signal = new AbortController().signal): Promise<ChatLine[]> => {
    const lines: ChatLine[] = [];
    await answerChat(await chatFor(undefined, { key: 'sk-secret', ...opts }), { ...ASKED, turns: [...ASKED.turns], tools: [] }, (line) => void lines.push(line), signal);
    return lines;
  };

  it('tells the text as it comes, and the reply with its raw message at the end', async () => {
    const content = [{ type: 'text', text: 'Uno' }, { type: 'text', text: 'Dos' }];
    const lines = await linesOf({ fetch: modelService(claudeAnswer(content)).fetch });
    expect(lines).toMatchObject([{ type: 'text', piece: 'Uno' }, { type: 'text', piece: '\n\nDos' }, { type: 'done', reply: { stop: 'end', turn: { text: 'Uno\n\nDos', raw: content } } }]);
  });

  it('tells a failure in the last line, without the words of the service nor the key', async () => {
    const { fetch } = modelService(refusal(500, { error: 'SECRETO sk-secret' }));
    const lines = await linesOf({ fetch });
    expect(lines).toMatchObject([{ type: 'error', status: 502 }]);
    expect(JSON.stringify(lines)).not.toMatch(/SECRETO|sk-secret/);
  });

  it('says what the model does not take', async () => {
    const lines: ChatLine[] = [];
    const chat = () => Promise.reject(new AssistError(400, 'no', 'images'));
    await answerChat(chat, { ...ASKED, turns: [...ASKED.turns], tools: [] }, (line) => void lines.push(line), new AbortController().signal);
    expect(lines).toEqual([{ type: 'error', status: 400, message: 'no', missing: 'images' }]);
  });

  it('says nothing to an editor that went away', async () => {
    expect(await linesOf({ fetch: modelService(claudeSays('ok')).fetch }, AbortSignal.abort())).toEqual([]);
  });
});

describe('ChatBodySchema', () => {
  const image = (data: string) => ({ ...ASKED, turns: [{ role: 'user', parts: [{ type: 'image', media: 'image/png', data }] }] });

  it('takes a whole conversation, and leaves the raw messages as they are', () => {
    const raw = [{ z: 1, type: 'thinking', signature: 'x', a: null }];
    const turns = [...ASKED.turns, { role: 'assistant', text: '', calls: [{ id: 'a', name: 'read', input: { b: 1 } }], raw }, { role: 'tools', answers: [{ id: 'a', parts: [], isError: true }] }];
    const parsed = ChatBodySchema.parse({ ...ASKED, turns });
    expect(JSON.stringify(parsed.turns[1])).toContain(JSON.stringify(raw));
    expect(parsed.turns).toEqual(turns);
  });

  it.each([
    ['no turns', { ...ASKED, turns: [] }],
    ['an unknown role', { ...ASKED, turns: [{ role: 'system', parts: [] }] }],
    ['an address that is not one', { ...ASKED, baseUrl: 'nope' }],
    ['an image that is not base64', image('data:image/png;base64,AAAA')],
    ['an image that is too big', image('A'.repeat(7_000_001))],
    ['too many turns', { ...ASKED, turns: Array(501).fill(ASKED.turns[0]) }],
  ])('refuses %s', (_what, body) => {
    expect(ChatBodySchema.safeParse(body).success).toBe(false);
  });
});
