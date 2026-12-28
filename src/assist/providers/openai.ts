import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { NO_USAGE, type AssistantTurn, type Chat, type ChatReply, type ChatRequest, type ChatStop, type ImagePart, type Part, type ToolsTurn, type Turn, type Usage } from '../chat.js';
import type { ProviderConfig } from './config.js';
import { DONE, type ServiceEvent } from './events.js';
import { endedEarly, RefusedRequest } from './failures.js';
import { askService } from './request.js';
import { argumentsOf, callOf, NOTHING_SAID } from './tool-calls.js';

type Message = Record<string, unknown>;

const isImage = (part: Part): part is ImagePart => part.type === 'image';
const textOf = (parts: readonly Part[]): string => parts.flatMap((part) => (isImage(part) || part.text === '' ? [] : [part.text])).join('\n\n');
const textPart = (text: string): Message => ({ type: 'text', text });
const imagePart = ({ media, data }: ImagePart): Message => ({ type: 'image_url', image_url: { url: `data:${media};base64,${data}` } });

/** Plain text when there are no images: the smallest services take nothing else. */
function userMessage(parts: readonly Part[]): Message {
  if (!parts.some(isImage)) return { role: 'user', content: textOf(parts) };
  return { role: 'user', content: parts.flatMap((part) => (isImage(part) ? [imagePart(part)] : part.text === '' ? [] : [textPart(part.text)])) };
}

/** An answer of a tool only takes text, so all their images go together after them. */
function toolMessages({ answers }: ToolsTurn): Message[] {
  const told = answers.map(({ id, parts, isError }): Message => {
    const text = textOf(parts) || (parts.some(isImage) ? 'The image is in the next message.' : 'Done.');
    return { role: 'tool', tool_call_id: id, content: isError ? `Error: ${text}` : text };
  });
  const shown = answers.flatMap(({ id, parts }) => {
    const images = parts.filter(isImage);
    return images.length === 0 ? [] : [textPart(`Image of the answer ${id}:`), ...images.map(imagePart)];
  });
  return shown.length === 0 ? told : [...told, { role: 'user', content: shown }];
}

/** The message as it came. The calls of an answer that was cut did not run, and nobody takes a call without its answer. */
function assistantMessage({ raw, text, calls }: AssistantTurn): Message {
  const ran = calls.length > 0;
  if (!isObject(raw)) {
    const asked = calls.map(({ id, name, input }) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(input) } }));
    return { role: 'assistant', content: text || (ran ? null : NOTHING_SAID), ...(ran ? { tool_calls: asked } : {}) };
  }
  if (ran) return raw;
  const { tool_calls: _left, ...said } = raw;
  return { ...said, content: said.content || NOTHING_SAID };
}

function messagesOf(turn: Turn): Message[] {
  if (turn.role === 'user') return [userMessage(turn.parts)];
  return turn.role === 'tools' ? toolMessages(turn) : [assistantMessage(turn)];
}

const textIn = (value: Json | undefined): string => (typeof value === 'string' ? value : '');

/** Adds a field to one that comes in pieces: texts and lists grow, and the rest is what came last. */
function grown(before: Json | undefined, piece: Json): Json {
  if (typeof before === 'string' && typeof piece === 'string') return before + piece;
  if (Array.isArray(before) && Array.isArray(piece)) return piece.reduce<Json[]>(withDetail, before);
  return isObject(before) && isObject(piece) ? { ...before, ...piece } : piece;
}

const GROWING: ReadonlySet<string> = new Set(['text', 'summary', 'signature']);

/** The reasoning of OpenRouter comes in pieces of the same detail, and its signature is of the whole of it. */
function withDetail(details: Json[], piece: Json): Json[] {
  const last = details.at(-1);
  const same = isObject(last) && isObject(piece) && last.type === piece.type && last.index === piece.index && (!last.id || !piece.id || last.id === piece.id);
  if (!same || !Object.keys(piece).some((name) => GROWING.has(name))) return [...details, piece];
  const next: JsonObject = { ...last };
  for (const [name, value] of Object.entries(piece)) {
    if (value !== null) next[name] = GROWING.has(name) ? grown(next[name], value) : value;
  }
  return [...details.slice(0, -1), next];
}

/** A call while its pieces come. `extra` is what the service added to it (the signature of Gemini). */
interface OpenCall {
  index: Json;
  id: string;
  name: string;
  text: string;
  extra: JsonObject;
  extraFunction: JsonObject;
}

const STOPS: Readonly<Record<string, ChatStop>> = { length: 'cut', max_tokens: 'cut', content_filter: 'refused' };

class CompletionReader {
  finished = false;
  text = '';
  private finish = '';
  private usage = NO_USAGE;
  private readonly fields: JsonObject = {};
  private readonly calls: OpenCall[] = [];

  constructor(private readonly say: ((piece: string) => void) | undefined) {}

  read(event: ServiceEvent): void {
    if (event === DONE) {
      this.finished = true;
      return;
    }
    if (!isObject(event)) return;
    if (isObject(event.usage)) this.usage = usageOf(event.usage);
    const choice = Array.isArray(event.choices) ? event.choices[0] : undefined;
    if (!isObject(choice)) return;
    const piece = isObject(choice.delta) ? choice.delta : choice.message;
    if (isObject(piece)) this.grow(piece);
    if (isObject(choice.message)) this.finished = true;
    if (choice.finish_reason === 'error') throw new RefusedRequest(500, '');
    if (typeof choice.finish_reason === 'string' && choice.finish_reason !== '') {
      this.finish = choice.finish_reason;
      this.finished = true;
    }
  }

  reply(turn: number): ChatReply {
    this.calls.forEach((call, at) => (call.id ||= `call_${turn}_${at}`));
    const stop = STOPS[this.finish] ?? (textIn(this.fields.refusal) !== '' ? 'refused' : this.calls.length > 0 ? 'tools' : 'end');
    const asked = this.calls.map(({ id, name, text, extra, extraFunction }): JsonObject => {
      const { input, broken } = argumentsOf(text);
      const whole = broken === undefined && text.trim() !== '' ? text : JSON.stringify(input);
      return { type: 'function', ...extra, id, function: { ...extraFunction, name, arguments: whole } };
    });
    const raw: JsonObject = { content: null, ...this.fields, role: 'assistant', ...(asked.length > 0 ? { tool_calls: asked } : {}) };
    const calls = stop === 'tools' ? this.calls.map(({ id, name, text }) => callOf(id, name, text)) : [];
    return { turn: { role: 'assistant', text: this.text, calls, raw }, stop, usage: this.usage };
  }

  private grow({ role: _role, tool_calls: calls, ...fields }: JsonObject): void {
    for (const [name, piece] of Object.entries(fields)) {
      if (piece !== null && piece !== undefined) this.fields[name] = grown(this.fields[name], piece);
    }
    this.hear(fields.content);
    if (Array.isArray(calls)) for (const call of calls) if (isObject(call)) this.growCall(call);
  }

  /** Some services send the text in parts, next to those of the reasoning. */
  private hear(content: Json | undefined): void {
    const parts = Array.isArray(content) ? content.filter(isObject).filter((part) => part.type === 'text') : [];
    const said = textIn(content) || parts.map((part) => textIn(part.text)).join('');
    if (said === '') return;
    this.text += said;
    this.say?.(said);
  }

  /** By its index; but some services give the same one, or none, to calls with different ids. */
  private callOf({ index = null, id }: JsonObject): OpenCall {
    const named = textIn(id);
    const newest = [...this.calls].reverse();
    const open = newest.find((call) => (named === '' || call.id === '' || call.id === named) && (index === null || call.index === index));
    if (open !== undefined) return open;
    const call: OpenCall = { index, id: named, name: '', text: '', extra: {}, extraFunction: {} };
    this.calls.push(call);
    return call;
  }

  private growCall(piece: JsonObject): void {
    const call = this.callOf(piece);
    const { index: _index, id, function: asked, ...extra } = piece;
    call.id ||= textIn(id);
    for (const [name, value] of Object.entries(extra)) if (value !== null) call.extra[name] = isObject(value) ? grown(call.extra[name], value) : value;
    if (!isObject(asked)) return;
    const { name, arguments: text, ...rest } = asked;
    call.name ||= textIn(name);
    call.text += isObject(text) ? JSON.stringify(text) : textIn(text);
    Object.assign(call.extraFunction, rest);
  }
}

function usageOf(usage: JsonObject): Usage {
  const count = (value: Json | undefined): number => (typeof value === 'number' ? value : 0);
  const details = isObject(usage.prompt_tokens_details) ? usage.prompt_tokens_details : {};
  const cacheRead = count(details.cached_tokens);
  const cacheWrite = count(details.cache_write_tokens);
  return {
    input: Math.max(0, count(usage.prompt_tokens) - cacheRead - cacheWrite),
    output: count(usage.completion_tokens),
    cacheRead,
    cacheWrite,
    ...(typeof usage.cost === 'number' ? { cost: usage.cost } : {}),
  };
}

const refusesUsage = (err: unknown): boolean => err instanceof RefusedRequest && (err.status === 400 || err.status === 422) && /stream_options|include_usage/i.test(err.words);

export function openAiChat(cfg: ProviderConfig, name: string): Chat {
  let asksUsage = true;

  const send = async (request: ChatRequest): Promise<CompletionReader> => {
    const url = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const headers: Record<string, string> = cfg.key ? { authorization: `Bearer ${cfg.key}` } : {};
    const tools = request.tools.map(({ schema, ...tool }) => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: schema } }));
    const body = {
      model: cfg.model,
      stream: true,
      ...(asksUsage ? { stream_options: { include_usage: true } } : {}),
      messages: [{ role: 'system', content: request.system }, ...request.turns.flatMap(messagesOf)],
      ...(tools.length > 0 ? { tools } : {}),
    };
    const reader = new CompletionReader(request.onText);
    try {
      await askService({ fetch: cfg.fetch, url, headers, body, signal: request.signal }, (event) => {
        reader.read(event);
        return event === DONE;
      });
    } catch (err) {
      if (asksUsage && refusesUsage(err)) {
        asksUsage = false;
        return send(request);
      }
      // The answer is whole: what was cut is only the count of its tokens.
      if (!reader.finished || request.signal?.aborted) throw err;
    }
    if (!reader.finished) throw endedEarly(name);
    return reader;
  };

  return async (request) => (await send(request)).reply(request.turns.length);
}
