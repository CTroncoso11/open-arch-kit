import { chmod, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import type { AgentEditResult } from '../canvas.js';
import { agentName } from '../agent-identity.js';
import { isJsonObject, summarize, toJson, type CanvasOp, type JsonObject, type JsonValue } from '../canvas-ops.js';
import { commandByName, commandRunner, type Command, type CommandCall, type CommandResult } from '../commands/index.js';
import type { RefBase } from '../diagram-ref.js';
import { serialize, unreadable, type Doc } from '../doc-text.js';
import { closeQuietly } from '../effects.js';
import { nodeIconCatalog } from 'oak-format/engine/icon-libs.js';
import { isErrno } from '../live-http.js';
import { checkPages } from '../live-pages.js';
import { activePage, isPagesDoc } from '../model/index.js';
import { formatError } from 'oak-format/engine/names.js';
import { isPagesInput } from '../pages.js';
import * as packs from 'oak-format/engine/model/four/pack.js';
import { checkDiagram, wrongIn } from 'oak-format/engine/read-diagram.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import type { SourceFormat } from '../source.js';
import { DOC_FORMATS } from '../sync/doc-formats.js';
import { assertSound, inlineFormat, openText } from './all-problems.js';
import { viewBoxes, type BoxesProvider } from './boxes.js';
import { assertDrawable } from './draw-limit.js';
import { insteadNote } from './fixes.js';
import { ACTION_PATH, playedBy, playedLine } from './scene-text.js';

export const EDITABLE_FORMATS: ReadonlySet<SourceFormat> = new Set<SourceFormat>(DOC_FORMATS);

export async function readDoc(path: string): Promise<Doc> {
  const text = await readFile(path, 'utf8');
  return openText(text, path);
}

type DocKind = 'diagram' | 'pages';

export function docKind(data: unknown): DocKind {
  return isPagesInput(data) ? 'pages' : 'diagram';
}

interface CheckedDoc {
  kind: DocKind;
  /** Diagram type, or "pages". */
  type: string;
  title?: string;
  /** What the diagram plays, in one line; missing when nothing moves by steps, animations or packets. */
  plays?: string;
}

const titleOf = (data: unknown): string | undefined => (isJsonObject(data) && typeof data.title === 'string' ? data.title : undefined);

/** Validates a diagram or pages document the way the panel does (a diagram is also rendered). */
export async function checkDoc(doc: Pick<Doc, 'data' | 'check'> & { fail: (err: unknown) => unknown }, refs: RefBase): Promise<CheckedDoc> {
  assertDrawable(doc.data);
  const kind = docKind(doc.data);
  if (kind === 'pages') {
    await checkPages(doc.data, refs).catch((err: unknown) => {
      throw doc.fail(err);
    });
    return { kind, type: 'pages', title: titleOf(doc.data) };
  }
  doc.check(checkDiagram);
  const spec = doc.check(parseDiagram);
  const { svg } = await renderDiagram(spec).catch((err: unknown) => {
    throw doc.fail(err);
  });
  const played = playedBy(spec, svg);
  return { kind, type: spec.type, title: spec.title, ...(played ? { plays: playedLine(spec, played) } : {}) };
}

export const describeChecked = (c: CheckedDoc): string => `${c.type}${c.title ? ` · "${c.title}"` : ''}${c.plays ? ` · ${c.plays}` : ''}`;

export interface OpsOutcome {
  /** The new text, without mistakes that the analysis or the reader see. */
  text: string;
  doc: Doc;
  /** Ids or JSON paths of what the ops changed or made. */
  touched: string[];
  /** What the commands report, in order: each command's own Spanish summary. */
  summary: string;
  /** Extra lines the commands add after the summary. */
  detail?: string;
  /** Page of a pages document the last command ran on. */
  page?: string;
}

/** The command an op stands for: a command op as is, a raw op (set, add, delete, move) as its `raw_*` command. */
function callOf(op: Exclude<CanvasOp, { op: 'replace' }>): CommandCall {
  if (op.op === 'command') return { name: op.name, args: op.args, ...(op.page === undefined ? {} : { page: op.page }) };
  const { op: kind, ...args } = op;
  return { name: `raw_${kind}`, args };
}

export const hasOwnPath = (cmd: Command): boolean => Object.hasOwn(cmd.toolShape, 'path');

/** The place of an action is `path` for its command. As a tool it has another name, which an agent also writes here. */
export function commandArgs(cmd: Command, { [ACTION_PATH]: place, ...args }: Record<string, unknown>): Record<string, unknown> {
  if (place === undefined) return args;
  return { ...args, [hasOwnPath(cmd) && args.path === undefined ? 'path' : ACTION_PATH]: place };
}

async function runCall(root: JsonObject, call: CommandCall, runCommand: ReturnType<typeof commandRunner>): Promise<CommandResult> {
  const cmd = commandByName(call.name);
  const ctx = {
    now: new Date().toISOString(),
    author: { name: agentName(process.env.OAK_AGENT_NAME), agent: true },
    icons: nodeIconCatalog,
    unreadable,
    packs,
    refusal: wrongIn,
  };
  const result = await runCommand(root, cmd && isJsonObject(call.args) ? { ...call, args: commandArgs(cmd, call.args) } : call, ctx);
  if (result.refused !== undefined) throw new Error(`${result.refused}${insteadNote(result.instead)}`);
  return result;
}

/** An agent reads a document as JSON and gives it back as JSON, also when it is kept as .oak. Its mistakes are told on the lines it wrote. */
async function replacement(text: string, { name, format }: Doc): Promise<string> {
  if (format !== 'oak' || inlineFormat(text) !== 'json') return text;
  const given = openText(text, name, 'json');
  await assertSound(given);
  return serialize(toJson(given.data), format);
}

/**
 * Applies canvas ops to an editable document: raw ops and commands run in the shared core, in order, on one document.
 * A result with mistakes is refused with all of them.
 */
export async function runOps(doc: Doc, ops: readonly CanvasOp[], boxes: BoxesProvider = viewBoxes): Promise<OpsOutcome> {
  if (!EDITABLE_FORMATS.has(doc.format)) {
    throw new Error(`${basename(doc.name)} es de solo lectura (${doc.format}): conviértelo a .oak o .json con la tool convert (outPath) y edita esa copia.`);
  }
  let current = doc.text;
  let data: JsonValue | undefined;
  const touched = new Set<string>();
  const summaries: string[] = [];
  const details: string[] = [];
  let page: string | undefined;
  const runCommand = commandRunner(boxes);
  for (const [i, op] of ops.entries()) {
    if (op.op === 'replace') {
      current = await replacement(op.text, doc);
      data = undefined;
      summaries.push(summarize([op]));
      continue;
    }
    let root = data ?? toJson(openText(current, doc.name, doc.format).data);
    try {
      if (!isJsonObject(root)) throw new Error('El documento no es un objeto JSON.');
      const call = callOf(op);
      const result = await runCall(root, call, runCommand);
      root = result.doc ?? root;
      for (const id of result.touched) touched.add(id);
      summaries.push(result.summary);
      if (result.detail !== undefined) details.push(result.detail);
      page = isPagesDoc(root) ? (activePage(root, call.page)?.id ?? page) : page;
    } catch (err) {
      throw new Error(`op ${i + 1} (${op.op === 'command' ? `command ${op.name}` : op.op}): ${formatError(err)}`);
    }
    data = root;
  }
  const text = data === undefined ? current : serialize(data, doc.format, current);
  const next = text === doc.text ? doc : openText(text, doc.name, doc.format);
  if (next !== doc) await assertSound(next);
  return {
    text,
    doc: next,
    touched: [...touched],
    summary: summaries.join('; '),
    ...(details.length > 0 ? { detail: details.join('\n') } : {}),
    ...(page === undefined ? {} : { page }),
  };
}

const busy = (err: unknown): boolean => err instanceof Error && 'code' in err && (err.code === 'EPERM' || err.code === 'EBUSY' || err.code === 'EACCES');

/** A step on the disk, which fails with the error of the system as it is. */
const onDisk = (step: () => Promise<void>): Effect.Effect<void, unknown> => Effect.tryPromise({ try: step, catch: (err) => err });

const ifMissing =
  <T>(value: T) =>
  (err: unknown): T => {
    if (isErrno(err, 'ENOENT')) return value;
    throw err;
  };

/**
 * Writes through a temp file and a rename, retrying while Windows holds the target open: if the computer stops halfway,
 * the file has the old text or the new one, never a part. A link stays a link, and the file keeps who may read and write it.
 */
export async function writeAtomic(abs: string, text: string): Promise<void> {
  const path = await realpath(abs).catch(ifMissing(abs));
  const mode = await stat(path).then((found) => found.mode & 0o7777, ifMissing(undefined));
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  await Effect.runPromise(
    onDisk(async () => {
      await writeFile(tmp, text, 'utf8');
      if (mode !== undefined) await chmod(tmp, mode);
    }).pipe(
      Effect.andThen(onDisk(() => rename(tmp, path)).pipe(Effect.retry({ schedule: Schedule.exponential(40), times: 4, while: busy }))),
      Effect.onError(() => closeQuietly(() => rm(tmp, { force: true }))),
    ),
  );
}

export const lineCount = (text: string): number => text.split('\n').length - (text.endsWith('\n') ? 1 : 0);

/** File mode of the canvas edit: applies ops to a file on disk, validates and writes it atomically. */
export async function editFile(abs: string, ops: readonly CanvasOp[], summary?: string, boxes: BoxesProvider = viewBoxes): Promise<AgentEditResult> {
  const before = await readFile(abs, 'utf8');
  const doc = openText(before, abs);
  const outcome = await runOps(doc, ops, boxes);
  const next = outcome.text;
  const changed = next !== before;
  if (changed) {
    await checkDoc(outcome.doc, dirname(abs));
    await writeAtomic(abs, next);
  }
  return { file: abs, summary: summary ?? outcome.summary, ...(outcome.detail === undefined ? {} : { detail: outcome.detail }), changed, lines: { before: lineCount(before), after: lineCount(next) } };
}
