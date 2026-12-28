import * as Effect from 'effect/Effect';
import type { Chat, ChatReply, ChatRequest } from '../../../src/assist/chat.ts';
import { AssistError, chatWith, DEFAULT_ANTHROPIC_MODEL, DEFAULT_OPENAI_BASE_URL, parseProvider, type ProviderConfig } from '../../../src/assist/providers.ts';
import { NotJsonError } from '../../../src/assist/providers/events.ts';
import { endedEarly, LostConnection } from '../../../src/assist/providers/failures.ts';
import { linesOf } from '../../../src/assist/providers/lines.ts';
import { listen } from '../../../src/assist/providers/listen.ts';
import { ChatLineSchema, type ChatBody, type ChatLine } from '../../../src/assist/wire.ts';
import { aborted, promised, trying } from '../../../src/effects.ts';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import type { AssistAuth } from '../api/assist';
import { ApiError, failure } from '../api/client';
import { errorText } from '../api/errors';
import { isCollab, useMode } from '../sync/mode';
import { checkBrowserBaseUrl } from './base-url';

/** A chosen service: its key, its model and, when it is not the usual one, its address. */
export type Connection = AssistAuth & { baseUrl?: string };

/** Who to ask and how, once the model, the key and the address are right for a web page. */
function browserConfig({ baseUrl: requestedUrl, ...auth }: Connection): ProviderConfig {
  const provider = parseProvider(auth.provider);
  const model = auth.model.trim() || (provider === 'anthropic' ? DEFAULT_ANTHROPIC_MODEL : '');
  if (!model) throw new AssistError(400, serverTexts().assist.noModel);
  const key = auth.key.trim() || undefined;
  if (provider === 'anthropic' && !key) throw new AssistError(401, serverTexts().assist.noAnthropicKeyBrowser);
  const baseUrl = provider === 'openai-compatible' ? requestedUrl?.trim() || DEFAULT_OPENAI_BASE_URL : DEFAULT_OPENAI_BASE_URL;
  // A server of one's own runs next to models of one's own (http://127.0.0.1:11434/v1).
  if (provider === 'openai-compatible' && useMode.getState().mode === 'cloud') checkBrowserBaseUrl(baseUrl);
  return { provider, model, key, baseUrl, name: auth.name, fetch: (input, init) => fetch(input, init), browser: true };
}

function headersOf(auth: AssistAuth): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'x-oak-ai-provider': auth.provider };
  if (auth.model.trim()) headers['x-oak-ai-model'] = auth.model.trim();
  if (auth.key.trim()) headers['x-oak-ai-key'] = auth.key.trim();
  return headers;
}

const LOCAL_SERVER = 'open-arch-kit';

function lineOf(text: string): ChatLine {
  try {
    return ChatLineSchema.parse(JSON.parse(text));
  } catch {
    throw endedEarly(LOCAL_SERVER);
  }
}

function localFailure(err: unknown): AssistError {
  if (err instanceof AssistError) return err;
  if (err instanceof NotJsonError) return endedEarly(LOCAL_SERVER);
  if (err instanceof LostConnection) return localFailure(err.reason);
  return new AssistError(err instanceof ApiError ? err.status : 502, errorText(err));
}

/** Through the local server, which can have the key; its address rules are its own. */
function serverChat({ baseUrl, ...auth }: Connection): Chat {
  const ask = async ({ system, turns, tools, onText, signal }: ChatRequest): ReturnType<Chat> => {
    const url = baseUrl?.trim();
    const body: ChatBody = { system, turns: [...turns], tools: [...tools], ...(url ? { baseUrl: url } : {}) };
    let reply: ChatReply | undefined;
    await listen({
      open: (gone) => fetch('/api/assist/chat', { method: 'POST', headers: headersOf(auth), body: JSON.stringify(body), signal: gone }),
      refused: failure,
      read: linesOf,
      take: (text) => {
        const line = lineOf(text);
        if (line.type === 'error') throw new AssistError(line.status, line.message, line.missing);
        if (line.type === 'text') onText?.(line.piece);
        else reply = line.reply;
        return reply !== undefined;
      },
      signal,
    });
    if (reply === undefined) throw endedEarly(LOCAL_SERVER);
    return reply;
  };
  return async (request) => {
    try {
      return await ask(request);
    } catch (err) {
      throw request.signal?.aborted ? aborted() : localFailure(err);
    }
  };
}

/** One conversation with the chosen model. With the collaborative editor the key only goes to its service. */
export function chatOf(connection: Connection): Chat {
  let chat: Chat | undefined;
  return async (request) => {
    chat ??= isCollab() ? chatWith(browserConfig(connection)) : serverChat(connection);
    return chat(request);
  };
}

const TEST_TIMEOUT_MS = 30_000;

/** Asks the provider for one word: throws what is wrong with the key, the model or the address. */
export async function testConnection(connection: Connection): Promise<void> {
  const cfg = browserConfig(connection);
  const t = serverTexts().assist;
  const answer = trying((signal) => chatWith(cfg)({ system: 'Answer only: ok', turns: [{ role: 'user', parts: [{ type: 'text', text: 'ok' }] }], tools: [], signal }));
  const late = (): Effect.Effect<never, AssistError> => Effect.fail(new AssistError(502, t.unreachable(cfg.name ?? t.theProvider, `timeout, ${TEST_TIMEOUT_MS / 1000} s`)));
  await promised(answer.pipe(Effect.timeoutOrElse({ duration: TEST_TIMEOUT_MS, orElse: late })));
}
