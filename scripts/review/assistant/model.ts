import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { closeServer } from '../../browser-lab.js';

/* A service that speaks like the ones of the models, with no model behind: each case says what it answers. */

interface WirePart {
  type: string;
  text?: string;
  image_url?: { url: string };
}

interface WireCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface WireMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | WirePart[] | null;
  tool_calls?: WireCall[];
  tool_call_id?: string;
}

interface WireBody {
  model: string;
  messages: WireMessage[];
  tools?: { function: { name: string } }[];
  stream?: boolean;
}

/** What the person writes as the key; it goes in the headers and nowhere else. */
export const KEY = 'sk-review-0123456789';

/** One request that the editor made. */
export interface Heard {
  messages: WireMessage[];
  /** Names of the tools that it offers. */
  tools: string[];
  key: string | undefined;
  /** The editor hung up before the end of the answer. */
  hungUp: boolean;
}

export interface Answer {
  text?: string;
  calls?: { name: string; input: object }[];
  /** `length`: it says that it reached its most. `line`: the line goes dead in the middle. */
  cut?: 'length' | 'line';
  /** Never ends: the person has to stop it. */
  hangs?: boolean;
  /** Fails with this instead. */
  refuses?: { status: number; message: string };
}

/** What it answers to each request, in order; one more request than answers is a fault of the case. */
export type Script = readonly (Answer | ((heard: Heard) => Answer))[];

export const textOf = ({ content }: WireMessage): string => (typeof content === 'string' ? content : (content ?? []).map((part) => part.text ?? '').join('\n'));
export const imagesOf = ({ content }: WireMessage): string[] => (Array.isArray(content) ? content.flatMap((part) => (part.image_url ? [part.image_url.url] : [])) : []);
export const lastOf = ({ messages }: Heard): WireMessage => messages[messages.length - 1] ?? { role: 'user' };

const PIECE = 12;
const pieces = (text: string): string[] => Array.from({ length: Math.ceil(text.length / PIECE) }, (_, i) => text.slice(i * PIECE, (i + 1) * PIECE));

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

async function bodyOf(req: IncomingMessage): Promise<WireBody> {
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as WireBody;
}

export class FakeModel {
  readonly heard: Heard[] = [];
  readonly problems: string[] = [];
  url = '';

  private constructor(
    private readonly script: Script,
    readonly close: () => Promise<void>,
  ) {}

  static async open(script: Script): Promise<FakeModel> {
    const server = createServer((req, res) => {
      model.answer(req, res).catch((error: unknown) => {
        model.problems.push(String(error));
        res.destroy();
      });
    });
    const model = new FakeModel(script, () => closeServer(server));
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    model.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
    return model;
  }

  private async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'OPTIONS') return void res.writeHead(204, CORS).end();
    if (req.method !== 'POST') return void res.writeHead(200, { ...CORS, 'content-type': 'application/json' }).end('{"data":[]}');
    const body = await bodyOf(req);
    const heard: Heard = { messages: body.messages, tools: (body.tools ?? []).map((tool) => tool.function.name), key: req.headers.authorization?.replace(/^Bearer /, ''), hungUp: false };
    this.follows(heard);
    if (JSON.stringify(body.messages).includes(KEY)) this.problems.push(`the key is in the messages of request ${this.heard.length + 1}`);
    if (heard.key !== KEY) this.problems.push(`request ${this.heard.length + 1} does not bring the key`);
    this.heard.push(heard);
    res.once('close', () => (heard.hungUp = !res.writableFinished));
    const step = this.script[this.heard.length - 1];
    if (step === undefined) {
      this.problems.push(`request ${this.heard.length} was not expected: ${textOf(lastOf(heard)).slice(0, 300)}`);
      return void res.writeHead(500, CORS).end('{}');
    }
    const answer = typeof step === 'function' ? step(heard) : step;
    if (answer.refuses) return void res.writeHead(answer.refuses.status, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify({ error: { message: answer.refuses.message } }));
    if (body.stream) await this.stream(res, answer);
    else res.writeHead(200, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify(this.whole(answer)));
  }

  /** Inside a request of the person the conversation only grows: a service that keeps its reasoning refuses anything else. */
  private follows({ messages }: Heard): void {
    const before = this.heard[this.heard.length - 1]?.messages;
    if (!before || lastOf({ messages } as Heard).role === 'user') return;
    if (before.some((message, i) => JSON.stringify(message) !== JSON.stringify(messages[i]))) this.problems.push(`request ${this.heard.length + 1} changes what was said before`);
  }

  private callsOf(answer: Answer): WireCall[] {
    return (answer.calls ?? []).map(({ name, input }, i) => ({ id: `call-${this.heard.length}-${i}`, type: 'function', function: { name, arguments: JSON.stringify(input) } }));
  }

  private readonly usage = { prompt_tokens: 1000, completion_tokens: 100, total_tokens: 1100 };
  private readonly endOf = (answer: Answer): string => (answer.cut === 'length' ? 'length' : answer.calls ? 'tool_calls' : 'stop');

  private whole(answer: Answer): object {
    const calls = this.callsOf(answer);
    return { choices: [{ index: 0, message: { role: 'assistant', content: answer.text ?? null, ...(calls.length > 0 ? { tool_calls: calls } : {}) }, finish_reason: this.endOf(answer) }], usage: this.usage };
  }

  private async stream(res: ServerResponse, answer: Answer): Promise<void> {
    res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream' });
    const say = (delta: object, finish: string | null = null): void => void res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    say({ role: 'assistant', content: '' });
    for (const piece of pieces(answer.text ?? '')) {
      say({ content: piece });
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (answer.hangs) return;
    for (const [index, { id, type, function: { name, arguments: input } }] of this.callsOf(answer).entries()) {
      say({ tool_calls: [{ index, id, type, function: { name, arguments: '' } }] });
      for (const piece of pieces(input)) say({ tool_calls: [{ index, function: { arguments: piece } }] });
    }
    if (answer.cut === 'line') return void setTimeout(() => res.destroy(), 50);
    say({}, this.endOf(answer));
    res.write(`data: ${JSON.stringify({ choices: [], usage: this.usage })}\n\n`);
    res.end('data: [DONE]\n\n');
  }
}
