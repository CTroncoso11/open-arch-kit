import { useMemo } from 'react';
import { buildTimeline, motionGraph } from 'oak-format/engine/motion/index.js';
import type { AnimateSpec, AnimateStep, MotionPreset, Timeline } from 'oak-format/engine/motion/types.js';
import { compileScene, presetIn, readScene, sceneSourceOf } from 'oak-format/engine/scene/index.js';
import type { Scene, SceneActionTime, SceneInput, SceneSource, SceneStep } from 'oak-format/engine/scene/types.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { expandFour } from 'oak-format/engine/model/four/expand.js';
import { writtenPath } from 'oak-format/engine/model/four/places.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { viewOf } from 'oak-format/engine/model/pages.js';
import { actionKeys, walkActions } from 'oak-format/engine/model/scene/walk.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { resolveLook, resolvedView } from 'oak-format/engine/model/look/resolve.js';
import { useDoc, useFileDoc } from '../../../store/doc';
import { usePreview } from '../../../store/preview';
import { actionAt } from './action-tree';
import { useEditedPlace, withEditedSteps, type EditedPlace } from './edited-case';
import { animateOf } from './step-elements';

/* One round of the open diagram in time: what the panel, the timeline and the cursor read. */

export const FALLBACK_PRESET: MotionPreset = 'walkthrough';

/** What the diagram plays when nobody asks for something else. */
export const presetOf = (spec: AnimateSpec, type?: Json): MotionPreset => presetIn(spec) ?? (type === 'topic' ? 'scene' : FALLBACK_PRESET);

/** What the drawing gives to count the round; `scene` is missing when the diagram has nothing of its own that moves. */
export interface RoundSource {
  graph: ReturnType<typeof motionGraph>;
  /** The type of the diagram. */
  type?: Json;
  scene?: SceneInput;
  /** Only when a step runs an effect: the scene has the actions of the effect in the place of the one that is written. */
  written?: Written;
}

/** A diagram as it is in the file, with the definitions that it sees. */
interface Written {
  diagram: JsonObject;
  shared: Definitions;
}

export type RoundStep = Timeline['steps'][number] & { actions?: SceneStep['actions'] };
/** With what the data of a case look like on the drawing, when it has them. */
export interface Round extends Timeline, Partial<Pick<Scene, 'tags' | 'contents' | 'pieces'>> {
  steps: RoundStep[];
}

/** The document is the raw one that a person is writing: a scene that cannot be read yet leaves the steps without their actions, and its mistakes are shown in the code. */
function orNothing<T>(make: () => T): T | undefined {
  try {
    return make();
  } catch {
    return undefined;
  }
}

/** A case without steps moves nothing, but its data are seen: it is read with a change that changes nothing, and without its step. */
function dataAlone(doc: ResolvedDoc): SceneSource | undefined {
  const { animate } = doc;
  const [name, value] = isObject(animate) && isObject(animate.data) ? (Object.entries(animate.data)[0] ?? []) : [];
  if (!isObject(animate) || name === undefined || value === undefined) return undefined;
  const source = sceneSourceOf({ ...doc, animate: { ...animate, steps: [{ actions: [{ do: 'value', data: name, to: value }] }] } });
  return source && { ...source, animate: { ...source.animate, steps: [] } };
}

function readInput(html: string, doc: ResolvedDoc, preset: MotionPreset): SceneInput | undefined {
  const source = sceneSourceOf(doc) ?? dataAlone(doc);
  return source && readScene(html, source, preset);
}

/** The pulse has no steps in time: they are counted as a walkthrough. */
const timed = (preset: MotionPreset): MotionPreset => (preset === 'pulse' ? FALLBACK_PRESET : preset);

export function writtenOf(file: JsonObject, page: string | undefined, place: EditedPlace | undefined): Written | undefined {
  const view = viewOf(file, page);
  if (!view || view.kind === 'file') return undefined;
  const diagram = withEditedSteps(view.doc, place);
  const runs = (animateOf(diagram.animate).steps ?? []).some(({ actions }) => walkActions(actions).some(({ action }) => action.do === 'run'));
  return runs ? { diagram, shared: definitionsFor(file, page) } : undefined;
}

/** The times of the actions of a step by the action that is written: a `run` goes from the first one of its effect to the last, and what is under it starts there. */
function timesAsWritten(actions: SceneStep['actions'], step: AnimateStep | undefined, placeOf: (path: SceneActionTime['path']) => number[]): SceneActionTime[] {
  const known = new Map<string, SceneActionTime>();
  for (const time of actions) {
    const path = placeOf(time.path);
    const other = known.get(path.join('.'));
    known.set(path.join('.'), { ...time, path, startMs: Math.min(time.startMs, other?.startMs ?? time.startMs), endMs: Math.max(time.endMs, other?.endMs ?? 0) });
  }
  return [...known.values()].map((time) => {
    const above = time.path.slice(0, -1);
    return actionAt(step?.actions, above)?.do === 'run' ? { ...time, startMs: known.get(above.join('.'))?.endMs ?? time.startMs } : time;
  });
}

function compileWritten(scene: SceneInput, { diagram: before, shared }: Written, preset: MotionPreset, change: (spec: AnimateSpec) => AnimateSpec): Round {
  const animate = change(animateOf(before.animate));
  const diagram: JsonObject = { ...before, animate: JSON.parse(JSON.stringify(animate)) };
  const doc = expandFour(diagram, shared);
  const round = compileScene({ ...scene, animate: animateOf(resolveLook(diagram, shared).animate), preset });
  const placeOf = (step: number) => (path: SceneActionTime['path']): number[] =>
    writtenPath(diagram, doc, ['animate', 'steps', step, ...actionKeys(path)]).slice(3).filter((key) => typeof key === 'number');
  return { ...round, steps: round.steps.map((step, i) => ({ ...step, actions: timesAsWritten(step.actions, animate.steps?.[i], placeOf(i)) })) };
}

/** The round of a diagram; `change` is what a gesture would write, to see it before it is written. */
export function roundOf({ graph, type, scene, written }: RoundSource, spec: AnimateSpec, change: (spec: AnimateSpec) => AnimateSpec = (same) => same): Round {
  const preset = timed(presetOf(spec, type));
  return (scene && orNothing(() => (written ? compileWritten(scene, written, preset, change) : compileScene({ ...scene, animate: change(scene.animate), preset })))) ?? buildTimeline(graph, change(spec), preset);
}

/** What `html`, a drawing of `doc`, gives to count its rounds. */
export function roundSourceOf(html: string, graph: RoundSource['graph'], doc: ResolvedDoc | undefined, preset: MotionPreset, written?: Written): RoundSource {
  const scene = doc && orNothing(() => readInput(html, doc, timed(preset)));
  return { graph, ...(doc?.type === undefined ? {} : { type: doc.type }), ...(scene ? { scene } : {}), ...(written ? { written } : {}) };
}

/** The drawing on the canvas, read once to count the round as many times as a gesture needs. */
export function useRoundSource(preset: MotionPreset): RoundSource | undefined {
  const html = usePreview((s) => s.html);
  const file = useFileDoc();
  const page = useDoc((s) => s.page);
  const place = useEditedPlace();
  const doc = useMemo(() => {
    const seen = file && resolvedView(file, page);
    return seen && withEditedSteps(seen, place);
  }, [file, page, place]);
  const written = useMemo(() => file && writtenOf(file, page, place), [file, page, place]);
  const graph = useMemo(() => (html === undefined ? undefined : motionGraph(html)), [html]);
  return useMemo(() => (html === undefined || !graph ? undefined : roundSourceOf(html, graph, doc, preset, written)), [html, graph, doc, preset, written]);
}

/** The time of each action of a step, by its place. */
export const timesOf = (step: RoundStep | undefined): ReadonlyMap<string, SceneActionTime> => new Map((step?.actions ?? []).map((time) => [time.path.join('.'), time]));
