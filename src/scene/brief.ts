import type { ActionKind } from 'oak-format/engine/model/kinds.js';
import { walkActions } from 'oak-format/engine/model/scene/walk.js';
import { actionMs, overMsOf } from 'oak-format/engine/scene/timing.js';
import type { Scene, SceneSource } from 'oak-format/engine/scene/types.js';

/** Something that lasts less than two frames of a file: it may not be seen in it. */
export type BriefThing = { kind: Exclude<ActionKind, 'run'>; step: number; ms: number } | { kind: 'motion'; name: string; ms: number } | { kind: 'carry'; ms: number };

export type BriefScene = Pick<Scene, 'steps' | 'loops' | 'cargo'>;

const FRAMES = 2;
/** They change at once what is seen, however long they are read. */
const AT_ONCE: readonly ActionKind[] = ['data', 'insert', 'update', 'delete', 'select'];

/** What a file of `fps` frames per second shows badly. A change that is made at once is not here: it has nothing to miss. */
export function briefThings({ steps, loops, cargo }: BriefScene, { animate, definitions: { motions, transitions } }: Pick<SceneSource, 'animate' | 'definitions'>, fps: number): BriefThing[] {
  const isBrief = (ms: number): boolean => ms > 0 && (ms * fps) / 1000 < FRAMES;
  const actions = steps.flatMap(({ actions: times }, step): BriefThing[] => {
    const written = new Map(walkActions(animate.steps?.[step]?.actions).map(({ action, path }) => [path.join(), action]));
    return times.flatMap(({ path, startMs, endMs }) => {
      const action = written.get(path.join());
      const whole = action ? actionMs(action, motions, transitions) : 0;
      // What is drawn has the actions of an effect in its place.
      if (!action || action.do === 'run' || whole === 0 || AT_ONCE.includes(action.do)) return [];
      const ms = Math.round((overMsOf(action, motions, transitions) * (endMs - startMs)) / whole);
      return isBrief(ms) ? [{ kind: action.do, step, ms }] : [];
    });
  });
  return [
    ...actions,
    ...loops.flatMap(({ motion, periodMs }): BriefThing[] => (isBrief(periodMs) ? [{ kind: 'motion', name: motion, ms: Math.round(periodMs) }] : [])),
    ...cargo.flatMap(({ travelMs }): BriefThing[] => (isBrief(travelMs) ? [{ kind: 'carry', ms: Math.round(travelMs) }] : [])),
  ];
}
