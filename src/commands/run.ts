import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { levelsOf, passedLimit, settleFormat } from '../model/look/edit.js';
import { NOT_PIECES, allDocIds, shapesOf } from 'oak-format/engine/model/shapes.js';
import { docKind, editView, isPagesDoc, pagesOf, viewOf, type Box, type JsonObject } from '../model/index.js';
import { commandByName } from './registry.js';
import { followSharedHeat, settleDoc } from './settle.js';
import { refuse, type Command, type CommandCtx, type CommandResult } from './types.js';
import { droppedActions } from './wrongs.js';
import { commandsTexts } from '../i18n/commands.js';
import { serverTexts } from 'oak-format/engine/i18n/server.js';

export interface CommandCall {
  name: string;
  args?: unknown;
  /** Page of a pages document a `diagram` command edits (default: the first page). */
  page?: string;
}

interface BatchResult extends CommandResult {
  /** One result per call that ran, in order; the last one is the refusal when the batch was refused. */
  results: CommandResult[];
}

function typeRefusal(cmd: Command, view: JsonObject): string | undefined {
  if (!cmd.types) return undefined;
  const kind = docKind(view);
  if (kind !== undefined && kind !== 'pages' && cmd.types.includes(kind)) return undefined;
  const what = kind === undefined ? commandsTexts().common.thisDocument : commandsTexts().run.diagramsOfKind(kind);
  return `${cmd.name}: ${commandsTexts().run.typeNotApplicable(what, cmd.types.join(', '))}`;
}

function pageRefusal(file: JsonObject, page: string | undefined): string | undefined {
  if (page === undefined || !isPagesDoc(file)) return undefined;
  const pages = pagesOf(file);
  if (pages.some((p) => p.id === page)) return undefined;
  return commandsTexts().common.noPage(page, pages.map((p) => p.id).join(', ') || commandsTexts().common.noneFeminine);
}

/** The shapes with the id of a piece of their diagram. */
const clashes = (file: JsonObject): string[] =>
  levelsOf(file).flatMap(({ owner }) => {
    const shapes = shapesOf(owner);
    const pieces = shapes.length === 0 ? new Set<string>() : allDocIds(owner, [...NOT_PIECES, 'pages']);
    return shapes.flatMap(({ id }) => (typeof id === 'string' && pieces.has(id) ? [id] : []));
  });

/** The id that an edit gave to a shape and to a piece at once, which no reader takes. */
function newClash(before: JsonObject, after: JsonObject): string | undefined {
  const found = clashes(after);
  if (found.length === 0) return undefined;
  const known = new Set(clashes(before));
  return found.find((id) => !known.has(id));
}

/** The result of an edit of the whole file: with the format it needs, or refused when it passes a limit of what a file defines. `dropped` says what settling it took out. */
function settled(file: JsonObject, result: CommandResult, doc: JsonObject, dropped: string): CommandResult {
  const clash = newClash(file, doc);
  if (clash !== undefined) return refuse(serverTexts().render.shapeIdTaken(clash));
  const limit = passedLimit(file, doc);
  if (limit !== undefined) return refuse(limit);
  const next = settleFormat(file, doc);
  return next === result.doc ? result : { ...result, doc: next, summary: `${result.summary}${dropped}` };
}

/** The boxes with no other keys than theirs: a piece can have the name of something that every object has, such as `constructor`. */
const onlyBoxes = (boxes: Record<string, Box>): Record<string, Box> => (Object.getPrototypeOf(boxes) === null ? boxes : Object.assign(Object.create(null) as Record<string, Box>, boxes));

function runOnView(file: JsonObject, cmd: Command, call: CommandCall, ctx: CommandCtx): CommandResult {
  const pageError = pageRefusal(file, call.page);
  if (pageError) return refuse(pageError);
  const view = viewOf(file, call.page);
  if (!view) return refuse(commandsTexts().run.noDiagram);
  if (view.kind === 'file') return refuse(commandsTexts().run.pageInOtherFile(view.page.id, view.page.file ?? ''));
  const typeError = typeRefusal(cmd, view.doc);
  if (typeError) return refuse(typeError);
  const own = { ...ctx, boxes: onlyBoxes(ctx.boxes) };
  const result = cmd.execute(view.doc, call.args, view.kind === 'inline' ? { ...own, page: view.page.id, shared: definitionsFor(file, view.page.id) } : own);
  if (!result.doc) return result;
  const next = settleDoc(view.doc, result.doc);
  const whole = editView(file, call.page, () => next) ?? next;
  return settled(file, result, followSharedHeat(whole, view.doc, next), droppedActions(result.doc, next));
}

/** Runs one command on `file`: validates the args, checks the diagram type and, for `diagram` commands, edits the page view. */
export function runCommand(file: JsonObject, call: CommandCall, ctx: CommandCtx): CommandResult {
  const cmd = commandByName(call.name);
  if (!cmd) return refuse(commandsTexts().run.noCommand(call.name));
  if (cmd.scope === 'file') {
    const pageError = cmd.onPage ? pageRefusal(file, call.page) : undefined;
    if (pageError) return refuse(pageError);
    const result = cmd.execute(file, call.args, call.page === undefined ? ctx : { ...ctx, page: call.page });
    if (!result.doc) return result;
    const next = settleDoc(file, result.doc, cmd.replaces !== true);
    if (!cmd.replaces) return settled(file, result, next, droppedActions(result.doc, next));
    return next === result.doc ? result : { ...result, doc: next };
  }
  return runOnView(file, cmd, call, ctx);
}

/**
 * Runs the calls in order, each on the document the previous one left, and folds them into ONE new document (one undo
 * step). The batch is all or nothing: the first refusal stops it and no document is returned.
 */
export function runCommands(file: JsonObject, calls: readonly CommandCall[], ctx: CommandCtx): BatchResult {
  let doc = file;
  const results: CommandResult[] = [];
  for (const call of calls) {
    const r = runCommand(doc, call, ctx);
    results.push(r);
    if (r.refused !== undefined) return { touched: [], summary: r.summary, refused: r.refused, results };
    if (r.doc) doc = r.doc;
  }
  const touched = [...new Set(results.flatMap((r) => r.touched))];
  const selection = [...results].reverse().find((r) => r.selection !== undefined)?.selection;
  const summary = results.map((r) => r.summary).join('; ');
  const detail = results.flatMap((r) => (r.detail === undefined ? [] : [r.detail])).join('\n');
  return {
    ...(doc === file ? {} : { doc }),
    ...(selection ? { selection } : {}),
    touched,
    summary,
    ...(detail === '' ? {} : { detail }),
    results,
  };
}
