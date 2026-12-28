import { EFFECT_TARGET } from 'oak-format/engine/model/four/types.js';
import { FORMAT_FOUR } from 'oak-format/engine/model/look/rules.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Action, MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { walkActions } from 'oak-format/engine/model/scene/walk.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';

/* The small drawings where the library plays an effect, a transition or an animation. */

const SAMPLE = 'oak-sample';
const SIZE = { width: 120, height: 64 };
const isLine = (target: unknown): boolean => typeof target === 'object' && target !== null;

/** Whether an action is for the piece as a connection. */
const asksForLine = (action: Action): boolean => 'on' in action && (Array.isArray(action.on) ? action.on.some(isLine) : isLine(action.on));

/** What changes the data of a case has nothing to change here. */
const withoutData = (actions: readonly Action[]): Action[] =>
  actions.flatMap((action) => {
    const then = withoutData(action.then ?? []);
    if (action.do === 'value') return then;
    return [{ ...action, ...(action.then ? { then } : {}) }];
  });

/** One box, or two with a connection when an action is for one, that play the actions without end. */
export function sampleDoc(actions: readonly Action[], definitions: Definitions): JsonObject {
  const line = walkActions(actions).some(({ action }) => asksForLine(action));
  const box = (id: string, label: string) => ({ id, label, ...SIZE });
  const on = line ? { from: 'a', to: 'b' } : EFFECT_TARGET;
  const doc = {
    type: 'flow',
    ...definitions,
    format: FORMAT_FOUR,
    effects: { ...definitions.effects, [SAMPLE]: { actions: withoutData(actions) } },
    direction: 'right',
    nodes: line ? [box('a', 'A'), box('b', 'B')] : [box(EFFECT_TARGET, 'Aa')],
    edges: line ? [on] : [],
    animate: { preset: 'scene', loop: true, steps: [{ actions: [{ do: 'run', effect: SAMPLE, on }] }] },
  };
  return JSON.parse(JSON.stringify(doc)) as JsonObject;
}

/** Whether something of an animation is not of the piece itself, or is a filter: only a drawing shows it. */
export const needsDrawing = ({ frames, burst, ripple, shine }: MotionDefinition): boolean =>
  burst !== undefined || ripple !== undefined || shine === true || frames.some(({ blur, glow }) => blur !== undefined || glow !== undefined);
