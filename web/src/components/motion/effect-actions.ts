import type { Call } from '../canvas/player/edit-action';
import { animateOf } from '../canvas/player/step-elements';
import { runCommands, type CommandCtx } from '../../../../src/commands/index.ts';
import { EFFECT_TARGET } from 'oak-format/engine/model/four/types.js';
import { FORMAT_FOUR } from 'oak-format/engine/model/look/rules.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';

/* The actions of an effect are edited as those of a step, in a diagram whose only piece is the one that runs it. */

/** The piece that runs the effect, as a box and as a connection. */
export const EFFECT_DOC: JsonObject = { type: 'flow', format: FORMAT_FOUR, nodes: [{ id: EFFECT_TARGET, label: EFFECT_TARGET }], edges: [{ from: EFFECT_TARGET, to: EFFECT_TARGET }] };

const CTX: CommandCtx = { boxes: {}, now: '', author: { name: '', agent: false } };

export type EditedActions = { actions: readonly Action[] } | { refused: string | undefined };

/** The actions after some edits of the step that holds them; a refusal of the commands goes back to who asked. */
export function editActions(actions: readonly Action[], definitions: Definitions, calls: readonly Call[]): EditedActions {
  const doc = { ...EFFECT_DOC, ...definitions, format: FORMAT_FOUR, animate: { preset: 'scene', steps: [{ actions }] } };
  const { doc: next, refused } = runCommands(JSON.parse(JSON.stringify(doc)) as JsonObject, calls, CTX);
  if (!next) return { refused };
  const { animate } = next;
  // The step goes with its last action.
  if (typeof animate !== 'object' || animate === null || !('steps' in animate)) return { actions: [] };
  const step = animateOf(animate).steps?.[0];
  return step ? { actions: step.actions ?? [] } : { refused: undefined };
}
