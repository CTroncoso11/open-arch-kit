import type { Json, JsonObject } from '../model/index.js';
import { commandsTexts } from '../i18n/commands.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { isRefusal, type Refusal } from './refs.js';
import { settleDoc } from './settle.js';
import { edited, refuse, type CommandResult } from './types.js';
import { newStepProblem } from './wrongs.js';

/* What the commands that edit a list of a diagram (its scenarios, taps, traces or the rows of a box) share. */

/** `Array.prototype.toSpliced`, which the ES2022 target does not have. */
export function spliced<T>(list: readonly T[], at: number, remove: number, ...added: T[]): T[] {
  const out = [...list];
  out.splice(at, remove, ...added);
  return out;
}

export function listOf(owner: JsonObject, key: string): Json[] {
  const found = owner[key];
  return Array.isArray(found) ? found : [];
}

/** The object with its list, or without the key when nothing is left in it. */
export function withList(owner: JsonObject, key: string, list: readonly Json[]): JsonObject {
  const { [key]: _old, ...rest } = owner;
  return list.length === 0 ? rest : { ...owner, [key]: [...list] };
}

/** The list with an item in the place `at`, or at its end. */
export function placed(list: readonly Json[], item: JsonObject, at = list.length): Json[] | Refusal {
  return at > list.length ? { refused: commandsTexts().common.noPlace(at, list.length) } : spliced(list, at, 0, item);
}

/** The list with the item of `from` in the place `to`, counted without it. */
export function movedTo(list: readonly Json[], from: number, to: number): Json[] | Refusal {
  const item = list[from];
  if (item === undefined || to >= list.length) return { refused: commandsTexts().common.noPlace(to, list.length - 1) };
  return spliced(spliced(list, from, 1), to, 0, item);
}

export interface ListEdit {
  doc: JsonObject;
  touched: string[];
  summary: string;
}

/** The result of an edit of what a diagram says about its scenes and its data, refused when it leaves something wrong. */
export function checkedEdit(command: string, before: JsonObject, edit: ListEdit | Refusal, shared: Definitions | undefined): CommandResult {
  if (isRefusal(edit)) return refuse(`${command}: ${edit.refused}`);
  const wrong = newStepProblem(before, settleDoc(before, edit.doc), shared);
  return wrong === undefined ? edited(before, edit.doc, edit.touched, edit.summary) : refuse(`${command}: ${wrong}`);
}
