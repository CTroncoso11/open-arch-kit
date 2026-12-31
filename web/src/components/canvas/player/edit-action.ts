import type { AnimationArgs } from '../../../../../src/commands/animation.ts';
import type { ActionEditArgs, MotionDefineArgs, PacketDefineArgs } from '../../../../../src/commands/scene-args.ts';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import type { ActionKind } from 'oak-format/engine/model/kinds.js';
import { isSeenIn, setKeys, type AnimatedRole } from 'oak-format/engine/model/look/animated.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import type { Action, ActionTarget, MotionDefinition, SetLook } from 'oak-format/engine/model/scene/data.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { ActionPath } from 'oak-format/engine/model/scene/walk.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { runUi, runUiAll } from '../../../commands/run';
import { currentDefinitions, currentDoc, type HistoryMode } from '../../../store/doc';
import { NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import { EXAMPLES } from '../../motion/examples';
import { actionAt, type ActionPlace } from './action-tree';
import { currentAnimate, dataOf, editedPlace } from './edited-case';
import { animateOf } from './step-elements';
import { followAction, followStep } from './step-ids';
import { firstDataAction, isWithoutPiece } from './first-action';
import { fits, wantOf, wayOf } from './targets';

/* The edits of the actions, all through the shared commands: one gesture is one undo step. */

const { firstPacket } = animationTexts().actions;

type EditArgs = AnimationArgs | ActionEditArgs;
export type Call = { name: 'animation_edit'; args: EditArgs } | { name: 'packet_define'; args: PacketDefineArgs } | { name: 'motion_define'; args: MotionDefineArgs };

/** The edit goes to the steps on screen: those of the open case or tap, or those of the animation. */
function inPlace(args: EditArgs): EditArgs {
  const place = editedPlace();
  return place ? { ...args, [place.kind === 'tap' ? 'tap' : 'scenario']: place.id } : args;
}

export const editAnimation = (args: EditArgs, mode: HistoryMode = 'push'): boolean => runUi('animation_edit', inPlace(args), { keepSelection: true, mode }).changed;

/** Several edits of the steps on screen, and what they need in the file, as one undo step. */
export function runCalls(calls: readonly Call[], mode: HistoryMode = 'push'): boolean {
  const placed = calls.map((call) => (call.name === 'animation_edit' ? { ...call, args: inPlace(call.args) } : call));
  return calls.length > 0 && runUiAll(placed, { keepSelection: true, mode }).changed;
}

/** Writes options of an action; `null` takes one out. */
export const updateAction = ({ step, path }: ActionPlace, changes: Readonly<Record<string, Json>>, mode?: HistoryMode): boolean => editAnimation({ action: 'update_action', step, path, changes }, mode);

export const moveAction = ({ step, path }: ActionPlace, to: ActionPlace): boolean => editAnimation({ action: 'move_action', step, path, ...(to.step === step ? {} : { toStep: to.step }), to: to.path });

/** The end of a list of actions: that of a step, or what waits for the action `under`. */
export interface ActionSlot {
  step: number;
  under?: ActionPath;
  /** How many are there already. */
  count: number;
}

/** The same end of the same list later on, whatever others change meanwhile; undefined when it is gone. */
export function followSlot({ step, under }: ActionSlot): () => ActionSlot | undefined {
  const home = under ? followAction({ step, path: under }) : followStep(step);
  return () => {
    const at = home.step();
    const own = at === undefined ? undefined : animateOf(currentAnimate()).steps?.[at];
    if (at === undefined || !own) return undefined;
    if (!under) return { step: at, count: own.actions?.length ?? 0 };
    const path = home.action()?.path;
    return path && { step: at, under: path, count: actionAt(own.actions, path)?.then?.length ?? 0 };
  };
}

/** A name that is not taken: `latido`, `latido-2`… */
function freeName(base: string, taken: Readonly<Record<string, unknown>> = {}): string {
  let name = base;
  for (let n = 2; Object.hasOwn(taken, name); n++) name = `${base}-${n}`;
  return name;
}

/** An animation of the file that can be seen in that kind of piece, else a ready one to start from. */
function motionFor(role: AnimatedRole, { motions = {} }: Definitions): { name: string; made?: MotionDefinition } | undefined {
  const isSeen = ({ frames }: MotionDefinition): boolean => isSeenIn(role, frames);
  const known = Object.entries(motions).find(([, motion]) => isSeen(motion));
  if (known) return { name: known[0] };
  const example = EXAMPLES.find(({ motion }) => isSeen(motion));
  return example && { name: freeName(example.name, motions), made: example.motion };
}

/** What `set` does first: something that is seen at once and that the person then changes. */
function firstLook(role: AnimatedRole): SetLook {
  // A zone is behind what it holds: a colour there would change how all of that reads.
  if (role === 'zone') return { opacity: 0.4 };
  const keys: readonly string[] = setKeys(role);
  return keys.includes('fill') ? { fill: 'amber' } : keys.includes('color') ? { color: 'red' } : { opacity: 0.4 };
}

/** The first packet of the file, or a new one, along each way. */
export function sendAlong(ways: readonly (readonly string[])[], { packets = {} }: Definitions): { defines: Call[]; sends: Action[] } {
  const [packet = firstPacket] = Object.keys(packets);
  const defines: Call[] = packets[packet] || ways.length === 0 ? [] : [{ name: 'packet_define', args: { action: 'set_packet', name: packet, packet: { color: 'amber' } } }];
  return { defines, sends: ways.map((path) => ({ do: 'send', packet, path: [...path] })) };
}

/** The calls that add an action of a kind for the pieces that were picked, with the packet or the animation it needs when the file has none. */
export function callsToAdd(kind: ActionKind, found: readonly ActionTarget[], { step, under = [], count }: ActionSlot, doc: JsonObject, definitions: Definitions): Call[] {
  const index = pieceIndex(doc);
  const defines: Call[] = [];
  const actions: Action[] = [];
  if (kind === 'send') {
    const path = wayOf(found, index);
    if (!path) return [];
    const sent = sendAlong([path], definitions);
    defines.push(...sent.defines);
    actions.push(...sent.sends);
  } else if (kind === 'run') {
    const effect = Object.keys(definitions.effects ?? {})[0];
    if (effect !== undefined) for (const on of found) actions.push({ do: 'run', effect, on });
  } else if (kind === 'show' || kind === 'hide') {
    if (found.length > 0) actions.push({ do: kind, on: [...found] });
  } else if (kind !== 'set' && kind !== 'play') {
    const action = firstDataAction(kind, found, index, definitions, { data: dataOf(doc, editedPlace()), step });
    if (action) actions.push(action);
  } else {
    let known = definitions;
    for (const on of found) {
      const role = index.of(on)?.role;
      if (!role) continue;
      if (kind === 'set') actions.push({ do: 'set', on, look: firstLook(role) });
      else {
        const motion = motionFor(role, known);
        if (!motion) continue;
        const { name, made } = motion;
        if (made) {
          defines.push({ name: 'motion_define', args: { action: 'set', name, ...made } });
          known = { ...known, motions: { ...known.motions, [name]: made } };
        }
        actions.push({ do: 'play', motion: name, on });
      }
    }
  }
  return [...defines, ...actions.map((action, i): Call => ({ name: 'animation_edit', args: { action: 'add_action', step, path: [...under, count + i], do: action } }))];
}

/** Adds the action and says where it is, or nothing when it could not. */
export function addAction(kind: ActionKind, found: readonly ActionTarget[], slot: ActionSlot): ActionPlace | undefined {
  const doc = currentDoc();
  const calls = doc ? callsToAdd(kind, found, slot, doc, currentDefinitions() ?? NO_DEFINITIONS) : [];
  if (!runCalls(calls)) return undefined;
  return { step: slot.step, path: [...(slot.under ?? []), slot.count] };
}

/** Whether what is picked is enough for an action of this kind. */
export function isEnough(kind: ActionKind, found: readonly ActionTarget[], doc: JsonObject): boolean {
  if (kind === 'send') return wayOf(found, pieceIndex(doc)) !== undefined;
  if (isWithoutPiece(kind)) return true;
  const [only] = found;
  const want = wantOf(kind);
  return only !== undefined && (want !== 'text' || (found.length === 1 && fits(want, only, pieceIndex(doc))));
}

