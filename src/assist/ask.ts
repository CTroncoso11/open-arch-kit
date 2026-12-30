import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { formatError } from 'oak-format/engine/names.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { Box, IconCatalog, JsonObject } from '../model/index.js';
import type { CommandAuthor } from '../commands/index.js';
import { assistAskTexts } from '../i18n/assist-ask.js';
import type { AssistantTurn, Chat, ChatStop, ImagePart, ToolAnswer, Usage } from './chat.js';
import { converse, MAX_REPAIRS } from './converse.js';
import { WorkingCopy } from './copy.js';
import { resultOf } from './ending.js';
import { AssistError } from './errors.js';
import type { GuideBook } from './guide-book.js';
import { conversions, type Conversion } from './kept-type.js';
import { ANSWER_CUT, CALL_CUT, CONFIRM_TYPE, FEW_STEPS_LEFT, loopSystem, openingTurns, stillWrong, typeChanged, UNDO_TYPE } from './loop-prompt.js';
import { asksToConvert, plainChapters } from './request-words.js';
import { Talk, untilAborted, userTurn } from './talk.js';
import { answerCall, toolSpecs, type Bench, type LastDrawing } from './tools.js';
import type { DocFormat } from '../sync/json-yjs.js';

/** How far a step of the assistant is. */
export type StepState = 'running' | 'done' | 'failed';

/** A request of before about the same diagram, and what came of it. */
export interface PastAsk {
  prompt: string;
  answer: string;
}

export interface AskInput {
  file: string;
  format: DocFormat;
  text: string;
  /** The page that the person has open. */
  page?: string;
  prompt: string;
  images: readonly ImagePart[];
  /** Refs of the chosen elements, as the commands take them (`api`, `web->api`). */
  selection: readonly string[];
  /** The oldest first. */
  past: readonly PastAsk[];
}

/** What the conversation needs from where it runs: a browser, or a test. */
export interface AskDeps {
  chat: Chat;
  guide: () => Promise<GuideBook>;
  /** All that is wrong in a text, with what puts it right; empty when it can be drawn whole. */
  validate: (text: string, format: DocFormat) => Promise<Problem[]>;
  /** Where the elements of a page are drawn, for the commands that need it. */
  boxes: (doc: JsonObject, page: string | undefined) => Promise<Record<string, Box>>;
  icons: () => IconCatalog | undefined;
  /** Icons, technologies and shapes that fit some words, as text. */
  find: (words: string) => Promise<string>;
  /** The drawing of a text as an image; missing where nothing can draw one. */
  look?: (text: string, page: string | undefined) => Promise<ImagePart>;
  author: CommandAuthor;
  now: () => string;
}

export type StepKind = 'read' | 'guide' | 'find' | 'change' | 'look' | 'text';

export type AskEvent =
  /** A new piece of what the model says. */
  | { type: 'said'; piece: string }
  /** What the model said until now was not its answer, but a note before a step. */
  | { type: 'unsaid' }
  | { type: 'step'; id: number; kind: StepKind; state: StepState; /** What it did, for a person. */ detail?: string }
  | { type: 'usage'; usage: Usage };

/** `stopped`: by the person. `failed`: the service stopped answering after some changes, and `summary` says why. `limit`: it used all the steps or tokens of one request. */
export type AskEnd = 'done' | 'stopped' | 'failed' | 'limit';

export interface AssistResult {
  /** The proposed new source; equals the input text when nothing changed. */
  text: string;
  /** What the model says of the change, or its answer to a question. */
  summary: string;
  changed: boolean;
  /** What is still wrong in `text`; it must not be applied then. */
  errors: Diagnostic[];
  end: AskEnd;
  usage: Usage;
}

export interface AskLimits {
  steps: number;
  /** Tokens that the model writes in one request of the person. */
  output: number;
}

const ASK_LIMITS: AskLimits = { steps: 30, output: 120_000 };

export interface AskOptions {
  onEvent?: (event: AskEvent) => void;
  signal?: AbortSignal;
  limits?: AskLimits;
}

/** A text that nothing could check is not one to apply. */
const unchecked = (err: unknown): Diagnostic[] => [{ line: 1, col: 1, endCol: 1, path: '', message: assistAskTexts().unchecked(formatError(err)) }];

/** One request of the person, from its first message to what the model leaves. */
class Asking {
  private readonly copy: WorkingCopy;
  private steps = 0;
  /** What the model says and nobody took back yet. */
  private saying = '';
  /** The first summary tells the change; those of the repairs tend to tell the errors. */
  private told = '';
  /** The chapters that the request brings with it. */
  private given: readonly string[] = [];
  private readonly drawn: LastDrawing = {};
  private askedAboutType = false;

  constructor(
    private readonly input: AskInput,
    private readonly deps: AskDeps,
    private readonly onEvent: (event: AskEvent) => void,
    private readonly signal: AbortSignal | undefined,
    private readonly limits: AskLimits,
  ) {
    this.copy = new WorkingCopy(input, deps);
  }

  async run(): Promise<AssistResult> {
    const { input, deps, onEvent, signal, copy } = this;
    const book = await deps.guide();
    this.given = plainChapters(book, input.prompt, input.text.trim() === '');
    const talk = new Talk(deps.chat, loopSystem(book), openingTurns(input, copy, { chapters: { book, ids: this.given } }), { ...(signal ? { signal } : {}), onUsage: (usage) => onEvent({ type: 'usage', usage }) });
    try {
      return await this.loop(talk, book);
    } catch (err) {
      if (signal?.aborted) return this.leave(talk, 'stopped');
      if (!copy.changed) {
        if (err instanceof AssistError && err.missing === 'tools') return this.inText(talk);
        throw err;
      }
      return this.leave(talk, 'failed', formatError(err));
    }
  }

  private async loop(talk: Talk, book: GuideBook): Promise<AssistResult> {
    const { copy, limits } = this;
    let repaired: string | undefined;
    let repairs = 0;
    for (let turns = 1; turns <= limits.steps && talk.usage.output < limits.output; turns++) {
      const { turn, stop } = await talk.next(() => toolSpecs(this.canLook(talk)), (piece) => this.say(piece));
      if (turn.calls.length > 0) {
        this.unsay(turn);
        const answers = await this.answers(turn, stop, this.bench(talk, book));
        if (turns === limits.steps - 1) answers.at(-1)?.parts.push({ type: 'text', text: FEW_STEPS_LEFT });
        talk.add({ role: 'tools', answers });
        continue;
      }
      if (stop === 'cut') {
        this.unsay(turn);
        talk.add(userTurn(ANSWER_CUT));
        continue;
      }
      if (this.told === '' || !copy.changed) this.told = turn.text.trim() || (stop === 'refused' ? serverTexts().assist.refused : '');
      const problems = copy.changed ? await this.stoppable(() => copy.problems()) : [];
      const isRepairable = problems.length > 0 && repairs < MAX_REPAIRS && copy.text !== repaired;
      const converted = this.unaskedConversions();
      if (stop === 'refused' || (!isRepairable && converted.length === 0)) return this.leave(talk, 'done');
      this.unsay(turn);
      const wrong: string[] = [];
      if (converted.length > 0) {
        this.askedAboutType = true;
        // What it said tells the conversion, and it can go back on it.
        this.told = '';
        wrong.push(`${typeChanged(converted, UNDO_TYPE)} ${CONFIRM_TYPE}`);
      }
      if (isRepairable) {
        repairs++;
        repaired = copy.text;
        wrong.push(stillWrong(problems, copy.text));
      }
      talk.add(userTurn(wrong.join('\n\n')));
    }
    return this.leave(talk, 'limit');
  }

  /** Another type that the person did not ask for in plain words. The model hears it once: then it is what it means. */
  private unaskedConversions(): Conversion[] {
    const { copy, input } = this;
    return this.askedAboutType || !copy.changed || asksToConvert(input.prompt) ? [] : conversions(copy.given, copy.data);
  }

  private canLook(talk: Talk): boolean {
    return this.deps.look !== undefined && talk.seesImages;
  }

  private bench(talk: Talk, book: GuideBook): Bench {
    const { copy, deps, input, given, drawn } = this;
    return { copy, book, given, drawn, format: input.format, find: deps.find, ...(input.page === undefined ? {} : { page: input.page }), ...(deps.look && this.canLook(talk) ? { look: deps.look } : {}) };
  }

  /** All the calls of a turn, one after the other: each one can need what the one before did. */
  private async answers({ calls }: AssistantTurn, stop: ChatStop, bench: Bench): Promise<ToolAnswer[]> {
    const answers: ToolAnswer[] = [];
    for (const call of calls) {
      if (stop === 'cut' && call === calls.at(-1)) {
        answers.push({ id: call.id, parts: [{ type: 'text', text: CALL_CUT }], isError: true });
        break;
      }
      this.signal?.throwIfAborted();
      const id = ++this.steps;
      answers.push(await this.stoppable(() => answerCall(call, bench, (step) => this.onEvent({ type: 'step', id, ...step }))));
    }
    return answers;
  }

  private stoppable<T>(work: () => Promise<T>): Promise<T> {
    return untilAborted(work, this.signal);
  }

  private say(piece: string): void {
    this.saying += piece;
    this.onEvent({ type: 'said', piece });
  }

  private unsay({ text }: AssistantTurn): void {
    if (this.saying !== '' || text !== '') this.onEvent({ type: 'unsaid' });
    this.saying = '';
  }

  /** Gives what is done, whole or not: the person decides with what is still wrong in it. */
  private async leave(talk: Talk, end: AskEnd, said = this.told || this.saying): Promise<AssistResult> {
    const { text, changed } = this.copy;
    if (!changed) return resultOf(this.input, talk, { end, said });
    return resultOf(this.input, talk, { end, said, text, errors: await this.copy.problems(text).catch(unchecked) });
  }

  private async inText(talk: Talk): Promise<AssistResult> {
    const { input, deps, signal } = this;
    const onEvent = (event: AskEvent): void => {
      if (event.type === 'usage') talk.usage = event.usage;
      this.onEvent(event);
    };
    const step = { type: 'step', id: ++this.steps, kind: 'text' } as const;
    onEvent({ ...step, state: 'running' });
    try {
      const result = await converse(input, deps, { onEvent, ...(signal ? { signal } : {}) });
      onEvent({ ...step, state: 'done' });
      return result;
    } catch (err) {
      onEvent({ ...step, state: 'failed' });
      if (signal?.aborted) return this.leave(talk, 'stopped');
      throw err;
    }
  }
}

/**
 * Works on a copy of the diagram until the request is done, and gives the copy back; it never writes the document.
 * When the person stops it, or it reaches a limit, it gives what is done so far.
 */
export function ask(input: AskInput, deps: AskDeps, { onEvent = () => {}, signal, limits = ASK_LIMITS }: AskOptions = {}): Promise<AssistResult> {
  return new Asking(input, deps, onEvent, signal, limits).run();
}
