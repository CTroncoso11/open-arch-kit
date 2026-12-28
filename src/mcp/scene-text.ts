import type { JsonObject } from '../canvas-ops.js';
import { writeActions } from 'oak-format/engine/dsl/actions.js';
import { Out } from 'oak-format/engine/dsl/context.js';
import type { Action, ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { FORMAT_FOUR } from 'oak-format/engine/model/look/rules.js';
import { stepGroups } from 'oak-format/engine/model/scene/groups.js';
import { actionProblems } from 'oak-format/engine/model/scene/rules.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { actionKeys, walkActions, walkJsonActions, type ActionPath } from 'oak-format/engine/model/scene/walk.js';
import type { CaseData } from 'oak-format/engine/model/data/scenario-rules.js';
import { motionTimeline, type Timeline } from 'oak-format/engine/motion/index.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import type { LookIssue } from 'oak-format/engine/read-diagram.js';
import { animateOf, buildScene, compileScenario, compileTap, presetIn, readScene, sceneSourceOf, type Scene, type SceneActionTime } from 'oak-format/engine/scene/index.js';
import type { DiagramSpec } from 'oak-format/engine/types.js';

/* What moves in a diagram and when, in words: an agent does not see the animation. Steps and actions go with the numbers that `animation_edit` takes. */

/** The line of the text that writes a field of the file, when it has one. */
export type LineAt = (path: readonly (string | number)[]) => number | undefined;

/** In a tool `path` is the file, so a command that has a `path` of its own (the place of an action in its step) takes it with this name. */
export const ACTION_PATH = 'actionPath';

export const noLines: LineAt = () => undefined;

export const lineNote = (line: number | undefined): string => (line === undefined ? '' : ` · línea ${line}`);

const isScene = (played: Timeline): played is Scene => 'tracks' in played;

/** What a diagram plays, worked out on its drawing; undefined when nothing moves by steps, animations or packets. */
export function playedBy(spec: DiagramSpec, svg: string): Timeline | Scene | undefined {
  const source = sceneSourceOf(spec);
  const preset = presetIn(animateOf(spec, source));
  if (source) return buildScene(svg, source, preset);
  return preset === undefined ? undefined : motionTimeline(svg, { preset, spec: spec.animate });
}

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

const inMs = (...times: number[]): string => `${times.map(Math.round).join(' a ')} ms`;

/** One line for the answers of the tools that check or save a diagram. */
export function playedLine({ type, animate, scenarios = [], taps = [] }: DiagramSpec, { steps, totalMs, loop, ...played }: Timeline): string {
  const preset = type === 'topic' && animate ? played.preset : presetIn(animate);
  const cases = [counted(scenarios.length, 'escenario', 'escenarios'), counted(taps.length, 'pieza que se toca', 'piezas que se tocan')].filter((_, i) => [scenarios, taps][i]?.length);
  const more = cases.map((text) => ` · ${text}`).join('');
  if (preset === undefined) return `${more === '' ? 'Movimiento continuo, sin pasos' : 'Sin pasos de animación'}${more}`;
  return `Animación ${preset} · ${counted(steps.length, 'paso', 'pasos')} · ${inMs(totalMs)}${loop ? ' por vuelta, se repite' : ', una sola vez'}${more}`;
}

export const targetText = (on: ActionTarget): string => (typeof on === 'string' ? on : `${on.from} -> ${on.to}`);

/** An action as the .oak text writes it, without what is under it. */
export function actionText({ then: _then, ...action }: Action): string {
  const out = new Out(FORMAT_FOUR);
  writeActions(out, [action], 0);
  return out.toString().trim();
}

const samePath = (a: ActionPath, b: ActionPath): boolean => a.length === b.length && a.every((n, i) => n === b[i]);

type Path = readonly (string | number)[];

/** `at` is the path of what has the actions: a step, or a tap. */
function actionLines(actions: readonly Action[] | undefined, times: readonly SceneActionTime[], at: Path, lineAt: LineAt): string[] {
  return walkActions(actions).map(({ action, path }) => {
    const time = times.find((t) => samePath(t.path, path));
    const when = time ? ` · ${inMs(time.startMs, time.endMs)}` : '';
    return `${'  '.repeat(path.length)}[${path.join(', ')}] ${actionText(action)}${when}${lineNote(lineAt([...at, ...actionKeys(path)]))}`;
  });
}

/** `owner` is the path of what has the steps: the animation, or a scenario. */
function stepLines(written: readonly AnimateStep[], played: Timeline, owner: Path, lineAt: LineAt): string[] {
  const times = isScene(played) ? played.steps.map(({ actions }) => actions) : [];
  return played.steps.flatMap((step, i) => {
    const own = written[i];
    const shown = own ? (own.ids ?? []) : step.nodes;
    const what = [step.label ? `"${step.label}"` : '', shown.length > 0 ? shown.join(', ') : ''].filter(Boolean).join(' · ');
    const place = own ? lineNote(lineAt([...owner, 'steps', i])) : written.length > 0 ? ' · lo que ningún paso nombra' : '';
    return [`Paso ${i}${what ? ` ${what}` : ''} · ${inMs(step.startMs, step.startMs + step.holdMs)}${place}`, ...actionLines(own?.actions, times[i] ?? [], [...owner, 'steps', i], lineAt)];
  });
}

/** What moves during the whole round, whatever the step. */
function alwaysLines({ loops, cargo, pieces }: Scene): string[] {
  const nameOf = (index: number): string => {
    const piece = pieces.find((p) => p.index === index);
    if (!piece) return '?';
    return piece.ref.in === 'edge' ? targetText({ from: piece.from ?? '?', to: piece.to ?? '?' }) : piece.ref.id;
  };
  return [
    ...loops.map(({ motion, pieces: on, periodMs }) => `Siempre: ${motion} en ${on.map(nameOf).join(', ')}, cada ${inMs(periodMs)}`),
    ...cargo.map(({ piece, everyMs }) => `Siempre: el paquete ${pieces.find((p) => p.index === piece)?.carry ?? '?'} por ${nameOf(piece)}, uno cada ${inMs(everyMs)}`),
  ];
}

/** The whole animation: each step and each action with its place, its times and its line. */
export function explainPlayed(spec: DiagramSpec, played: Timeline, lineAt: LineAt = noLines): string {
  const preset = presetIn(spec.animate);
  const hasActions = (spec.animate?.steps ?? []).some(({ actions = [] }) => actions.length > 0);
  return [
    `${playedLine(spec, played)}${lineNote(lineAt(['animate']))}`,
    ...(preset === 'pulse' && hasActions ? ['El preset pulse no tiene pasos: las acciones no corren. Usa scene (animation_edit {action: "set", preset: "scene"}).'] : preset === undefined ? [] : stepLines(spec.animate?.steps ?? [], played, ['animate'], lineAt)),
    ...(isScene(played) ? alwaysLines(played) : []),
    ...(hasActions ? [`Lo que está más adentro empieza cuando termina lo de arriba. Para cambiar una acción: animation_edit con step (el número del paso) y path (los números entre corchetes; ${ACTION_PATH} donde animation_edit es una tool).`] : []),
  ].join('\n');
}

/** Each datum with the value it starts with and where it is seen. */
const dataText = ({ data = {}, seen = {} }: CaseData): string =>
  Object.entries(data)
    .map(([name, value]) => {
      const place = Object.hasOwn(seen, name) ? seen[name] : undefined;
      const where = place === undefined ? '' : 'on' in place ? ` (en ${place.on})` : ' (en el paquete)';
      return `${name}: ${String(value)}${where}`;
    })
    .join(', ');

/** The scenarios of a diagram, each with its steps, its times and whether it answers what it expects, and what each touch does. */
export function explainCases(spec: DiagramSpec, svg: string, lineAt: LineAt = noLines): string[] {
  const { scenarios = [], taps = [] } = spec;
  const source = scenarios.length + taps.length > 0 ? sceneSourceOf(spec) : undefined;
  if (!source) return [];
  const input = readScene(svg, source, 'scene');
  return [
    ...scenarios.flatMap((scenario, i) => {
      const { id, title, expect, data, steps } = scenario;
      const at = ['scenarios', i];
      const head = `Escenario ${id}${title === undefined ? '' : ` "${title}"`}${data === undefined ? '' : ` · datos ${dataText(scenario)}`}`;
      if (steps.length === 0) return [`${head} · sin pasos${lineNote(lineAt(at))}`];
      const round = compileScenario(scenario, input);
      const result = expect === undefined ? '' : ` · espera ${expect}${round.isAsExpected ? ', y eso responde' : `, y responde ${round.answer ?? 'nada'}`}`;
      return [`${head} · ${inMs(round.totalMs)}${result}${lineNote(lineAt(at))}`, ...stepLines(steps, round, at, lineAt).map((line) => `  ${line}`)];
    }),
    ...taps.flatMap(({ on, actions }, i) => {
      const round = compileTap({ on, actions }, { input });
      return [`Al tocar ${on} · ${inMs(round.totalMs)}${lineNote(lineAt(['taps', i]))}`, ...actionLines(actions, round.steps[0]?.actions ?? [], ['taps', i], lineAt)];
    }),
    'Un escenario se edita con scenario_edit, y sus pasos con animation_edit y scenario. Un toque, con tap_edit, o con animation_edit, tap y step 0.',
  ];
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

/** The actions of the steps, of the scenarios and of the taps that use an element of a diagram, as it is written. */
export function actionsOn(diagram: JsonObject, element: JsonObject, format = diagram.format): string[] {
  const pieces = pieceIndex(diagram, format);
  return stepGroups(diagram).flatMap(({ kind, owner, steps }) =>
    steps.flatMap(({ step, path: place }) => {
      const at = kind === 'tap' ? `al tocar ${String(owner.on)}` : `${kind === 'scenario' ? `escenario ${String(owner.id)}, ` : ''}paso ${place.at(-1)}`;
      return walkJsonActions(step).flatMap(({ action, path }) =>
        isAction(action) && targetsOf(action).some((on) => pieces.of(on)?.element === element) ? [`- ${at} [${path.join(', ')}] ${actionText(action)}`] : [],
      );
    }),
  );
}
