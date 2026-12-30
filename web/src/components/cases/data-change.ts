import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import type { CaseDatum, DatumChange } from 'oak-format/engine/model/data/case-data.js';
import type { Json } from 'oak-format/engine/model/model.js';
import { ACTION_LEVELS_MAX } from 'oak-format/engine/model/limits.js';
import type { ValueAction } from 'oak-format/engine/model/scene/data.js';
import { walkActions, type ActionPath } from 'oak-format/engine/model/scene/walk.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { overMsOf } from 'oak-format/engine/scene/timing.js';
import { runUiAll } from '../../commands/run';
import { actionAt } from '../canvas/player/action-tree';
import type { Call } from '../canvas/player/edit-action';
import { nextValue, valueAt } from '../canvas/player/first-action';
import type { Send } from '../canvas/player/step-times';

/* When a datum of a case changes: the action `value` of a step, written with the commands of the actions. */

type Steps = readonly AnimateStep[];

/** The edits go to the steps of that case, open or not. */
const runIn = (scenario: string, calls: readonly Call[]): boolean =>
  calls.length > 0 && runUiAll(calls.map(({ name, args }) => ({ name, args: { ...args, scenario } })), { keepSelection: true }).changed;

const lastStop = ({ path }: Send): string => path.at(-1) ?? '';

/** The packet that brings the change: the last one that arrives at the box of the datum, else the last one of the step. */
function bringerOf({ actions }: AnimateStep, { place }: CaseDatum): { send: Send; path: ActionPath } | undefined {
  const sends = walkActions(actions).flatMap(({ action, path }) => (action.do === 'send' ? [{ send: action, path }] : []));
  const on = place?.on;
  const arrives = sends.filter(({ send }) => on !== undefined && (lastStop(send) === on || boxOfRow(lastStop(send)) === on));
  return arrives.at(-1) ?? sends.at(-1);
}

/** The change in its place of a step: when the packet arrives, or half way for a datum that goes in it. */
function addedAt(steps: Steps, at: number, datum: CaseDatum, change: ValueAction): Call | undefined {
  const step = steps[at];
  if (!step) return undefined;
  const bringer = bringerOf(step, datum);
  const add = (path: ActionPath, value: ValueAction): Call => ({ name: 'animation_edit', args: { action: 'add_action', step: at, path: [...path], do: { ...value } } });
  const last = step.actions?.length ?? 0;
  if (!bringer) return add([last], change);
  const { send, path } = bringer;
  if (datum.place?.travels && path.length === 1) return add([last], { ...change, delayMs: (send.delayMs ?? 0) + Math.round(overMsOf(send) / 2) });
  return path.length < ACTION_LEVELS_MAX ? add([...path, send.then?.length ?? 0], change) : add([last], change);
}

/** Takes the change of a datum to a step, makes its first one, or takes it out. */
export function changeAt(caseId: string, steps: Steps, datum: CaseDatum, change: DatumChange | undefined, to: number | undefined): boolean {
  if (change?.step === to) return false;
  const old = change && actionAt(steps[change.step]?.actions, change.path);
  const { then: _then, delayMs: _delay, ...kept } = old?.do === 'value' ? old : { do: 'value' as const, data: datum.name, to: nextValue(valueAt(datum, to ?? 0)) };
  const added = to === undefined ? undefined : addedAt(steps, to, datum, kept);
  // The step that is left empty goes away, and the numbers of the others with it.
  const removed: Call[] = change ? [{ name: 'animation_edit', args: { action: 'remove_action', step: change.step, path: [...change.path], lift: true } }] : [];
  return runIn(caseId, [...(added ? [added] : []), ...removed]);
}

export const changeTo = (caseId: string, { step, path }: DatumChange, to: Json): boolean => runIn(caseId, [{ name: 'animation_edit', args: { action: 'update_action', step, path: [...path], changes: { to } } }]);
