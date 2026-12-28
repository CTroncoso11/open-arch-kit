import { guideText } from '../guide.js';
import type { AskDeps, AskEvent, AskInput } from '../assist/ask.js';
import type { AssistantTurn, Chat, ChatReply, ChatRequest, ChatStop, Part, ToolAnswer, Turn } from '../assist/chat.js';
import { guideBook } from '../assist/guide-book.js';
import { validateSource } from '../assist/validate.js';

/* A model that says what a test wrote for it, and a place to run where nothing is drawn. */

export const PNG: Part & { type: 'image' } = { type: 'image', media: 'image/png', data: 'AAAA' };

export const FLOW_OAK = 'flow right\na "A"\nb "B"\na -> b\n';

export const inputOf = (over: Partial<AskInput> = {}): AskInput => ({ file: 'flujo.oak', format: 'oak', text: FLOW_OAK, prompt: 'Cambia algo', images: [], selection: [], past: [], ...over });

export const depsOf = (chat: Chat, over: Partial<AskDeps> = {}): AskDeps => ({
  chat,
  guide: async () => guideBook('oak', guideText('dsl')),
  validate: validateSource,
  boxes: async () => ({ a: { x: 0, y: 0, w: 100, h: 40 }, b: { x: 200, y: 90, w: 100, h: 40 } }),
  icons: () => undefined,
  find: async (words) => `icon: ${words}`,
  author: { name: 'Asistente', agent: true },
  now: () => '2026-12-28T00:00:00.000Z',
  ...over,
});

let ids = 0;
interface Said {
  text?: string;
  calls?: { name: string; input?: unknown; broken?: string }[];
  stop?: ChatStop;
  output?: number;
}

export function reply({ text = '', calls = [], stop, output = 10 }: Said): ChatReply {
  const own = calls.map(({ name, input, broken }) => ({ id: `call-${++ids}`, name, input, ...(broken === undefined ? {} : { broken }) }));
  const turn: AssistantTurn = { role: 'assistant', text, calls: own, raw: { signed: `raw-${++ids}` } };
  return { turn, stop: stop ?? (own.length > 0 ? 'tools' : 'end'), usage: { input: 5, output, cacheRead: 0, cacheWrite: 0 } };
}

export const says = (text: string, over: Said = {}): ChatReply => reply({ text, ...over });
export const uses = (name: string, input: unknown = {}, over: Said = {}): ChatReply => reply({ calls: [{ name, input }], ...over });

type Line = ChatReply | Error | ((request: ChatRequest) => ChatReply | Promise<ChatReply>);

/** Plays the lines in order and keeps what it was asked; the last line is said again when there are no more. */
export function scripted(...lines: Line[]): { chat: Chat; asked: ChatRequest[] } {
  const asked: ChatRequest[] = [];
  const chat: Chat = async (request) => {
    asked.push(request);
    const line = lines[Math.min(asked.length, lines.length) - 1];
    if (line === undefined || line instanceof Error) throw line ?? new Error('no lines');
    const answer = typeof line === 'function' ? await line(request) : line;
    if (answer.turn.text) request.onText?.(answer.turn.text);
    return answer;
  };
  return { chat, asked };
}

const textOf = (parts: readonly Part[]): string => parts.map((part) => (part.type === 'text' ? part.text : '[image]')).join('\n');

export const turnText = (turn: Turn | undefined): string => {
  if (!turn) return '';
  return turn.role === 'assistant' ? turn.text : turn.role === 'user' ? textOf(turn.parts) : turn.answers.map(({ parts }) => textOf(parts)).join('\n');
};

/** What the last request of the model carried as its last turn. */
export const lastTurn = (request: ChatRequest | undefined): Turn | undefined => request?.turns.at(-1);

export function answersIn(request: ChatRequest | undefined): ToolAnswer[] {
  const turn = lastTurn(request);
  return turn?.role === 'tools' ? turn.answers : [];
}

export function listener(): { events: AskEvent[]; onEvent: (event: AskEvent) => void } {
  const events: AskEvent[] = [];
  return { events, onEvent: (event) => void events.push(event) };
}
