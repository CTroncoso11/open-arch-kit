import { promised, trying } from '../effects.js';
import { NO_USAGE, addUsage, type Chat, type ChatReply, type Part, type ToolSpec, type Turn, type Usage } from './chat.js';
import { AssistError } from './errors.js';
import { shortened } from './shorten.js';

/** What a person cancelled fails at once, whatever is still running behind. */
export const untilAborted = <T>(work: () => Promise<T>, signal: AbortSignal | undefined): Promise<T> => promised(trying(work), signal);

const NOT_SEEN = '(There was an image here. You cannot see images: say so when it matters for the request, and do not guess what it shows.)';

const withoutImages = (parts: readonly Part[]): Part[] => parts.map((part) => (part.type === 'image' ? { type: 'text', text: NOT_SEEN } : part));

function turnWithoutImages(turn: Turn): Turn {
  switch (turn.role) {
    case 'user':
      return { ...turn, parts: withoutImages(turn.parts) };
    case 'tools':
      return { ...turn, answers: turn.answers.map((answer) => ({ ...answer, parts: withoutImages(answer.parts) })) };
    case 'assistant':
      return turn;
  }
}

export const userTurn = (text: string): Turn => ({ role: 'user', parts: [{ type: 'text', text }] });

export interface TalkOptions {
  signal?: AbortSignal;
  onUsage?: (usage: Usage) => void;
}

/** One conversation with a model: its turns grow, a long one loses its old answers where the service lets it, and what it costs adds up. */
export class Talk {
  usage: Usage = NO_USAGE;
  /** False once the service said that its model takes no images. */
  seesImages = true;
  private turns: readonly Turn[];

  constructor(
    private readonly chat: Chat,
    private readonly system: string,
    turns: readonly Turn[],
    private readonly options: TalkOptions = {},
  ) {
    this.turns = [...turns];
  }

  add(turn: Turn): void {
    this.turns = [...this.turns, turn];
  }

  /** The next turn of the model, which stays in the conversation. A model without images goes on without them. */
  async next(tools: () => readonly ToolSpec[] = () => [], onText?: (piece: string) => void): Promise<ChatReply> {
    const { signal, onUsage } = this.options;
    this.turns = shortened(this.turns);
    let reply: ChatReply;
    try {
      reply = await untilAborted(() => this.chat({ system: this.system, turns: [...this.turns], tools: tools(), ...(onText ? { onText } : {}), ...(signal ? { signal } : {}) }), signal);
    } catch (err) {
      if (!(err instanceof AssistError) || err.missing !== 'images' || !this.seesImages) throw err;
      this.seesImages = false;
      this.turns = this.turns.map(turnWithoutImages);
      return this.next(tools, onText);
    }
    this.add(reply.turn);
    this.usage = addUsage(this.usage, reply.usage);
    onUsage?.(this.usage);
    return reply;
  }
}
