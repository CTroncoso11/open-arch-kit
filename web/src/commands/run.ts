import { commandByName, edgeKey, runCommands, type CommandCall, type CommandCtx, type CommandResult } from '../../../src/commands/index.ts';
import { actionsIn } from '../../../src/commands/wrongs.ts';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { graphKind, pinAll } from 'oak-format/engine/model/ops.js';
import { activePage, editView, isPagesDoc, viewOf } from 'oak-format/engine/model/pages.js';
import { joinPath } from 'oak-format/engine/model/path.js';
import { selectionRefs as refsOf } from '../api/panel';
import { allBoxes } from '../components/canvas/boxes';
import { activeCanvas } from '../components/canvas/registry';
import { currentDoc, currentFileDoc, currentView, flushCollab, useDoc, type HistoryMode } from '../store/doc';
import { codecFor, loadCodecs, packTools } from '../spec/codec';
import { useIcons } from '../store/icons';
import { type Selection, selectionParts } from '../store/selected';
import { useSelection } from '../store/selection';
import { useUi } from '../store/ui';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';
import { offerUndo } from './offer-undo';

export interface UiRunOptions {
  mode?: HistoryMode;
  /** Keep the current selection instead of the one the command proposes. */
  keepSelection?: boolean;
  /** Fixes every element where it is drawn first, so the edit does not lay the whole diagram out again. */
  pin?: boolean;
}

export interface UiRun {
  changed: boolean;
  /** Reason when the command was refused (already shown in a toast). */
  refused: string | undefined;
  result: CommandResult | undefined;
}

// A command answers at once, so what reads the packages comes behind the first load.
void loadCodecs();

const UI_AUTHOR = { name: panelTexts().authors.you, agent: false } as const;

/** The JSON path the commands take for edge `index` of the open diagram. */
export function edgeRef(index: number): string {
  const doc = currentDoc();
  return joinPath(doc ? edgeKey(doc) : 'edges', index);
}

function ctxOf(): CommandCtx {
  const packs = packTools();
  return { boxes: allBoxes(), now: new Date().toISOString(), author: UI_AUTHOR, icons: useIcons.getState().catalog(), ...(packs && { packs }) };
}

/** The commands start a refusal with their name, which only says something to an agent. */
export function withoutName(refused: string, calls: readonly Pick<CommandCall, 'name'>[]): string {
  const prefix = calls.map(({ name }) => `${name}: `).find((p) => refused.startsWith(p));
  return prefix === undefined ? refused : refused.slice(prefix.length);
}

/**
 * Runs a shared command from the editor as one undo step: boxes from the canvas, the edit on the open diagram (or on the
 * whole file for `file` commands), then selection, follow and the refusal toast. Same code the agent runs.
 */
export const runUi = (name: string, args: unknown, options: UiRunOptions = {}): UiRun => runUiAll([{ name, args }], options);

/** `runUi` for several commands that are one change: one undo step, and nothing changes when one of them is refused. */
export function runUiAll(calls: readonly Omit<CommandCall, 'page'>[], options: UiRunOptions = {}): UiRun {
  const commands = calls.map(({ name }) => commandByName(name));
  const unknown = calls.find((_, i) => commands[i] === undefined);
  if (unknown) return { changed: false, refused: panelTexts().commands.unknown(unknown.name), result: undefined };
  // What is being typed or dragged goes first: this command is another undo step.
  if ((options.mode ?? 'push') === 'push') flushCollab();
  const ctx = ctxOf();
  const state = useDoc.getState();
  const file = currentFileDoc();
  const whole = commands.some((c) => c?.scope === 'file');
  if (!file || (!whole && currentView()?.kind === 'file')) return { changed: false, refused: undefined, result: undefined };
  const page = isPagesDoc(file) ? activePage(file, state.page)?.id : undefined;
  const pinned = options.pin ? (editView(file, page, (view) => (graphKind(view) ? pinAll(view, ctx.boxes) : view)) ?? file) : file;
  const result = runCommands(pinned, calls.map((call) => (page === undefined ? call : { ...call, page })), ctx);
  const next = result.refused === undefined ? result.doc : undefined;
  const changed = next !== undefined && commit(file, next, whole, options.mode, commands.some((c) => c?.needs?.boxes) ? ctx.boxes : undefined);
  const { refused } = result;
  if (refused !== undefined) useUi.getState().notify(withoutName(refused, calls), 'bad');
  const lost = changed && !calls.every(({ name }) => SAYS_IT.has(name)) ? actionsIn(file) - actionsIn(next) : 0;
  if (lost > 0) sayLostActions(lost);
  if (changed && result.selection && !options.keepSelection) {
    useSelection.getState().select(result.selection);
    const { nodes } = selectionParts(result.selection);
    if (nodes.length > 0) activeCanvas()?.follow?.(nodes);
  }
  return { changed, refused, result };
}

/** The text that the open file would have after a command, which is not run on it; undefined when it is refused. */
export const textAfter = (name: string, args: unknown): string | undefined => textAfterAll([{ name, args }]);

/** `textAfter` for several commands that are one change. */
export function textAfterAll(calls: readonly Omit<CommandCall, 'page'>[]): string | undefined {
  const file = currentFileDoc();
  const { file: path, page: open, text } = useDoc.getState();
  if (!file || path === undefined) return undefined;
  const page = isPagesDoc(file) ? activePage(file, open)?.id : undefined;
  const { doc, refused } = runCommands(file, calls.map((call) => (page === undefined ? call : { ...call, page })), ctxOf());
  if (refused !== undefined) return undefined;
  return doc === undefined ? text : codecFor(path).serialize(doc);
}

/** The text that the open file would have after an edit of the diagram on the canvas, which is not done; undefined when it changes nothing. */
export function textAfterEdit(edit: (doc: JsonObject) => JsonObject | undefined): string | undefined {
  const file = currentFileDoc();
  const { file: path, page } = useDoc.getState();
  const next = file && editView(file, page, edit);
  return next && codecFor(path).serialize(next);
}

/** Edits of the animation itself, and those whose loss the person already knows. */
const SAYS_IT: ReadonlySet<string> = new Set(['animation_edit', 'motion_define', 'packet_define', 'page_delete']);

/** The actions that went away with what they named, which may not be on screen. */
const sayLostActions = (lost: number): void => offerUndo(panelTexts().commands.lostActions(lost));

/** Puts `next` in the store: as an edit of the diagram on the canvas, or of the whole file when it changes more than that, as the `format` that a page needs. */
function commit(file: JsonObject, next: JsonObject, whole: boolean, mode: HistoryMode | undefined, boxes: CommandCtx['boxes'] | undefined): boolean {
  const state = useDoc.getState();
  if (whole || next.format !== file.format) return state.editFile(() => next, mode);
  const view = viewOf(next, state.page);
  return view !== undefined && view.kind !== 'file' && state.edit(() => view.doc, mode, boxes);
}

/** The references the commands take for what is selected (none for a selection that is not a diagram element). */
export const selectionRefs = (sel: Selection): string[] => refsOf(sel, currentDoc());
