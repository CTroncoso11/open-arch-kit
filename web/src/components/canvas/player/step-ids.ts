import { isObject, type Json } from 'oak-format/engine/model/model.js';
import { pairedPlaces, type TwigPlace } from '../../../../../src/sync/step-tree.ts';
import type { ActionPlace } from './action-tree';
import { currentAnimate, useAnimate } from './edited-case';

/*
 * The steps and the actions have no id in the file, and their place changes when another person adds, moves or deletes
 * something. Here each one gets a number that goes with it from one version of the file to the next.
 */

export interface StepIds {
  steps: readonly Json[];
  /** The number of what is in each place: `2` for a step, `2.0.1` for an action. */
  at: ReadonlyMap<string, number>;
  where: ReadonlyMap<number, TwigPlace>;
}

const NOTHING: StepIds = { steps: [], at: new Map(), where: new Map() };
const known = new WeakMap<object, StepIds>();
let last = NOTHING;
let next = 1;

function placesIn(list: Json | undefined, under: 'actions' | 'then', at: TwigPlace = []): TwigPlace[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((item, i) => [[...at, i], ...(isObject(item) ? placesIn(item[under], 'then', [...at, i]) : [])]);
}

/** The numbers of the steps and actions of an `animate` block, the same ones that they had in the block that was read before it. */
export function idsOf(animate: Json | undefined): StepIds {
  const steps = isObject(animate) && Array.isArray(animate.steps) ? animate.steps : undefined;
  if (!steps) return NOTHING;
  const found = known.get(steps);
  if (found) return (last = found);
  const was = new Map(pairedPlaces([...last.steps], steps).map(({ from, to }) => [to.join('.'), last.at.get(from.join('.'))]));
  const at = new Map<string, number>();
  const where = new Map<number, TwigPlace>();
  for (const place of placesIn(steps, 'actions')) {
    const key = place.join('.');
    const id = was.get(key) ?? next++;
    at.set(key, id);
    where.set(id, place);
  }
  last = { steps, at, where };
  known.set(steps, last);
  return last;
}

export const useStepIds = (): StepIds => idsOf(useAnimate());
const idsNow = (): StepIds => idsOf(currentAnimate());

export const stepId = (ids: StepIds, step: number): number | undefined => ids.at.get(String(step));
/** The number of a step in the file as it is now. */
export const stepIdNow = (step: number): number | undefined => stepId(idsNow(), step);
export const actionId = (ids: StepIds, { step, path }: ActionPlace): number | undefined => ids.at.get([step, ...path].join('.'));

/** Where a step or an action is in the file now, whatever happened to those around it. */
export interface Followed {
  step: () => number | undefined;
  action: () => ActionPlace | undefined;
}

function followed(id: number | undefined): Followed {
  const place = (): TwigPlace | undefined => (id === undefined ? undefined : idsNow().where.get(id));
  return {
    step: () => place()?.[0],
    action: () => {
      const [step, ...path] = place() ?? [];
      return step === undefined || path.length === 0 ? undefined : { step, path };
    },
  };
}

export const followStep = (step: number): Followed => followed(stepId(idsNow(), step));
export const followAction = (place: ActionPlace): Followed => followed(actionId(idsNow(), place));
