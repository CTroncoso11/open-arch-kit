import { z } from 'zod';
import { stepsOf, withSteps, type Json, type JsonObject } from '../model/index.js';
import { objects, str, strings } from 'oak-format/engine/model/parts/common.js';
import { actionAt, actionsOf, holdsSomething, indentAction, insertAction, removeAction, replaceAction, withActions } from 'oak-format/engine/model/scene/edit.js';
import { actionListProblems, actionProblems } from 'oak-format/engine/model/scene/rules.js';
import type { ActionPath } from 'oak-format/engine/model/scene/walk.js';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { commandsTexts } from '../i18n/commands.js';
import { withChanges } from './definitions.js';
import { isRefusal, type Refusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { edited, type CommandResult } from './types.js';

/* The part of `animation_edit` for the actions of a step (`ActionEditArgs`). */

export const ACTION_EDITS = ['add_action', 'update_action', 'move_action', 'indent_action', 'remove_action'] as const;

const PLACE_HELP = 'the numbers, from 0, that lead to the action: [1] is the second one of the step and [1, 0] the first one that waits for that one to end';
const Path = z.array(z.number().int().min(0)).min(1);
const At = Path.describe(`Place of the action in the step: ${PLACE_HELP}.`);
const Step = z.number().int().min(0).describe('Step of the action, counting from 0.');
const ToStep = z.number().int().min(0).describe('Step that the action goes to (default: the same one).');
export const ToPath = Path.describe('Place where it ends up, counted without the action that moves.');
const Do = JsonObjectSchema.describe('The action: { do, and its options }.');
const Changes = JsonObjectSchema.describe('Options that change; null removes one and the others stay as they are.');
const By = z.literal([1, -1]).describe('1: wait for the action above; -1: do not wait for it.');
const Lift = z.boolean().describe('true removes only that action, and what waited for it moves up one level.');

/** Whose steps an edit changes; without either, those of the animation. */
export const Where = {
  scenario: z.string().min(1).optional().describe('Id of the scenario to edit (default: the animation).'),
  tap: z.string().min(1).optional().describe('Piece whose tap is edited.'),
};

export const ActionEditSchemas = [
  z.object({ action: z.literal('add_action'), ...Where, step: Step, path: At.optional(), do: Do }),
  z.object({ action: z.literal('update_action'), ...Where, step: Step, path: At, changes: Changes }),
  z.object({ action: z.literal('move_action'), ...Where, step: Step, path: At, toStep: ToStep.optional(), to: ToPath }),
  z.object({ action: z.literal('indent_action'), ...Where, step: Step, path: At, by: By }),
  z.object({ action: z.literal('remove_action'), ...Where, step: Step, path: At, lift: Lift.optional() }),
] as const;
type ActionEdit = z.output<(typeof ActionEditSchemas)[number]>;

export const ActionEditShape = {
  step: Step.optional(),
  path: At.optional(),
  do: Do.optional(),
  changes: Changes.optional(),
  toStep: ToStep.optional(),
  by: By.optional(),
  lift: Lift.optional(),
};

export const ACTIONS_HELP =
  'The actions of a step start together; those in then start when the one that holds them ends. do: ' +
  'send {packet, path: [ids in travel order], count?, everyMs?}: a packet travels; ' +
  'play {motion, on, times?}: an animation on an element; ' +
  'set {on, look, metrics?}: changes its appearance (x, y, scale, rotate, opacity, fill, stroke, color, weight, shadow…) or the value of its gauge, metrics {metric: number}; ' +
  'show and hide {on: [elements], with? (fade, grow, draw, slide-left, slide-right, slide-up, slide-down)}: they enter and leave. ' +
  'count {on, from, to, before?, after?, with? (up, wheel, jump)}: a number that changes; write {on, text, part? (title, subtitle), with? (fade, type, flip)}: changes a text; ' +
  'camera {to? | follow?, zoom? (1 to 4), cut?}: goes to a piece, follows a packet or, without them, shows everything; ' +
  'insert {data, row}, update {data, key, cells}, delete {data, key} and select {data, where}: rows of a table; data {packet, title?, fields}: changes what a packet carries (null removes a datum); ' +
  'value {data, to}: changes a datum of the case. ' +
  'on is an id (a row of a box is box.row), or {from, to} for a connection; show and hide take a list. All accept overMs (how long it lasts; in play, each time), delayMs (how long it waits) and then, and all but play accept ease. ';

export const ACTION_EDITS_HELP =
  'add_action {step, path?, do}: adds it there, or at the end of the step. ' +
  'update_action {step, path, changes}: changes only those options; null removes one. ' +
  'move_action {step, path, toStep?, to}: moves it with what waits for it. ' +
  'indent_action {step, path, by}: 1 makes it wait for the one above, -1 moves it out one level. ' +
  'remove_action {step, path, lift?}: removes it. A step left with nothing is removed. ';

const placeText = (path: ActionPath): string => `[${path.join(', ')}]`;

/** The elements that an action and those under it name. */
function named(action: JsonObject): string[] {
  const { on, path, to } = action;
  const targets = action.do === 'camera' ? [to ?? ''] : Array.isArray(on) ? on : on === undefined ? [] : [on];
  const pieces = targets.flatMap((target) => (typeof target === 'string' ? [target] : objects([target]).flatMap(({ from, to }) => [str(from), str(to)])));
  return [...new Set([...strings(path), ...pieces, ...objects(action.then).flatMap(named)])].filter((id) => id !== '');
}

/** One or several pieces, as each kind of action writes them. */
const otherForm = (value: Json): Json | undefined => (Array.isArray(value) ? value[0] : [value]);

/** The action turned into another kind: it keeps what is under it and the options that the new kind takes too. */
function asKind(action: JsonObject, kind: Json): JsonObject {
  const fits = (key: string, value: Json | undefined): value is Json => value !== undefined && !actionProblems({ do: kind, [key]: value }).some(({ path }) => path[0] === key);
  const kept = Object.entries(action).flatMap(([key, value]) => {
    if (key === 'do' || key === 'then') return [[key, value]];
    const found = [value, key === 'on' ? otherForm(value) : undefined].find((form) => fits(key, form));
    return found === undefined ? [] : [[key, found]];
  });
  return { ...Object.fromEntries(kept), do: kind };
}

/** The steps as an edit leaves them, or what stops it. */
interface Edit {
  steps: JsonObject[];
  /** The action after the edit, or the one that went away. */
  action: JsonObject;
  summary: string;
}

const putIn = (steps: readonly JsonObject[], at: number, actions: readonly JsonObject[]): JsonObject[] => steps.map((step, i) => (i === at ? withActions(step, actions) : step));

function add(steps: readonly JsonObject[], actions: readonly JsonObject[], { step, path = [actions.length], do: action }: Extract<ActionEdit, { action: 'add_action' }>): Edit | Refusal {
  const t = commandsTexts().actions;
  const [wrong] = actionListProblems([action]);
  if (wrong) return { refused: wrong.message };
  const next = insertAction(actions, path, action);
  return next ? { steps: putIn(steps, step, next), action, summary: t.added(placeText(path), step) } : { refused: t.noPlace(placeText(path), step) };
}

function update(steps: readonly JsonObject[], actions: readonly JsonObject[], old: JsonObject, { step, path, changes }: Extract<ActionEdit, { action: 'update_action' }>): Edit | Refusal {
  const t = commandsTexts().actions;
  if (Object.keys(changes).length === 0) return { refused: t.needsChanges };
  const isOther = typeof changes.do === 'string' && changes.do !== old.do;
  const action = withChanges(isOther ? asKind(old, changes.do ?? null) : old, changes);
  const wrong = actionProblems(action).find(({ path: [key] }) => isOther || (key !== undefined && Object.hasOwn(changes, key)));
  if (wrong) return { refused: wrong.message };
  return { steps: putIn(steps, step, replaceAction(actions, path, action) ?? []), action, summary: t.updated(placeText(path), step) };
}

function move(steps: readonly JsonObject[], actions: readonly JsonObject[], action: JsonObject, { step, path, toStep = step, to }: Extract<ActionEdit, { action: 'move_action' }>): Edit | Refusal {
  const t = commandsTexts().actions;
  const target = steps[toStep];
  if (!target) return { refused: animationTexts().command.noStep(toStep, steps.length) };
  const left = removeAction(actions, path) ?? [];
  const next = insertAction(toStep === step ? left : actionsOf(target), to, action);
  if (!next) return { refused: t.noPlace(placeText(to), toStep) };
  return { steps: putIn(putIn(steps, step, left), toStep, next), action, summary: t.moved(placeText(path), step, placeText(to), toStep) };
}

function indent(steps: readonly JsonObject[], actions: readonly JsonObject[], action: JsonObject, { step, path, by }: Extract<ActionEdit, { action: 'indent_action' }>): Edit | Refusal {
  const t = commandsTexts().actions;
  const next = indentAction(actions, path, by);
  if (!next) return { refused: by === 1 ? t.noneAbove : t.outermost };
  return { steps: putIn(steps, step, next.actions), action, summary: t.moved(placeText(path), step, placeText(next.path), step) };
}

function changed(steps: readonly JsonObject[], actions: readonly JsonObject[], args: ActionEdit): Edit | Refusal {
  if (args.action === 'add_action') return add(steps, actions, args);
  const t = commandsTexts().actions;
  const { step, path } = args;
  const action = actionAt(actions, path);
  if (!action) return { refused: t.none(placeText(path), step) };
  switch (args.action) {
    case 'update_action':
      return update(steps, actions, action, args);
    case 'move_action':
      return move(steps, actions, action, args);
    case 'indent_action':
      return indent(steps, actions, action, args);
    case 'remove_action':
      return { steps: putIn(steps, step, removeAction(actions, path, args.lift) ?? []), action, summary: t.removed(placeText(path), step) };
  }
}

/** Edits the actions of a step. A step that is left with nothing goes away. */
export function editActions(doc: JsonObject, args: ActionEdit): CommandResult | Refusal {
  const steps = stepsOf(doc);
  const step = steps[args.step];
  if (!step) return { refused: animationTexts().command.noStep(args.step, steps.length) };
  const edit = changed(steps, actionsOf(step), args);
  if (isRefusal(edit)) return edit;
  const next = withSteps(doc, edit.steps.filter((made, i) => i !== args.step || holdsSomething(made)));
  return edited(doc, next, named(edit.action), edit.summary);
}
