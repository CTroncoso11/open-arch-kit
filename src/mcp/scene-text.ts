import type { JsonObject } from '../canvas-ops.js';
import type { Action, ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { stepGroups } from 'oak-format/engine/model/scene/groups.js';
import { actionProblems } from 'oak-format/engine/model/scene/rules.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { actionKeys, walkActions, walkJsonActions } from 'oak-format/engine/model/scene/walk.js';
import type { CaseData } from 'oak-format/engine/model/data/scenario-rules.js';
import { motionTimeline, type Timeline } from 'oak-format/engine/motion/index.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import type { LookIssue } from 'oak-format/engine/read-diagram.js';
import { animateOf, buildScene, compileScenario, compileTap, presetIn, readScene, sceneSourceOf, type Scene, type SceneActionTime } from 'oak-format/engine/scene/index.js';
import type { DiagramSpec } from 'oak-format/engine/types.js';
import { samePath } from '../model/scene/action-path.js';
import type { Data } from './result.js';

/* What moves in a diagram and when, as data: an agent does not see the animation. Steps and actions go with the numbers that `animation_edit` takes. */

/** The line of the text that writes a field of the file, when it has one. */
export type LineAt = (path: readonly (string | number)[]) => number | undefined;

/** In a tool `path` is the file, so a command that has a `path` of its own (the place of an action in its step) takes it with this name. */
export const ACTION_PATH = 'actionPath';

export const noLines: LineAt = () => undefined;

/** The line of a field, to spread; nothing when the text has none for it. */
export const lineIn = (line: number | undefined): { line?: number } => (line === undefined ? {} : { line });

const isScene = (played: Timeline): played is Scene => 'tracks' in played;

/** What a diagram plays, worked out on its drawing; undefined when nothing moves by steps, animations or packets. */
export function playedBy(spec: DiagramSpec, svg: string): Timeline | Scene | undefined {
  const source = sceneSourceOf(spec);
  const preset = presetIn(animateOf(spec, source));
  if (source) return buildScene(svg, source, preset);
  return preset === undefined ? undefined : motionTimeline(svg, { preset, spec: spec.animate });
}

const ms = Math.round;

/** What a diagram plays, in a few facts, for the answers of the tools that check or save it. */
export interface Plays {
  /** Missing when no step of an animation plays. */
  preset?: string;
  steps: number;
  /** One round, in ms. */
  totalMs?: number;
  loop?: boolean;
  /** Something always moves, without steps or cases. */
  continuous?: true;
  scenarios?: number;
  taps?: number;
}

export function playsOf({ type, animate, scenarios = [], taps = [] }: DiagramSpec, { steps, totalMs, loop, ...played }: Timeline): Plays {
  const preset = type === 'topic' && animate ? played.preset : presetIn(animate);
  const cases = { ...(scenarios.length > 0 ? { scenarios: scenarios.length } : {}), ...(taps.length > 0 ? { taps: taps.length } : {}) };
  if (preset !== undefined) return { preset, steps: steps.length, totalMs: ms(totalMs), loop, ...cases };
  return { steps: 0, ...(scenarios.length + taps.length > 0 ? cases : { continuous: true }) };
}

type Path = readonly (string | number)[];

const actionData = ({ then: _then, ...action }: Action): Omit<Action, 'then'> => action;

/** Every action with its place, also those that are under another one. `at` is the path of what has the actions: a step, or a tap. */
function actionList(actions: readonly Action[] | undefined, times: readonly SceneActionTime[], at: Path, lineAt: LineAt): Data[] {
  return walkActions(actions).map(({ action, path }) => {
    const time = times.find((t) => samePath(t.path, path));
    return {
      [ACTION_PATH]: path,
      ...actionData(action),
      ...(time ? { fromMs: ms(time.startMs), toMs: ms(time.endMs) } : {}),
      ...lineIn(lineAt([...at, ...actionKeys(path)])),
    };
  });
}

/** `owner` is the path of what has the steps: the animation, or a scenario. */
function stepList(written: readonly AnimateStep[], played: Timeline, owner: Path, lineAt: LineAt): Data[] {
  const times = isScene(played) ? played.steps.map(({ actions }) => actions) : [];
  return played.steps.map((step, index) => {
    const own = written[index];
    const at = [...owner, 'steps', index];
    return {
      index,
      ...(step.label ? { caption: step.label } : {}),
      ids: own ? (own.ids ?? []) : step.nodes,
      fromMs: ms(step.startMs),
      toMs: ms(step.startMs + step.holdMs),
      ...(own ? lineIn(lineAt(at)) : written.length > 0 ? { inNoStep: true } : {}),
      actions: actionList(own?.actions, times[index] ?? [], at, lineAt),
    };
  });
}

/** What moves during the whole round, whatever the step. */
function alwaysList({ loops, cargo, pieces }: Scene): Data[] {
  const pieceAt = (index: number): Scene['pieces'][number] | undefined => pieces.find((piece) => piece.index === index);
  const nameOf = (index: number): ActionTarget => {
    const piece = pieceAt(index);
    if (!piece) return '?';
    return piece.ref.in === 'edge' ? { from: piece.from ?? '?', to: piece.to ?? '?' } : piece.ref.id;
  };
  return [
    ...loops.map(({ motion, pieces: on, periodMs }) => ({ motion, on: on.map(nameOf), everyMs: ms(periodMs) })),
    ...cargo.map(({ piece, everyMs }) => ({ packet: pieceAt(piece)?.carry ?? '?', on: [nameOf(piece)], everyMs: ms(everyMs) })),
  ];
}

/** The steps do not run with this preset, so their actions do not either. */
const STILL_ACTIONS = { actionsRun: false, editWith: ['animation_edit {action: "set", preset: "scene"}'] };

/** The whole animation: each step and each action with its place, its times and its line. */
export function explainPlayed(spec: DiagramSpec, played: Timeline, lineAt: LineAt = noLines): Data {
  const { scenarios: _scenarios, taps: _taps, ...plays } = playsOf(spec, played);
  const written = spec.animate?.steps ?? [];
  const preset = presetIn(spec.animate);
  const isStill = preset === 'pulse' && written.some(({ actions = [] }) => actions.length > 0);
  return {
    ...plays,
    ...lineIn(lineAt(['animate'])),
    ...(isStill ? STILL_ACTIONS : {}),
    steps: isStill || preset === undefined ? [] : stepList(written, played, ['animate'], lineAt),
    always: isScene(played) ? alwaysList(played) : [],
  };
}

/** Each datum with the value it starts with and where it is seen: `on` a box, or on the packet, which `travels`. */
const dataList = ({ data = {}, seen = {} }: CaseData): Data[] =>
  Object.entries(data).map(([name, value]) => ({ name, value, ...(Object.hasOwn(seen, name) ? seen[name] : {}) }));

type Scenario = NonNullable<DiagramSpec['scenarios']>[number];
type SceneInput = ReturnType<typeof readScene>;

function scenarioData(scenario: Scenario, at: Path, input: SceneInput, lineAt: LineAt): Data {
  const { id, title, expect, data, steps } = scenario;
  const head = { id, ...(title === undefined ? {} : { title }), ...(data === undefined ? {} : { data: dataList(scenario) }), ...lineIn(lineAt(at)) };
  if (steps.length === 0) return { ...head, steps: [] };
  const round = compileScenario(scenario, input);
  const answer = round.answer === undefined ? {} : { answer: round.answer };
  return {
    ...head,
    totalMs: ms(round.totalMs),
    ...(expect === undefined ? {} : { expect, isAsExpected: round.isAsExpected === true, ...answer }),
    steps: stepList(steps, round, at, lineAt),
  };
}

/** The scenarios of a diagram, each with its steps, its times and whether it answers what it expects, and what each touch does. */
export function explainCases(spec: DiagramSpec, svg: string, lineAt: LineAt = noLines): { scenarios: Data[]; taps: Data[] } {
  const { scenarios = [], taps = [] } = spec;
  const source = scenarios.length + taps.length > 0 ? sceneSourceOf(spec) : undefined;
  if (!source) return { scenarios: [], taps: [] };
  const input = readScene(svg, source, 'scene');
  return {
    scenarios: scenarios.map((scenario, i) => scenarioData(scenario, ['scenarios', i], input, lineAt)),
    taps: taps.map(({ on, actions }, i) => {
      const round = compileTap({ on, actions }, { input });
      const at = ['taps', i];
      return { on, totalMs: ms(round.totalMs), ...lineIn(lineAt(at)), actions: actionList(actions, round.steps[0]?.actions ?? [], at, lineAt) };
    }),
  };
}

/** What the scene leaves out of the drawing. */
export const playedNotices = (played: Timeline | undefined): readonly LookIssue[] => (played && isScene(played) ? played.warnings : []);

const isAction = (action: JsonObject): action is Action => actionProblems(action).length === 0;

function targetsOf(action: Action): readonly ActionTarget[] {
  switch (action.do) {
    case 'send':
      return [...action.path, ...action.path.slice(1).map((to, i) => ({ from: action.path[i] ?? '', to }))];
    case 'show':
    case 'hide':
      return action.on;
    case 'play':
    case 'run':
    case 'set':
    case 'count':
    case 'write':
      return [action.on];
    case 'camera':
      return action.to === undefined ? [] : [action.to];
    default:
      return [];
  }
}

/** The actions of the steps, of the scenarios and of the taps that use an element of a diagram, each with its place. */
export function actionsOn(diagram: JsonObject, element: JsonObject, format = diagram.format): Data[] {
  const pieces = pieceIndex(diagram, format);
  return stepGroups(diagram).flatMap(({ kind, owner, steps }) =>
    steps.flatMap(({ step, path: place }) => {
      const at = kind === 'tap' ? { tap: owner.on } : { ...(kind === 'scenario' ? { scenario: owner.id } : {}), step: place.at(-1) };
      return walkJsonActions(step).flatMap(({ action, path }) =>
        isAction(action) && targetsOf(action).some((on) => pieces.of(on)?.element === element) ? [{ ...at, [ACTION_PATH]: path, ...actionData(action) }] : [],
      );
    }),
  );
}
