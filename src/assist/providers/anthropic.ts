import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { addUsage, NO_USAGE, type AssistantTurn, type Chat, type ChatReply, type ChatRequest, type ChatStop, type Part, type ToolAnswer, type ToolCall, type Turn, type Usage } from '../chat.js';
import { AssistError } from '../errors.js';
import { costOf } from '../prices.js';
import type { ProviderConfig } from './config.js';
import type { ServiceEvent } from './events.js';
import { endedEarly, RefusedRequest } from './failures.js';
import { askService } from './request.js';
import { argumentsOf, callOf, NOTHING_SAID } from './tool-calls.js';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const VERSION = '2023-06-01';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Models that accept server-side refusal fallbacks (`fallbacks: "default"`). */
const FALLBACK_MODELS: ReadonlySet<string> = new Set([
  'claude-sonnet-5-6',
  'claude-opus-5-6',
  'claude-sonnet-5-5',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-fable-5-1',
  'claude-fable-5-2',
]);
/** Thinking counts in it too. */
const MAX_TOKENS = 64_000;
/** Times that a long turn that the service pauses goes on. */
const MAX_RESUMES = 5;

const CACHED = { cache_control: { type: 'ephemeral' } } as const;

type Block = JsonObject;
interface Message {
  role: 'user' | 'assistant';
  content: Record<string, unknown>[];
}

const isBlocks = (raw: unknown): raw is Block[] => Array.isArray(raw) && raw.every((block) => isObject(block) && typeof block.type === 'string');
const isThinking = (block: Block): boolean => block.type === 'thinking' || block.type === 'redacted_thinking';
const afterFallback = (blocks: readonly Block[]): number => blocks.map(({ type }) => type).lastIndexOf('fallback') + 1;

function partBlocks(parts: readonly Part[]): Record<string, unknown>[] {
  return parts.flatMap((part): Record<string, unknown>[] => {
    if (part.type === 'image') return [{ type: 'image', source: { type: 'base64', media_type: part.media, data: part.data } }];
    return part.text === '' ? [] : [{ type: 'text', text: part.text }];
  });
}

const answerBlock = ({ id, parts, isError }: ToolAnswer): Record<string, unknown> => ({
  type: 'tool_result',
  tool_use_id: id,
  content: partBlocks(parts),
  ...(isError ? { is_error: true } : {}),
});

/**
 * The blocks as they came, less what the service does not take back: what a model that was replaced in the middle of
 * its answer thought and called, the calls that nobody ran, and empty texts.
 */
function echoOf({ raw, text, calls }: AssistantTurn): Record<string, unknown>[] {
  if (!isBlocks(raw)) {
    const said = text === '' && calls.length > 0 ? [] : [{ type: 'text', text: text || NOTHING_SAID }];
    return [...said, ...calls.map(({ id, name, input }) => ({ type: 'tool_use', id, name, input }))];
  }
  const final = afterFallback(raw);
  const ran = new Set(calls.map(({ id }) => id));
  const kept = raw.filter((block, at) => {
    if (block.type === 'text') return block.text !== '';
    if (block.type === 'tool_use') return at >= final && ran.has(String(block.id));
    return at >= final || !isThinking(block);
  });
  const last = kept.at(-1);
  return last === undefined || isThinking(last) || last.type === 'fallback' ? [...kept, { type: 'text', text: NOTHING_SAID }] : kept;
}

function messageOf(turn: Turn): Message {
  if (turn.role === 'user') return { role: 'user', content: partBlocks(turn.parts) };
  if (turn.role === 'tools') return { role: 'user', content: turn.answers.map(answerBlock) };
  return { role: 'assistant', content: echoOf(turn) };
}

/** The mark on the last block lets the next step read all of this one from the cache. */
function messagesOf(turns: readonly Turn[]): Message[] {
  const messages = turns.map(messageOf);
  const last = messages.at(-1);
  const block = last?.content.at(-1);
  if (last !== undefined && block !== undefined) last.content = [...last.content.slice(0, -1), { ...block, ...CACHED }];
  return messages;
}

const tokens = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

const countOf = (usage: JsonObject): Usage => ({
  input: tokens(usage.input_tokens),
  output: tokens(usage.output_tokens),
  cacheRead: tokens(usage.cache_read_input_tokens),
  cacheWrite: tokens(usage.cache_creation_input_tokens),
});

/** With a fallback, the totals only count the last model: each try is in `iterations`. */
function usageOf(usage: JsonObject): Usage {
  const tries = Array.isArray(usage.iterations) ? usage.iterations.filter(isObject) : [];
  return tries.length > 0 ? tries.map(countOf).reduce(addUsage, NO_USAGE) : countOf(usage);
}

/** One message of the service, put together from its events. */
class MessageReader {
  readonly blocks: Block[] = [];
  text = '';
  stopReason = '';
  ended = false;
  private usage: JsonObject = {};
  private readonly at = new Map<number, Block>();
  private readonly json = new Map<Block, string>();
  private readonly spoken = new Set<Block>();

  constructor(private readonly say: ((piece: string) => void) | undefined) {}

  read(event: ServiceEvent): void {
    if (!isObject(event)) return;
    const index = tokens(event.index);
    if (event.type === 'message_start' && isObject(event.message)) this.count(event.message.usage);
    else if (event.type === 'content_block_start' && isObject(event.content_block)) this.open(index, event.content_block);
    else if (event.type === 'content_block_delta' && isObject(event.delta)) this.grow(this.at.get(index), event.delta);
    else if (event.type === 'message_delta') {
      this.count(event.usage);
      if (isObject(event.delta) && typeof event.delta.stop_reason === 'string') this.stopReason = event.delta.stop_reason;
    } else if (event.type === 'message_stop') this.ended = true;
  }

  get used(): Usage {
    return usageOf(this.usage);
  }

  callOf(block: Block): ToolCall {
    const [id, name] = [String(block.id), String(block.name)];
    const text = this.json.get(block);
    return text === undefined ? { id, name, input: block.input ?? {} } : callOf(id, name, text);
  }

  /** The arguments come in pieces, and only make sense when all of them are here. */
  close(): void {
    for (const [block, text] of this.json) block.input = argumentsOf(text).input;
  }

  private count(usage: unknown): void {
    if (!isObject(usage)) return;
    for (const [name, value] of Object.entries(usage)) if (value !== null) this.usage[name] = value;
  }

  private open(index: number, start: Block): void {
    const block = { ...start };
    this.at.set(index, block);
    this.blocks.push(block);
    if (block.type === 'text' && typeof block.text === 'string') this.hear(block, block.text);
  }

  private grow(block: Block | undefined, delta: JsonObject): void {
    if (block === undefined) return;
    if (delta.type === 'text_delta' && typeof delta.text === 'string') {
      block.text = `${typeof block.text === 'string' ? block.text : ''}${delta.text}`;
      this.hear(block, delta.text);
    } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
      block.thinking = `${typeof block.thinking === 'string' ? block.thinking : ''}${delta.thinking}`;
    } else if (delta.type === 'signature_delta' && typeof delta.signature === 'string') {
      block.signature = delta.signature;
    } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
      this.json.set(block, (this.json.get(block) ?? '') + delta.partial_json);
    }
  }

  /** The texts of an answer are apart, but the one of a fallback goes on where the other was cut. */
  private hear(block: Block, piece: string): void {
    if (piece === '') return;
    const goesOn = this.spoken.has(block) || this.text === '' || this.blocks.at(-2)?.type === 'fallback';
    this.spoken.add(block);
    const said = goesOn ? piece : `\n\n${piece}`;
    this.text += said;
    this.say?.(said);
  }
}

const STOPS: Readonly<Record<string, ChatStop>> = {
  tool_use: 'tools',
  max_tokens: 'cut',
  model_context_window_exceeded: 'cut',
  schema_enforcement_failed: 'cut',
  pause_turn: 'cut',
  refusal: 'refused',
};

/** The most that a model writes, when it says that it is less than what was asked. */
function lowerLimit({ status, words }: RefusedRequest, asked: number): number | undefined {
  const most = status === 400 ? Number(/max_tokens\D{0,20}\d+ > (\d+)/.exec(words)?.[1]) : NaN;
  return most > 0 && most < asked ? most : undefined;
}

export function anthropicChat(cfg: ProviderConfig): Chat {
  let maxTokens = MAX_TOKENS;

  const send = async (request: ChatRequest, messages: readonly Message[], reader: MessageReader): Promise<void> => {
    if (!cfg.key) throw new AssistError(401, serverTexts().assist.noAnthropicKey);
    const fallback = FALLBACK_MODELS.has(cfg.model);
    const headers: Record<string, string> = {
      'x-api-key': cfg.key,
      'anthropic-version': VERSION,
      ...(cfg.browser ? { 'anthropic-dangerous-direct-browser-access': 'true' } : {}),
      ...(fallback ? { 'anthropic-beta': FALLBACK_BETA } : {}),
    };
    const tools = request.tools.map(({ name, description, schema }) => ({ name, description, input_schema: schema, eager_input_streaming: true }));
    const body = {
      model: cfg.model,
      max_tokens: maxTokens,
      stream: true,
      ...(tools.length > 0 ? { tools } : {}),
      system: [{ type: 'text', text: request.system, ...CACHED }],
      messages,
      ...(fallback ? { fallbacks: 'default' } : {}),
    };
    try {
      await askService({ fetch: cfg.fetch, url: ENDPOINT, headers, body, signal: request.signal }, (event) => {
        reader.read(event);
        return reader.ended;
      });
    } catch (err) {
      const lower = err instanceof RefusedRequest ? lowerLimit(err, maxTokens) : undefined;
      if (lower === undefined) throw err;
      maxTokens = lower;
      return send(request, messages, reader);
    }
    if (!reader.ended) throw endedEarly('Anthropic');
  };

  return async (request) => {
    const asked = messagesOf(request.turns);
    const blocks: Block[] = [];
    let text = '';
    let usage = NO_USAGE;
    for (let resumes = 0; ; resumes++) {
      const reader = new MessageReader(request.onText);
      await send(request, blocks.length === 0 ? asked : [...asked, { role: 'assistant', content: blocks }], reader);
      reader.close();
      blocks.push(...reader.blocks);
      text += reader.text;
      usage = addUsage(usage, reader.used);
      if (reader.stopReason === 'pause_turn' && resumes < MAX_RESUMES) continue;
      return replyOf(reader, blocks, text, usage, cfg.model);
    }
  };
}

function replyOf(reader: MessageReader, blocks: Block[], text: string, usage: Usage, model: string): ChatReply {
  const stop = STOPS[reader.stopReason] ?? 'end';
  // Only a turn that ends asking for its tools has them whole, and only those of the model that finished it.
  const calls =
    stop === 'tools'
      ? reader.blocks
          .slice(afterFallback(reader.blocks))
          .filter((block) => block.type === 'tool_use')
          .map((block) => reader.callOf(block))
      : [];
  const cost = costOf(model, usage);
  return {
    turn: { role: 'assistant', text, calls, raw: blocks },
    stop: stop === 'tools' && calls.length === 0 ? 'end' : stop,
    usage: cost === undefined ? usage : { ...usage, cost },
  };
}
