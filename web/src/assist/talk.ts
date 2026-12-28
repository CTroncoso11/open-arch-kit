import { z } from 'zod';
import type { PastAsk } from '../../../src/assist/ask.ts';
import { isKept, readKept, writeKept } from './kept';

export const TALK_STORAGE = 'oak-assist-talk';
export const MAX_ASKS = 20;
export const MAX_DOCUMENTS = 30;
const MAX_LETTERS = 4000;
/** All the past that goes with a request: the rest of the room is for the diagram. */
export const PAST_LETTERS = 12_000;

/** What the person did with a change; `offered`: nothing yet. */
const OUTCOMES = ['applied', 'discarded', 'offered'] as const;
export type Outcome = (typeof OUTCOMES)[number];

const TalkedSchema = z.object({
  prompt: z.string(),
  summary: z.string(),
  /** Missing when it was only an answer. */
  outcome: z.enum(OUTCOMES).optional().catch(undefined),
});
/** A finished request, without its images and without the text of the file. */
export type Talked = z.infer<typeof TalkedSchema>;

/** A document: two folders of this computer can have a file with the same name. Without a folder it is one of a server. */
export interface Place {
  dir: string;
  file: string;
}
export const samePlace = (a: Place, b: Place): boolean => a.file === b.file && a.dir === b.dir;

const TalkSchema = z.object({ dir: z.string().default(''), file: z.string(), asks: z.array(z.unknown()) });
export interface Talk extends Place {
  /** The oldest first. */
  asks: Talked[];
}

const readable = <T>(schema: z.ZodType<T>, items: readonly unknown[]): T[] =>
  items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });

/** The conversations that were kept, the document of the last one at the end. */
export function readTalks(): Talk[] {
  const kept = readKept(TALK_STORAGE);
  if (!Array.isArray(kept)) return [];
  return readable(TalkSchema, kept).map(({ dir, file, asks }) => ({ dir, file, asks: readable(TalkedSchema, asks) }));
}

function writeTalks(talks: readonly Talk[], remember: boolean): void {
  const left = talks.slice(-MAX_DOCUMENTS);
  while (!writeKept(TALK_STORAGE, left.length > 0 ? left : undefined, remember) && left.length > 0) left.shift();
}

const cut = (text: string): string => (text.length > MAX_LETTERS ? `${text.slice(0, MAX_LETTERS)}…` : text);

/** Keeps the conversation about one document; without requests, forgets it. */
export function keepTalk({ dir, file }: Place, asks: readonly Talked[], remember: boolean): void {
  const others = readTalks().filter((talk) => !samePlace(talk, { dir, file }));
  const kept = asks.slice(-MAX_ASKS).map((ask) => ({ ...ask, prompt: cut(ask.prompt), summary: cut(ask.summary) }));
  writeTalks(kept.length > 0 ? [...others, { dir, file, asks: kept }] : others, remember);
}

/** Forgets the conversations that `isGone` names, where they are kept. */
export function forgetTalks(isGone: (talk: Place) => boolean): void {
  const talks = readTalks();
  const left = talks.filter((talk) => !isGone(talk));
  if (left.length < talks.length) writeTalks(left, isKept(TALK_STORAGE));
}

/** Takes the conversations to where they are kept from now on. */
export const moveTalks = (remember: boolean): void => writeTalks(readTalks(), remember);

const SAID: Record<Outcome, string> = {
  applied: '(The person applied this change.)',
  discarded: '(The person discarded this change: the diagram does not have it.)',
  offered: '(The person has not applied this change: the diagram does not have it.)',
};

/** What a model is told of the requests of before: the last ones that fit, the oldest first. */
export function pastOf(asks: readonly Talked[]): PastAsk[] {
  const past: PastAsk[] = [];
  let room = PAST_LETTERS;
  for (const { prompt, summary, outcome } of asks.slice(-MAX_ASKS).reverse()) {
    const one = { prompt: cut(prompt), answer: outcome ? `${cut(summary)}\n${SAID[outcome]}` : cut(summary) };
    room -= one.prompt.length + one.answer.length;
    if (room < 0) break;
    past.unshift(one);
  }
  return past;
}
