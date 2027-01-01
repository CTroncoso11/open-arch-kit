import { z } from 'zod';
import { formatError } from 'oak-format/engine/names.js';
import { commandByName, issuesText } from '../commands/index.js';
import type { AskDeps, StepKind, StepState } from './ask.js';
import type { Part, ToolAnswer, ToolCall, ToolSpec } from './chat.js';
import { chapterTitle } from '../i18n/guide-chapters.js';
import { commandHelpWithin } from './command-help.js';
import { AssistCommandsSchema, checkCommands } from './commands.js';
import { RefusedChange, type WorkingCopy } from './copy.js';
import { chapterOf, chapterParts, type GuideBook } from './guide-book.js';
import { elementLines, lineCount, linesWith, numbered, outlineOf } from './outline.js';
import { problemReport } from './problem-text.js';
import type { DocFormat } from '../sync/json-yjs.js';

/** Letters of one answer, about 2,300 tokens: it stays in the conversation until the end, and each turn reads it again. */
export const ANSWER_LETTERS = 8_000;
/** What cannot be cut without another turn for the rest: a chapter of the guide, or the arguments of the biggest command. */
const WHOLE_LETTERS = 14_000;
const HELP_LETTERS = 14_000;
/** Leaves room for the note that says how to go on. */
const READ_LETTERS = ANSWER_LETTERS - 300;
/** The lines that a command wrote are only to go on from them. */
const TOUCHED_LETTERS = 4_000;
const TOUCHED_MAX = 20;
const BROKEN_SHOWN = 200;
const DETAIL_MAX = 160;

export interface Bench {
  copy: WorkingCopy;
  format: DocFormat;
  page?: string;
  book: GuideBook;
  find: AskDeps['find'];
  look?: NonNullable<AskDeps['look']>;
  /** The chapters that went with the request, without their rest. */
  given?: readonly string[];
  /** Lives as long as the conversation. */
  drawn?: LastDrawing;
}

/** The drawing that the model saw last. The same one again only costs. */
export interface LastDrawing {
  text?: string;
  page?: string | undefined;
}

interface Done {
  parts: Part[];
  /** What it did, for a person. */
  detail?: string;
}

interface Tool {
  kind: StepKind;
  spec: ToolSpec;
  /** The most letters of an answer. */
  room: number;
  run: (input: unknown, bench: Bench) => Promise<Done>;
}

const said = (text: string, detail?: string): Done => ({ parts: [{ type: 'text', text }], ...(detail ? { detail } : {}) });

function defineTool<T extends z.ZodObject>(name: string, kind: StepKind, description: string, args: T, run: (args: z.infer<T>, bench: Bench) => Promise<Done> | Done, room = ANSWER_LETTERS): Tool {
  const { $schema: _, ...schema } = z.toJSONSchema(args, { io: 'input' });
  return {
    kind,
    spec: { name, description, schema },
    room,
    async run(input, bench) {
      const parsed = args.safeParse(input ?? {});
      if (!parsed.success) throw new RefusedChange(`The arguments are wrong: ${issuesText(parsed.error)}. They go by this schema: ${JSON.stringify(schema)}`);
      return run(parsed.data, bench);
    },
  };
}

/** What a change answers: what it did, and all that is wrong in the text that it left. */
async function changeAnswer(what: string, { copy }: Bench): Promise<string> {
  try {
    return `${what}\n${problemReport(await copy.problems(), copy.text)}`;
  } catch (err) {
    return `${what}\nThe change is made: do not send it again. But the text could not be checked: ${formatError(err)}`;
  }
}

const PageArg = z.string().min(1).optional().describe('Id of a page of a pages document. Default: the page that the person has open.');

const readTool = defineTool(
  'read',
  'read',
  'Reads the copy as it is now. "outline": type, pages, ids with their labels, definitions and number of lines. "lines": the text with its line numbers, whole, from..to, or only the lines that have some words. "elements": the lines of the ids that you give, with their connections.',
  z.object({
    what: z.enum(['outline', 'lines', 'elements']),
    ids: z.array(z.string().min(1)).max(60).optional().describe('For "elements": ids, connections ("web->api") or names of styles, motions, packets, datasets and bodies.'),
    from: z.int().min(1).optional().describe('For "lines": the first line.'),
    to: z.int().min(1).optional().describe('For "lines": the last line.'),
    having: z.string().min(1).optional().describe('For "lines": only the lines with this text.'),
    page: PageArg,
  }),
  ({ what, ids = [], from = 1, to, having, page }, { copy, format }) => {
    if (what === 'outline') return said(outlineOf(copy, page));
    if (what === 'elements') {
      if (ids.length === 0) throw new RefusedChange('Give ids with the elements to read, or use what: "outline" to see which ones there are.');
      return said(elementLines(copy, format, { refs: ids, room: READ_LETTERS, ...(page === undefined ? {} : { page }) }), ids.join(', '));
    }
    const count = lineCount(copy.text);
    if (copy.text.trim() === '') return said('The file is empty.');
    if (from > count) throw new RefusedChange(`The text has ${count} lines.`);
    const range = { from, to: Math.min(to ?? count, count) };
    const { text, next } = having === undefined ? numbered(copy.text, range, READ_LETTERS) : linesWith(copy.text, range, having, READ_LETTERS);
    if (text === '') return said(`No line has "${having ?? ''}".`);
    return said(next === undefined ? text : `${text}(Cut here: the text has ${count} lines. Go on with from: ${next}, or read only the elements that you need.)`);
  },
);

const guideTool = defineTool(
  'guide',
  'guide',
  'A chapter of the reference of the format, by its id in the index.',
  z.object({ chapter: z.string().min(1) }),
  ({ chapter: id }, { book, given = [] }) => {
    const chapter = chapterOf(book, id);
    if (!chapter) throw new RefusedChange(`There is no chapter "${id}". These are the chapters:\n${book.index}`);
    if (!given.includes(id)) return said(chapter.text, chapterTitle(chapter.id));
    return said(`You have this chapter already, in the message of the request. This is all that was left out of it:\n${chapterParts(chapter).rest || 'nothing.'}`, chapterTitle(chapter.id));
  },
  WHOLE_LETTERS,
);

const commandHelpTool = defineTool(
  'command_help',
  'guide',
  'What some commands do and their arguments. Name all that you will use in one call.',
  z.object({ names: z.array(z.string().min(1)).min(1).max(12) }),
  ({ names }) => said(commandHelpWithin(names, HELP_LETTERS)),
  WHOLE_LETTERS,
);

const runCommandsTool = defineTool(
  'run_commands',
  'change',
  'Runs editor commands on the copy, in order and all or nothing: when one is refused, none is applied. The text is written again in its canonical form, so read the lines again before an edit_text.',
  z.object({ calls: AssistCommandsSchema.describe('Example: [{"name": "align", "args": {"ids": ["a", "b"], "mode": "left"}}]. "page" chooses a page of a pages document.') }),
  async ({ calls }, bench) => {
    const checked = checkCommands(calls);
    if ('problems' in checked) throw new RefusedChange(`No command was run:\n- ${checked.problems.join('\n- ')}\nUse command_help to see the arguments.`);
    const { copy, format, page } = bench;
    const { summary, detail, touched, changed } = await copy.run(checked.calls);
    const told = [summary, ...(detail === undefined ? [] : [detail])].join('\n');
    if (!changed) return said(`The text is the same as before. ${told}`, summary);
    const refs = touched.slice(0, TOUCHED_MAX);
    const last = checked.calls.at(-1)?.page ?? page;
    const written = elementLines(copy, format, { refs, room: TOUCHED_LETTERS, isBrief: true, ...(last === undefined ? {} : { page: last }) });
    const lines = written === '' ? '' : `\nHow it is written now:\n${written.trimEnd()}`;
    return said(await changeAnswer(`${told}${lines}`, bench), summary);
  },
);

const editTextTool = defineTool(
  'edit_text',
  'change',
  'Replaces pieces of the text, all or nothing. Each old_text is exactly as in the file, without line numbers, and is there only once: give enough lines around it.',
  z.object({ edits: z.array(z.object({ old_text: z.string().min(1), new_text: z.string() })).min(1) }),
  async ({ edits }, bench) => {
    bench.copy.edit(edits);
    return said(await changeAnswer(`${edits.length === 1 ? '1 piece' : `${edits.length} pieces`} replaced.`, bench));
  },
);

const writeFileTool = defineTool(
  'write_file',
  'change',
  'Writes the whole file. Only for a new diagram, or when nearly all of it changes: what you do not write is lost.',
  z.object({ text: z.string().min(1).describe('The complete text, in the format of the file, without a code fence.') }),
  async ({ text }, bench) => {
    bench.copy.replace(text);
    return said(await changeAnswer(`The file was written: ${lineCount(text)} lines.`, bench));
  },
);

const restoreTool = defineTool('restore', 'change', 'Puts the copy back as the person gave it. All your changes are lost.', z.object({}), (_args, { copy }) => {
  copy.restore();
  return said('The copy is as the person gave it.');
});

const findTool = defineTool(
  'find',
  'find',
  'Finds icons ("icon"), technologies ("tech") and shapes by some words. Never guess those names.',
  z.object({ words: z.string().min(1).describe('For example "message queue", "postgres" or "cloud storage".') }),
  async ({ words }, { find }) => said(await find(words), words),
);

const lookTool = defineTool('look', 'look', 'An image of the copy as it is drawn. For the end, when all the changes are made and the text has no problems.', z.object({ page: PageArg }), async ({ page: asked }, { copy, look, page: open, drawn = {} }) => {
  if (!look) throw new RefusedChange('Nothing can draw the copy here.');
  const problems = await copy.problems();
  if (problems.length > 0) throw new RefusedChange(`It cannot be drawn whole yet. ${problemReport(problems, copy.text)}`);
  const page = asked ?? open;
  if (drawn.text === copy.text && drawn.page === page) return said('Nothing changed since the last image: the drawing is the same.');
  const image = await look(copy.text, page);
  Object.assign(drawn, { text: copy.text, page });
  return { parts: [{ type: 'text', text: 'The drawing now:' }, image] };
});

const TOOLS: readonly Tool[] = [readTool, guideTool, commandHelpTool, runCommandsTool, editTextTool, writeFileTool, restoreTool, findTool, lookTool];

const offered = (canLook: boolean): readonly Tool[] => TOOLS.filter((tool) => canLook || tool !== lookTool);

export const toolSpecs = (canLook: boolean): ToolSpec[] => offered(canLook).map(({ spec }) => spec);

const capped = (text: string, room = ANSWER_LETTERS): string => (text.length > room ? `${text.slice(0, room)}\n(Cut: ${text.length - room} letters more. Ask for less in one call.)` : text);

const cappedPart = (part: Part, room: number): Part => (part.type === 'text' ? { ...part, text: capped(part.text, room) } : part);

const shortDetail = (detail: string): string => (detail.length > DETAIL_MAX ? `${detail.slice(0, DETAIL_MAX)}…` : detail);

const refusal = (id: string, text: string): ToolAnswer => ({ id, parts: [{ type: 'text', text: capped(text) }], isError: true });

function unknownTool(name: string, canLook: boolean): string {
  const names = offered(canLook).map(({ spec }) => spec.name).join(', ');
  return commandByName(name) ? `"${name}" is a command and not a tool: put it in the calls of run_commands.` : `There is no tool "${name}". The tools are: ${names}.`;
}

export interface StepSaid {
  kind: StepKind;
  state: StepState;
  detail?: string;
}

/** Runs one call of the model. What goes wrong is its answer, with how to put it right: it never throws. */
export async function answerCall(call: ToolCall, bench: Bench, onStep: (step: StepSaid) => void): Promise<ToolAnswer> {
  const { id, name, input, broken } = call;
  const tool = offered(bench.look !== undefined).find(({ spec }) => spec.name === name);
  if (!tool) return refusal(id, unknownTool(name, bench.look !== undefined));
  const { kind } = tool;
  onStep({ kind, state: 'running' });
  if (broken !== undefined) {
    onStep({ kind, state: 'failed' });
    return refusal(id, `The arguments are not JSON, so the call did not run. They began with: ${broken.slice(0, BROKEN_SHOWN)}\nSend it again as valid JSON, in smaller steps when it is long.`);
  }
  try {
    const { parts, detail } = await tool.run(input, bench);
    onStep({ kind, state: 'done', ...(detail ? { detail: shortDetail(detail) } : {}) });
    return { id, parts: parts.map((part) => cappedPart(part, tool.room)) };
  } catch (err) {
    const forPerson = err instanceof RefusedChange ? err.forPerson : undefined;
    onStep({ kind, state: 'failed', ...(forPerson ? { detail: shortDetail(forPerson) } : {}) });
    return refusal(id, err instanceof RefusedChange ? err.message : `It failed: ${formatError(err)}`);
  }
}
