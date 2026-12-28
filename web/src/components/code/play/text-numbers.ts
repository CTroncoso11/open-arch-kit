import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { actionKeys, walkJsonActions } from 'oak-format/engine/model/scene/walk.js';
import { CARRY_LIMITS, PLAY_LIMITS, SEND_LIMITS, type Limits, type NumberKind } from './number-kinds';
import { readText, type Path } from './read-text';

/* The numbers of the text that can be tuned, from what was read of it: a word that looks like one in a title or in a body is not here. */

export interface TextNumber {
  kind: NumberKind;
  path: Path;
  value: number;
  /** When they are not those of its kind. */
  limits?: Limits;
  /** What plays with it. */
  owner?: Path;
}

type Fields = Readonly<Record<string, NumberKind>>;
type Rest = Pick<TextNumber, 'limits' | 'owner'>;

const LOOK: Fields = Object.fromEntries((['opacity', 'weight', 'radius', 'shadowX', 'shadowY', 'shadowBlur', 'shadowOpacity', 'headSize', 'fillAngle', 'fontSize'] as const).map((key) => [key, key]));
const ELEMENT: Fields = { ...LOOK, rotate: 'turn' };
const FRAME: Fields = { ...LOOK, ...Object.fromEntries((['scale', 'scaleX', 'scaleY', 'rotate', 'x', 'y'] as const).map((key) => [key, key])) };
const ACTION: Fields = { overMs: 'over', delayMs: 'delay', everyMs: 'every', count: 'count', times: 'times', zoom: 'zoom' };

const numbers = (owner: JsonObject, path: Path, fields: Fields, rest: Rest = {}): TextNumber[] =>
  Object.entries(fields).flatMap(([key, kind]) => {
    const value = owner[key];
    return typeof value === 'number' ? [{ kind, path: [...path, key], value, ...rest }] : [];
  });

const entries = (v: Json | undefined): [string, JsonObject][] => (isObject(v) ? Object.entries(v).flatMap(([name, value]): [string, JsonObject][] => (isObject(value) ? [[name, value]] : [])) : []);

/** Each point goes after the one before it and before the next one. */
function framesOf(frames: readonly JsonObject[], path: Path): TextNumber[] {
  const placeOf = (at: number): number | undefined => {
    const place = frames[at]?.at;
    return typeof place === 'number' ? place : undefined;
  };
  return frames.flatMap((frame, i) => {
    const [before = -1, at = 0, after = 101] = [placeOf(i - 1), placeOf(i), placeOf(i + 1)];
    // Two points can be nearer than one of a hundred, and stay so.
    const limits: Limits = [at > before ? Math.min(before + 1, at) : before + 1, at < after ? Math.max(after - 1, at) : after - 1];
    return [...numbers(frame, [...path, i], { at: 'at' }, { limits }), ...numbers(frame, [...path, i], FRAME)];
  });
}

const motionNumbers = (motions: Json | undefined, at: Path): TextNumber[] =>
  entries(motions).flatMap(([name, motion]) => {
    const path = [...at, 'motions', name];
    return [...numbers(motion, path, { durationMs: 'motion', burst: 'burst' }, { owner: path }), ...framesOf(objects(motion.frames), [...path, 'frames'])];
  });

function actionNumbers(action: JsonObject, path: Path, owner: Path): TextNumber[] {
  const limits = action.do === 'play' ? PLAY_LIMITS : action.do === 'send' ? SEND_LIMITS : undefined;
  return [
    ...numbers(action, path, ACTION, { owner }).map((found) => (found.kind === 'over' && limits ? { ...found, limits } : found)),
    ...(isObject(action.look) ? numbers(action.look, [...path, 'look'], FRAME, { owner }) : []),
  ];
}

const stepNumbers = (step: JsonObject, path: Path): TextNumber[] => [
  ...numbers(step, path, { holdMs: 'hold' }, { owner: path }),
  ...walkJsonActions(step).flatMap(({ action, path: at }) => actionNumbers(action, [...path, ...actionKeys(at)], path)),
];

function groupNumbers(group: JsonObject, path: Path): TextNumber[] {
  const { stopMs, backMs } = group;
  return [
    ...numbers(group, path, { paceMs: 'pace' }),
    ...numbers(group, path, { stopMs: 'stop' }, typeof backMs === 'number' ? { limits: [0, backMs] } : {}),
    ...numbers(group, path, { backMs: 'back' }, typeof stopMs === 'number' ? { limits: [stopMs, Infinity] } : {}),
  ];
}

function diagramNumbers(diagram: JsonObject, at: Path): TextNumber[] {
  const { animate } = diagram;
  const under = (key: string, i: number): Path => [...at, key, i];
  return [
    ...(isObject(animate) ? [...numbers(animate, [...at, 'animate'], { durationMs: 'animate' }, { owner: [...at, 'animate'] }), ...objects(animate.steps).flatMap((step, i) => stepNumbers(step, [...at, 'animate', 'steps', i]))] : []),
    ...objects(diagram.scenarios).flatMap(({ steps }, i) => objects(steps).flatMap((step, j) => stepNumbers(step, [...under('scenarios', i), 'steps', j]))),
    ...objects(diagram.taps).flatMap((tap, i) => stepNumbers(tap, under('taps', i))),
    ...objects(diagram.traces).flatMap((trace, i) => numbers(trace, under('traces', i), { limitMs: 'limit' })),
    ...(diagram.type === 'topic' ? objects(diagram.groups).flatMap((group, i) => groupNumbers(group, under('groups', i))) : []),
    ...lookElements(diagram).flatMap(({ role, element, path }) => [
      ...numbers(element, [...at, ...path], { latencyMs: 'latency' }),
      ...numbers(element, [...at, ...path], { every: 'every' }, { limits: CARRY_LIMITS }),
      // A free shape rounds its corners as much as it wants.
      ...numbers(element, [...at, ...path], ELEMENT).map((found) => (role === 'shape' && found.kind === 'radius' ? { ...found, limits: [0, Infinity] as const } : found)),
    ]),
  ];
}

/** A colour, a style, an animation or a packet can be of a diagram or of the whole file. */
const definitionNumbers = (owner: JsonObject, at: Path): TextNumber[] => [
  ...motionNumbers(owner.motions, at),
  ...entries(owner.packets).flatMap(([name, packet]) => numbers(packet, [...at, 'packets', name], { size: 'size' })),
  ...entries(owner.styles).flatMap(([selector, rule]) => [...numbers(rule, [...at, 'styles', selector], LOOK), ...numbers(rule, [...at, 'styles', selector], { every: 'every' }, { limits: CARRY_LIMITS })]),
];

export function numbersIn(text: string): TextNumber[] {
  const read = readText(text);
  if (!read) return [];
  const shared = read.diagrams.some(({ diagram }) => diagram === read.file) ? [] : definitionNumbers(read.file, []);
  return [...shared, ...read.diagrams.flatMap(({ diagram, path }) => [...definitionNumbers(diagram, path), ...diagramNumbers(diagram, path)])];
}
