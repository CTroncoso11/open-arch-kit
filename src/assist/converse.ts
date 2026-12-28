import { serverTexts } from 'oak-format/engine/i18n/server.js';
import { formatOf } from 'oak-format/engine/model/look/definitions.js';
import { FORMAT_FOUR } from 'oak-format/engine/model/look/rules.js';
import type { Diagnostic } from 'oak-format/engine/source-map.js';
import { isPagesDoc } from '../model/index.js';
import type { AskDeps, AskEvent, AskInput, AssistResult } from './ask.js';
import { parseCommandsBlock } from './commands.js';
import { RefusedChange, WorkingCopy } from './copy.js';
import { resultOf } from './ending.js';
import { AssistError } from './errors.js';
import { guideFor, type GuideNeeds } from './guide-book.js';
import { conversions } from './kept-type.js';
import { openingTurns, typeChanged } from './loop-prompt.js';
import { commandsRepairMessage, parseReply, repairMessage, textSystem } from './prompt.js';
import { asksToConvert } from './request-words.js';
import { Talk, userTurn } from './talk.js';

/** Fixing one error can bring another, so one round is not enough; each round is a paid request, so they are few. */
export const MAX_REPAIRS = 3;

const UNDO_TYPE = 'start again from the file of the request';
const CONFIRM_TYPE = 'answer again with the same whole change and its line of summary, the type too.';
const COMMANDS_PATH = 'commands';
/** Why the commands were refused names internal things: that is for the model that repairs, and the person reads this. */
const notUnderstood = (): Diagnostic => ({ line: 1, col: 1, endCol: 1, message: serverTexts().assist.notUnderstood, path: COMMANDS_PATH });

const USES = {
  usesStyles: { keys: ['styles', 'colors', 'class', 'opacity', 'fill'], words: /\b(styles?|estilos?|colou?rs?|colore?s?|transparen\w*|opaci\w*|sombras?|shadows?|degradad\w*|gradients?)\b/i },
  usesMotion: { keys: ['animate', 'motions', 'packets', 'carry'], words: /\b(anim\w*|motion|movimiento\w*|mueve\w*|paquetes?|packets?|pasos?|steps?|reproduc\w*|play)\b/i },
  usesData: { keys: ['datasets', 'bodies', 'scenarios', 'traces', 'taps', 'endpoints', 'heat', 'meter'], words: /\b(datos|data|tabla\w*|table\w*|json|escenarios?|scenarios?|endpoints?|heat|calor|latenc\w*)\b/i },
} as const;
const FOUR_WORDS = /\b(plantillas?|templates?|constantes?|constants?|efectos?|effects?|transici\w*|transitions?|oakpack|repetid\w*|repeated)\b/i;

/** The chapters that a model without tools gets: of what the diagram has, and of what the request seems to ask for. */
export function needsOf(copy: WorkingCopy, prompt: string): GuideNeeds {
  const { data } = copy;
  const view = copy.view();
  const type = view && view.kind !== 'file' ? view.doc.type : undefined;
  const written = data ? JSON.stringify(data) : '';
  const uses = ({ keys, words }: (typeof USES)[keyof typeof USES]): boolean => words.test(prompt) || keys.some((key) => written.includes(`"${key}":`));
  return {
    ...(typeof type === 'string' ? { type } : {}),
    usesStyles: uses(USES.usesStyles),
    usesMotion: uses(USES.usesMotion),
    usesData: uses(USES.usesData),
    usesFour: FOUR_WORDS.test(prompt) || (data !== undefined && formatOf(data) >= FORMAT_FOUR),
    usesPages: isPagesDoc(data) || /\bp(á|a)ginas?\b|\bpages?\b/i.test(prompt),
  };
}

interface Answer {
  /** The new text, when it could be made. */
  copy?: WorkingCopy;
  errors: Diagnostic[];
  /** What to tell the model when something is wrong. */
  repair?: string;
}

/** Makes on a fresh copy what an answer says: each one tells the whole change again. Undefined when it has no change. */
async function made(reply: string, input: AskInput, deps: AskDeps): Promise<Answer | undefined> {
  const { source, commands } = parseReply(reply);
  if (source === undefined && commands === undefined) return undefined;
  const copy = new WorkingCopy(input, deps);
  try {
    if (source !== undefined) copy.replace(source);
    if (commands !== undefined) {
      const checked = parseCommandsBlock(commands);
      if ('problems' in checked) return { errors: [notUnderstood()], repair: commandsRepairMessage(checked.problems) };
      await copy.run(checked.calls);
    }
  } catch (err) {
    if (!(err instanceof RefusedChange)) throw err;
    return { errors: [notUnderstood()], repair: commandsRepairMessage([err.message]) };
  }
  if (!copy.changed) return undefined;
  const errors = await copy.problems();
  return { copy, errors, ...(errors.length > 0 ? { repair: repairMessage(errors, copy.text) } : {}) };
}

export interface ConverseOptions {
  onEvent: (event: AskEvent) => void;
  signal?: AbortSignal;
}

/**
 * The same request for a model without tools: it answers with the whole new file, or with commands that run on the copy.
 * A wrong answer goes back to it with its problems, up to `MAX_REPAIRS` times.
 */
export async function converse(input: AskInput, deps: AskDeps, { onEvent, signal }: ConverseOptions): Promise<AssistResult> {
  const start = new WorkingCopy(input, deps);
  const needs = needsOf(start, input.prompt);
  const talk = new Talk(deps.chat, textSystem(input.format, guideFor(await deps.guide(), needs), needs.type), openingTurns(input, start, { limit: Infinity }), {
    ...(signal ? { signal } : {}),
    onUsage: (usage) => onEvent({ type: 'usage', usage }),
  });
  let previous: string | undefined;
  /** The first summary tells the change; those of the repairs tend to tell the errors. */
  let told = '';
  let askedAboutType = asksToConvert(input.prompt);
  for (let round = 0; ; round++) {
    const { turn, stop } = await talk.next();
    if (stop === 'cut') throw new AssistError(502, serverTexts().assist.cut);
    const answer = await made(turn.text, input, deps);
    if (!answer) return resultOf(input, talk, { end: 'done', said: parseReply(turn.text).message || (stop === 'refused' ? serverTexts().assist.refused : '') });
    told ||= parseReply(turn.text).message;
    const isLast = round === MAX_REPAIRS || turn.text === previous;
    previous = turn.text;
    const converted = askedAboutType || isLast ? [] : conversions(start.data, answer.copy?.data);
    if (converted.length > 0) {
      askedAboutType = true;
      told = '';
      talk.add(userTurn([`${typeChanged(converted, UNDO_TYPE)} ${CONFIRM_TYPE}`, ...(answer.repair === undefined ? [] : [answer.repair])].join('\n\n')));
      continue;
    }
    if (answer.repair === undefined || isLast) return resultOf(input, talk, { end: 'done', said: told, text: answer.copy?.text ?? input.text, errors: answer.errors });
    talk.add(userTurn(answer.repair));
  }
}
