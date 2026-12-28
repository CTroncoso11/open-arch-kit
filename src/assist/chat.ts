/* What a conversation with a model is made of, the same for every service. */

export const IMAGE_MEDIA = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ImageMedia = (typeof IMAGE_MEDIA)[number];

export interface TextPart {
  type: 'text';
  text: string;
}

export interface ImagePart {
  type: 'image';
  media: ImageMedia;
  /** Base64, without the `data:` of a URL. */
  data: string;
}

export type Part = TextPart | ImagePart;

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
  /** The arguments as they came, when they are not JSON: the call does not run, and the model is told. */
  broken?: string;
}

export interface ToolAnswer {
  id: string;
  parts: Part[];
  isError?: true;
}

export interface UserTurn {
  role: 'user';
  parts: Part[];
}

export interface AssistantTurn {
  role: 'assistant';
  text: string;
  calls: ToolCall[];
  /** The message of the service as it came. It goes back unchanged: some services check their own reasoning in it. */
  raw?: unknown;
}

/** The answers to all the calls of the assistant turn before it, together. */
export interface ToolsTurn {
  role: 'tools';
  answers: ToolAnswer[];
}

export type Turn = UserTurn | AssistantTurn | ToolsTurn;

export interface Usage {
  /** Tokens read at full price. */
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Dollars, when the service says it. */
  cost?: number;
}

export const NO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export const addUsage = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  ...(a.cost === undefined && b.cost === undefined ? {} : { cost: (a.cost ?? 0) + (b.cost ?? 0) }),
});

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of an object. */
  schema: Record<string, unknown>;
}

/** `cut`: it reached the most that it can write in one answer. */
export type ChatStop = 'end' | 'tools' | 'cut' | 'refused';

export interface ChatReply {
  turn: AssistantTurn;
  stop: ChatStop;
  usage: Usage;
}

export interface ChatRequest {
  /** The same in every request of a language and a format, so the services keep it in their cache. */
  system: string;
  /** Grows between the requests of one conversation. Its old answers can become shorter, but never when a message has signed reasoning. */
  turns: readonly Turn[];
  tools: readonly ToolSpec[];
  /** Each new piece of the text of the answer. */
  onText?: (piece: string) => void;
  signal?: AbortSignal;
}

/**
 * Asks a model for its next turn. Fails with an `AssistError`: with `missing: 'tools'` or `'images'` when the model
 * takes no tools or no images, and with an `AbortError` when the caller gave up.
 */
export type Chat = (request: ChatRequest) => Promise<ChatReply>;
