import { isIP } from 'node:net';
import type { Chat } from './assist/chat.js';
import { AssistError, chatWith, DEFAULT_ANTHROPIC_MODEL, DEFAULT_OPENAI_BASE_URL, parseProvider, type FetchLike, type ProviderId } from './assist/providers.js';
import type { ChatBody, ChatLine } from './assist/wire.js';
import { failureOf } from 'oak-format/engine/failure.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { fetchAt } from './live-fetch.js';
import { isLinkLocal, isPrivate, resolveHost, type ResolveHost } from './private-address.js';

export interface ChatOptions {
  key?: string;
  provider?: string;
  model?: string;
  fetch?: FetchLike;
  /** The caller is on another machine (LAN): it cannot use the server's keys nor point the server at local addresses. */
  remote?: boolean;
  /** Resolves a host name to its addresses; tests pass a stand-in. */
  resolve?: ResolveHost;
}

/**
 * Where the server may send the prompt: never to a link-local address (cloud metadata), and, for a caller on another
 * machine, never to this machine or the local network. The server's own OPENAI_BASE_URL is always allowed. Returns the
 * addresses of a name that was looked up: the prompt goes to one of those, and the name is not looked up again.
 */
async function checkBaseUrl(baseUrl: string, serverBase: string, opts: ChatOptions): Promise<string[] | undefined> {
  if (baseUrl === serverBase) return undefined;
  const host = new URL(baseUrl).hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const literal = isIP(host) !== 0;
  const isHere = host === 'localhost' || host.endsWith('.localhost');
  const found = literal || isHere ? [] : await (opts.resolve ?? resolveHost)(host).catch(() => []);
  const addresses = literal ? [host] : isHere ? ['127.0.0.1'] : found;
  if (addresses.length === 0) throw new AssistError(502, serverTexts().assist.unreachable(host, 'DNS'));
  if (addresses.some(isLinkLocal)) throw new AssistError(400, serverTexts().assist.reservedUrl);
  if (opts.remote && addresses.some(isPrivate)) {
    throw new AssistError(400, serverTexts().assist.privateUrl);
  }
  return found.length > 0 ? found : undefined;
}

const envKey = (provider: ProviderId): string | undefined => (provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY) || undefined;

/** Who to ask and with which key, once the provider, the model and the address are right. */
export async function chatFor(requestedUrl: string | undefined, opts: ChatOptions = {}): Promise<Chat> {
  const provider = parseProvider(opts.provider);
  const model = opts.model?.trim() || (provider === 'anthropic' ? DEFAULT_ANTHROPIC_MODEL : process.env.OPENAI_MODEL);
  if (!model) throw new AssistError(400, serverTexts().assist.noModel);
  const serverBase = process.env.OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL;
  const baseUrl = requestedUrl ?? serverBase;
  const checked = provider === 'openai-compatible' ? await checkBaseUrl(baseUrl, serverBase, opts) : undefined;
  const serverKey = !opts.remote && (provider === 'anthropic' || baseUrl === serverBase);
  const key = opts.key?.trim() || (serverKey ? envKey(provider) : undefined);
  if (provider === 'anthropic' && !key) throw new AssistError(401, serverTexts().assist.noAnthropicKey);
  const send = opts.fetch ?? (checked ? fetchAt(checked) : (input, init) => fetch(input, init));
  // Where an answer redirects to went through no check, so it is one that says no.
  return chatWith({ provider, model, key, baseUrl, fetch: (input, init) => send(input, { ...init, redirect: 'manual' }) });
}

/** Asks the model for its next turn and tells it line by line; the last line is the reply, or what went wrong. */
export async function answerChat(chat: Chat, { system, turns, tools }: ChatBody, write: (line: ChatLine) => void, signal: AbortSignal): Promise<void> {
  try {
    write({ type: 'done', reply: await chat({ system, turns, tools, signal, onText: (piece) => write({ type: 'text', piece }) }) });
  } catch (err) {
    if (signal.aborted) return;
    if (err instanceof AssistError) return write({ type: 'error', status: err.status, message: err.message, missing: err.missing });
    const { status, error } = failureOf(err);
    write({ type: 'error', status, message: error });
  }
}
