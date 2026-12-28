import { ACTION_LEVELS_MAX } from 'oak-format/engine/model/limits.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { walkActions, type ActionPath, type PlacedAction } from 'oak-format/engine/model/scene/walk.js';
import type { AnimateSpec, AnimateStep } from 'oak-format/engine/motion/types.js';

/* Where an action can go in the tree of its step. Paths `to` are counted after the action is taken out, as `move_action` reads them. */

export interface ActionPlace {
  step: number;
  path: ActionPath;
}

export const samePath = (a: ActionPath, b: ActionPath): boolean => a.length === b.length && a.every((n, i) => n === b[i]);
export const samePlace = (a: ActionPlace | undefined, b: ActionPlace | undefined): boolean => a === b || (a !== undefined && b !== undefined && a.step === b.step && samePath(a.path, b.path));

const last = (path: ActionPath): number => path.at(-1) ?? 0;
/** The place `by` positions after `path`, in the same list. */
const beside = (path: ActionPath, by: number): ActionPath => [...path.slice(0, -1), last(path) + by];

export function actionAt(actions: readonly Action[] | undefined, [first, ...rest]: ActionPath): Action | undefined {
  const action = first === undefined ? undefined : actions?.[first];
  return rest.length === 0 ? action : actionAt(action?.then, rest);
}

/** The list where `path` is. */
const siblingsOf = (actions: readonly Action[], path: ActionPath): readonly Action[] => (path.length === 1 ? actions : (actionAt(actions, path.slice(0, -1))?.then ?? []));

/** The same tree with the action of `path` changed, or without it when `change` gives nothing. */
export function withAction(actions: readonly Action[], [first, ...rest]: ActionPath, change: (action: Action) => Action | undefined): Action[] {
  return actions.flatMap((action, i) => {
    if (i !== first) return [action];
    if (rest.length > 0) return [{ ...action, then: withAction(action.then ?? [], rest, change) }];
    return change(action) ?? [];
  });
}

/** The same animation with one step changed. */
export const withStep = (spec: AnimateSpec, at: number, change: (step: AnimateStep) => AnimateStep): AnimateSpec => ({ ...spec, steps: (spec.steps ?? []).map((step, i) => (i === at ? change(step) : step)) });

/** How many levels an action takes, with what is under it. */
const levelsOf = ({ then = [] }: Action): number => 1 + Math.max(0, ...then.map(levelsOf));

/** One gap between the rows of a step where a dragged action can land. */
export interface DropPlace {
  to: ActionPath;
  /** The level it takes, from 1. */
  level: number;
}

/** The rows of a step while one of its actions, with all that is under it, is being dragged: without them. */
export const rowsWithout = (actions: readonly Action[], dragged: ActionPath | undefined): PlacedAction<Action>[] => walkActions(dragged ? withAction(actions, dragged, () => undefined) : actions);

/** Where an action of `levels` levels lands in the gap before `rows[gap]`, as close to `level` as the rows around it let it. */
export function dropPlace(rows: readonly PlacedAction<Action>[], gap: number, level: number, levels: number): DropPlace | undefined {
  const above = rows[gap - 1]?.path;
  if (!above) return { to: [0], level: 1 };
  const lowest = rows[gap]?.path.length ?? 1;
  const highest = Math.min(above.length + 1, ACTION_LEVELS_MAX - levels + 1);
  if (highest < lowest) return undefined;
  const at = Math.min(highest, Math.max(lowest, level));
  return { to: at > above.length ? [...above, 0] : beside(above.slice(0, at), 1), level: at };
}

export const dropFor = (rows: readonly PlacedAction<Action>[], gap: number, level: number, dragged: Action): DropPlace | undefined => dropPlace(rows, gap, level, levelsOf(dragged));

/** What the buttons and the keys can do with an action: nothing where the move does not exist. */
export interface Moves {
  up?: ActionPlace;
  down?: ActionPlace;
  /** Under the action above it. */
  deeper: boolean;
  /** Out one level. */
  higher: boolean;
}

/** Up and down go first through the actions of the same level, then out of the action that holds them, and then to the step before or after. */
export function movesOf(steps: readonly AnimateStep[], { step, path }: ActionPlace): Moves {
  const actions = steps[step]?.actions ?? [];
  const siblings = siblingsOf(actions, path);
  const action = siblings[last(path)];
  const outside = path.slice(0, -1);
  const nested = outside.length > 0;
  const before = steps[step - 1];
  const upTo = last(path) > 0 ? { step, path: beside(path, -1) } : nested ? { step, path: outside } : before && { step: step - 1, path: [before.actions?.length ?? 0] };
  const downTo = last(path) < siblings.length - 1 ? { step, path: beside(path, 1) } : nested ? { step, path: beside(outside, 1) } : steps[step + 1] && { step: step + 1, path: [0] };
  return {
    ...(upTo ? { up: upTo } : {}),
    ...(downTo ? { down: downTo } : {}),
    deeper: action !== undefined && last(path) > 0 && path.length + levelsOf(action) <= ACTION_LEVELS_MAX,
    higher: nested,
  };
}

/** Where `indent_action` leaves an action. */
export function indented(actions: readonly Action[], path: ActionPath, by: 1 | -1): ActionPath {
  if (by === -1) return beside(path.slice(0, -1), 1);
  const above = beside(path, -1);
  return [...above, actionAt(actions, above)?.then?.length ?? 0];
}
