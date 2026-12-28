import type { AssistantTurn, Part, ToolAnswer, Turn } from './chat.js';

/** Letters of a conversation, about 17,000 tokens, above which its old answers go. */
export const LONG_TALK_LETTERS = 60_000;
/** A change in an old turn makes the service read at full price all that follows, so it must take away much, and be seldom. */
const WORTH_LETTERS = 20_000;
/** What an image weighs, more or less: its tokens, and not its bytes. */
const IMAGE_LETTERS = 5_000;
const RECENT_TURNS = 2;
const START_KEPT = 160;
const SHORT = START_KEPT * 2;

const SIGNED_KEYS = /signature|encrypted|^reasoning_details$/i;

/** Whether a message has reasoning that its service checks against the conversation that produced it. */
function isSigned(raw: unknown): boolean {
  if (Array.isArray(raw)) return raw.some(isSigned);
  if (typeof raw !== 'object' || raw === null) return false;
  return Object.entries(raw).some(([key, value]) => SIGNED_KEYS.test(key) || (key === 'type' && (value === 'thinking' || value === 'redacted_thinking')) || isSigned(value));
}

const isAssistant = (turn: Turn): turn is AssistantTurn => turn.role === 'assistant';
const partLetters = (part: Part): number => (part.type === 'image' ? IMAGE_LETTERS : part.text.length);
const sum = (numbers: readonly number[]): number => numbers.reduce((total, one) => total + one, 0);

function lettersOf(turn: Turn): number {
  if (turn.role === 'user') return sum(turn.parts.map(partLetters));
  if (turn.role === 'tools') return sum(turn.answers.flatMap(({ parts }) => parts.map(partLetters)));
  return turn.text.length + sum(turn.calls.map(({ input }) => JSON.stringify(input ?? null).length));
}

const talkLetters = (turns: readonly Turn[]): number => sum(turns.map(lettersOf));

function shortPart(part: Part): Part {
  if (part.type === 'image') return { type: 'text', text: '(An older image of the drawing was here.)' };
  if (part.text.length <= SHORT) return part;
  return { type: 'text', text: `${part.text.slice(0, START_KEPT)}…\n(This old answer was shortened. Ask again for what you still need of it.)` };
}

const shortAnswer = (answer: ToolAnswer): ToolAnswer => ({ ...answer, parts: answer.parts.map(shortPart) });

/**
 * A long conversation with its old answers of tools cut to their first words, all in one go; the same one when it is
 * short, when little would go, or when a message has signed reasoning: its service refuses a history that changed.
 */
export function shortened(turns: readonly Turn[]): readonly Turn[] {
  const before = talkLetters(turns);
  if (before <= LONG_TALK_LETTERS || turns.some((turn) => isAssistant(turn) && isSigned(turn.raw))) return turns;
  const recent = new Set(turns.filter(({ role }) => role === 'tools').slice(-RECENT_TURNS));
  const lastImage = turns.filter((turn) => turn.role === 'tools' && turn.answers.some(({ parts }) => parts.some(({ type }) => type === 'image'))).at(-1);
  const short = turns.map((turn): Turn => {
    if (turn.role !== 'tools' || recent.has(turn)) return turn;
    if (turn !== lastImage) return { ...turn, answers: turn.answers.map(shortAnswer) };
    return { ...turn, answers: turn.answers.map((answer) => ({ ...answer, parts: answer.parts.map((part) => (part.type === 'image' ? part : shortPart(part))) })) };
  });
  return before - talkLetters(short) >= WORTH_LETTERS ? short : turns;
}
