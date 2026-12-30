import type { CommandCall } from '../../../../src/commands/index.ts';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { setKeys, type SetKey } from 'oak-format/engine/model/look/animated.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { Action, SetLook } from 'oak-format/engine/model/scene/data.js';
import { READY_LOOKS, READY_MOTIONS, playAction, setAction } from '../../../../src/model/scene/ready/index.ts';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { EdgeEnd } from '../../../../src/model/edit/edges.ts';

/* The ready answers of a touch: what each one does, and which one a list of actions is. */

export type TapAnswer = { kind: 'send'; to: string } | { kind: 'falls' } | { kind: 'play'; motion: string };

const FALLS = 'tiembla';

export const answerKey = (answer: TapAnswer): string => (answer.kind === 'send' ? `send:${answer.to}` : answer.kind === 'play' ? `play:${answer.motion}` : answer.kind);

/** The pieces that a connection of this one goes to; those it comes from when it goes nowhere. */
export function neighbours(doc: JsonObject, on: string): string[] {
  const links = objects(doc[Array.isArray(doc.relations) ? 'relations' : 'edges']);
  const ends = (near: EdgeEnd, far: EdgeEnd): string[] => [...new Set(links.flatMap((link) => (link[near] === on && typeof link[far] === 'string' && link[far] !== on ? [link[far]] : [])))];
  const out = ends('from', 'to');
  return out.length > 0 ? out : ends('to', 'from');
}

/** What shows that a piece is down: red filling, or a red ink for the shapes, which have no filling to change. */
function downLook(doc: JsonObject, on: string): SetLook {
  const role = pieceIndex(doc).of(on)?.role;
  const keys: readonly SetKey[] = role ? setKeys(role) : [];
  return keys.includes('fill') || !READY_LOOKS.mal.stroke ? READY_LOOKS.mal : { color: READY_LOOKS.mal.stroke };
}

/** The ready animations that a box can do, without the one that goes with a line. */
export const readyPlays: readonly string[] = Object.entries(READY_MOTIONS).flatMap(([name, motion]) => (motion.hidden || motion.suits === 'line' ? [] : [name]));

export function currentAnswer(actions: readonly Action[], on: string): string {
  const [first, second, ...rest] = actions;
  if (!first || first.then || rest.length > 0) return 'custom';
  if (second) return first.do === 'set' && first.on === on && second.do === 'play' && second.motion === FALLS && second.on === on ? 'falls' : 'custom';
  if (first.do === 'send' && first.path.length === 2 && first.path[0] === on) return answerKey({ kind: 'send', to: first.path[1] ?? '' });
  return first.do === 'play' && first.on === on && readyPlays.includes(first.motion) ? answerKey({ kind: 'play', motion: first.motion }) : 'custom';
}

interface Answered {
  actions: Action[];
  /** What the file lacks for them. */
  defines: Omit<CommandCall, 'page'>[];
}

function withMotion(name: string, { motions = {} }: Definitions): Omit<CommandCall, 'page'>[] {
  const ready = READY_MOTIONS[name];
  return ready && !Object.hasOwn(motions, name) ? [{ name: 'motion_define', args: { action: 'set', name, ...ready.definition } }] : [];
}

export function answerActions(answer: TapAnswer, on: string, doc: JsonObject, definitions: Definitions): Answered {
  if (answer.kind === 'play') return { actions: [playAction(answer.motion, on)], defines: withMotion(answer.motion, definitions) };
  if (answer.kind === 'falls') return { actions: [setAction(on, downLook(doc, on)), playAction(FALLS, on, { times: 3 })], defines: withMotion(FALLS, definitions) };
  const [packet = animationTexts().actions.firstPacket] = Object.keys(definitions.packets ?? {});
  const defines = definitions.packets?.[packet] ? [] : [{ name: 'packet_define', args: { action: 'set_packet', name: packet, packet: { color: 'amber' } } }];
  return { actions: [{ do: 'send', packet, path: [on, answer.to] }], defines };
}
