import type { FetchLike } from '../assist/providers.js';

/* Stand-ins for the services of the models: nothing here asks a real one. */

type Data = Record<string, unknown>;

export interface ServiceCall {
  url: string;
  headers: Record<string, string>;
  body: Data;
  signal: AbortSignal | null | undefined;
}

export type ServiceReply = Response | Error | (() => Response | Promise<Response>);

/** Answers each request with the next reply, and the last one again. One that breaks has to be a function: a copy loses what came before. */
export function modelService(...replies: ServiceReply[]): { fetch: FetchLike; calls: ServiceCall[] } {
  const calls: ServiceCall[] = [];
  const fetch: FetchLike = async (url, init) => {
    const reply = replies[Math.min(calls.length, replies.length - 1)];
    const body: Data = JSON.parse(String(init.body));
    calls.push({ url, headers: Object.fromEntries(new Headers(init.headers)), body, signal: init.signal });
    if (reply === undefined || reply instanceof Error) throw reply ?? new Error('no reply');
    return typeof reply === 'function' ? reply() : reply.clone();
  };
  return { fetch, calls };
}

export const bytesOf = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A body that comes in these pieces, one each time that it is read; `broken` cuts the connection after them. */
export function bodyOf(pieces: readonly Uint8Array[], broken?: Error): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream<Uint8Array>(
    {
      pull(control) {
        const piece = pieces[at++];
        if (piece !== undefined) control.enqueue(piece);
        else if (broken !== undefined) control.error(broken);
        else control.close();
      },
    },
    { highWaterMark: 0 },
  );
}

export const eventStream = (text: string, broken?: Error): Response => new Response(bodyOf([bytesOf(text)], broken), { headers: { 'content-type': 'text/event-stream' } });

export const refusal = (status: number, body: unknown, headers: Record<string, string> = {}): Response => new Response(JSON.stringify(body), { status, headers });

export const claudeEvents = (...events: Data[]): string => events.map((event) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`).join('');

const deltasOf = (block: Data): Data[] => {
  if (block.type === 'text') return [{ type: 'text_delta', text: block.text }];
  if (block.type === 'thinking') return [{ type: 'thinking_delta', thinking: block.thinking }, { type: 'signature_delta', signature: block.signature }];
  if (block.type !== 'tool_use') return [];
  const json = typeof block.input === 'string' ? block.input : JSON.stringify(block.input);
  return [json.slice(0, 3), json.slice(3)].map((partial_json) => ({ type: 'input_json_delta', partial_json }));
};

const startOf = (block: Data): Data => {
  if (block.type === 'text') return { ...block, text: '' };
  if (block.type === 'thinking') return { ...block, thinking: '', signature: '' };
  return block.type === 'tool_use' ? { ...block, input: {} } : block;
};

export const CLAUDE_USAGE = { input_tokens: 10, cache_read_input_tokens: 200, cache_creation_input_tokens: 30, output_tokens: 1 };

/** A whole answer of Claude; the input of a `tool_use` can be the text of a broken one. */
export function claudeText(content: readonly Data[], stop = 'end_turn', usage: Data = { output_tokens: 50 }): string {
  return claudeEvents(
    { type: 'message_start', message: { type: 'message', role: 'assistant', content: [], usage: CLAUDE_USAGE } },
    { type: 'ping' },
    ...content.flatMap((block, index) => [
      { type: 'content_block_start', index, content_block: startOf(block) },
      ...deltasOf(block).map((delta) => ({ type: 'content_block_delta', index, delta })),
      { type: 'content_block_stop', index },
    ]),
    { type: 'message_delta', delta: { stop_reason: stop }, usage },
    { type: 'message_stop' },
  );
}

export const claudeAnswer = (content: readonly Data[], stop?: string, usage?: Data): Response => eventStream(claudeText(content, stop, usage));
export const claudeSays = (text: string, stop?: string): Response => claudeAnswer([{ type: 'text', text }], stop);

/** The chunks of an OpenAI-compatible answer: one for each delta, the reason of the end, the usage and `[DONE]`. */
export function completionText(deltas: readonly Data[], finish = 'stop', usage?: Data): string {
  const chunks: Data[] = [
    ...deltas.map((delta) => ({ choices: [{ index: 0, delta, finish_reason: null }] })),
    { choices: [{ index: 0, delta: {}, finish_reason: finish }] },
    ...(usage === undefined ? [] : [{ choices: [], usage }]),
  ];
  return `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;
}

export const completion = (deltas: readonly Data[], finish?: string, usage?: Data): Response => eventStream(completionText(deltas, finish, usage));
export const completionSays = (content: string): Response => completion([{ role: 'assistant', content }]);
