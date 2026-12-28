import { z } from 'zod';
import { CLASS_RELATION_LOOK, attachedOwner, edgeObjects, findNode, graphKind, isObject, patchAt, placedIds, stepsOf, withSteps, type Box, type JsonObject } from '../model/index.js';
import { objects, str } from 'oak-format/engine/model/parts/common.js';
import { partKind, partRef } from '../model/parts/index.js';
import { holdsSomething } from 'oak-format/engine/model/scene/edit.js';
import { autoSequence } from 'oak-format/engine/motion/sequence.js';
import { buildTimeline } from 'oak-format/engine/motion/timeline.js';
import { ActionsSchema, AnimateSchema, AnimateStepSchema, type AnimateStep, type MotionBox, type MotionGraph } from 'oak-format/engine/motion/types.js';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import { commandsTexts } from '../i18n/commands.js';
import { sceneTexts } from 'oak-format/engine/i18n/scene.js';
import { JsonObjectSchema } from './schemas.js';
import { ACTIONS_HELP, ACTION_EDITS, ACTION_EDITS_HELP, ActionEditSchemas, ActionEditShape, ToPath, Where, editActions } from './actions.js';
import { isRefusal, resolveRef, type Refusal } from './refs.js';
import { defineCommand, edited, refuse, type Command, type CommandCtx, type CommandResult } from './types.js';
import { spliced, withList } from './lists.js';
import { newStepProblem } from './wrongs.js';

const ANIMATION_ACTIONS = ['set', 'auto', 'add_step', 'update_step', 'move_step', 'remove_step', 'clear', ...ACTION_EDITS] as const;

const { preset: Preset, durationMs: Duration, loop: Loop } = AnimateSchema.shape;
const { label: Label, holdMs: Hold } = AnimateStepSchema.shape;
const Ids = z.array(z.string().min(1)).describe('Elementos del paso (id, o ruta JSON de una parte sin id). Los extremos de edges entran solos.');
const Edges = z
  .array(z.object({ from: z.string().min(1), to: z.string().min(1) }))
  .describe('Conexiones del paso; sin edges, toma las que unen lo que ya se mostró.');
const ACTIONS_OF_STEP = 'Acciones del paso, en vez de las que tenga: las mismas que toma add_action en do.';
const StepIndex = z.number().int().min(0).describe('Posición del paso, contando desde 0.');

const SetFields = {
  preset: Preset.nullable().describe('null lo quita: con acciones queda scene.'),
  durationMs: Duration.nullable().describe('Duración total en ms. null la quita.'),
  loop: Loop.nullable().describe('true repite, false la reproduce una vez. null lo quita (se repite).'),
};
const ClearScope = z.enum(['steps', 'all']).describe('steps (default) vuelve al orden automático; all quita toda la animación.');

/** Arguments of `animation_edit`: every index counts from 0. */
export const AnimationArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('set'), ...Where, ...SetFields }),
    z.object({ action: z.literal('auto'), ...Where }),
    z.object({ action: z.literal('add_step'), ...Where, ids: Ids.optional(), edges: Edges.optional(), label: Label, holdMs: Hold, actions: ActionsSchema.optional(), at: StepIndex.optional() }),
    z.object({ action: z.literal('update_step'), ...Where, at: StepIndex, ids: Ids.optional(), edges: Edges.nullable().optional(), label: Label.nullable(), holdMs: Hold.nullable(), actions: ActionsSchema.nullable().optional() }),
    z.object({ action: z.literal('move_step'), ...Where, from: StepIndex, to: StepIndex }),
    z.object({ action: z.literal('remove_step'), ...Where, at: StepIndex }),
    z.object({ action: z.literal('clear'), ...Where, scope: ClearScope.optional() }),
    ...ActionEditSchemas,
  ],
  { error: () => animationTexts().command.badAction(ANIMATION_ACTIONS.join(', ')) },
);
export type AnimationArgs = z.output<typeof AnimationArgsSchema>;
type ArgsOf<A extends AnimationArgs['action']> = Extract<AnimationArgs, { action: A }>;

const AnimationMcpShape = {
  action: z.enum(ANIMATION_ACTIONS).describe('Acción a realizar sobre la animación.'),
  ...Where,
  ...SetFields,
  ids: Ids.optional(),
  edges: Edges.nullable().optional(),
  label: Label.nullable().describe('Texto del paso. null lo quita (update_step).'),
  holdMs: Hold.nullable().describe('Cuánto dura el paso en ms. null lo quita (update_step).'),
  actions: z.array(JsonObjectSchema).nullable().optional().describe(`${ACTIONS_OF_STEP} null las quita (update_step).`),
  at: StepIndex.optional(),
  from: StepIndex.optional().describe('Paso que se mueve, contando desde 0.'),
  to: z.union([StepIndex, ToPath]).optional().describe('Dónde queda, contando desde 0: el número del paso (move_step) o el lugar de la acción (move_action), contado sin ella.'),
  scope: ClearScope.optional(),
  ...ActionEditShape,
};

const DESCRIPTION =
  'Edita la animación del diagrama (el bloque animate) como el editor; cada llamada es un solo paso deshacible. Los pasos se cuentan desde 0. Sin pasos se sigue el orden de las conexiones. Un paso tiene elementos, un texto o acciones. ' +
  ACTIONS_HELP +
  'Qué se puede hacer (campo action): ' +
  'set {preset?, durationMs?, loop?}: preset es scene (solo se mueven las acciones), build (se arma), walkthrough (recorrido) o pulse (las conexiones laten, sin acciones); null quita el campo. ' +
  'auto: escribe el orden automático como pasos y reemplaza los que haya. ' +
  'add_step {ids?, edges?, label?, holdMs?, actions?, at?}: agrega un paso (al final si no hay at). ' +
  'update_step {at, ids?, edges?, label?, holdMs?, actions?}: cambia solo lo indicado; null quita. ' +
  'move_step {from, to}: lo mueve. ' +
  'remove_step {at}. ' +
  'clear {scope?}: quita los pasos (steps, default) o toda la animación (all). ' +
  ACTION_EDITS_HELP +
  'Con scenario se editan los pasos de ese escenario, y con tap las acciones de ese toque (step: 0). ' +
  'El movimiento continuo (motion, speed, carry) se cambia con style.';

const NO_BOX: MotionBox = { x: 0, y: 0, width: 0, height: 0 };

/** Parts drawn inside another one: they come and go with it, so they have no step of their own. */
function drawnInside(kind: string | undefined, path: string, all: readonly string[]): boolean {
  if (kind === 'chart' || kind === 'wireframe') return all.some((other) => path.startsWith(`${other}.`));
  return kind === 'sequence' && /(^|\.)else\.\d+$/.test(path);
}

/** An inheritance is drawn from the parent, so its order starts there too. */
const drawnBackwards = (doc: JsonObject, edge: JsonObject): boolean =>
  graphKind(doc) === 'class' && Object.entries(CLASS_RELATION_LOOK).some(([kind, look]) => look.reversed && kind === edge.kind);

/** The elements that a step can show, by the name the steps use, with the boxes of the drawing. */
function motionScene(doc: JsonObject, boxes: Record<string, Box>): MotionGraph {
  const drawn = Object.keys(boxes);
  const box = (key: string): MotionBox => {
    const b = boxes[key];
    return b ? { x: b.x, y: b.y, width: b.w, height: b.h } : NO_BOX;
  };
  if (graphKind(doc) === undefined) {
    const kind = partKind(doc);
    const paths = drawn.filter((path) => !drawnInside(kind, path, drawn));
    return { nodes: paths.map((path) => ({ key: stepName(doc, path), box: box(path) })), edges: [], width: 0, height: 0 };
  }
  const rank = new Map(drawn.map((id, i) => [id, i]));
  const ids = placedIds(doc)
    .filter((id) => findNode(doc, id) !== undefined || attachedOwner(doc, id) !== undefined)
    .sort((a, b) => (rank.get(a) ?? drawn.length) - (rank.get(b) ?? drawn.length));
  const edges = edgeObjects(doc).map((e, index) => {
    const [from, to] = drawnBackwards(doc, e) ? [e.to, e.from] : [e.from, e.to];
    return { index, from: str(from), to: str(to), both: e.kind === 'both' };
  });
  return { nodes: ids.map((key) => ({ key, box: box(key) })), edges, width: 0, height: 0 };
}

/** Tasks and participants are drawn with their id; any other part answers to its path. */
const stepName = (doc: JsonObject, path: string): string => {
  const kind = partKind(doc);
  return kind === 'gantt' || kind === 'sequence' ? partRef(doc, path) : path;
};

function resolveElement(doc: JsonObject, scene: MotionGraph, ref: string): string | Refusal {
  const known = new Set(scene.nodes.map((n) => n.key));
  if (known.has(ref)) return ref;
  const target = resolveRef(doc, ref);
  if (isRefusal(target)) return target;
  const name = target.kind === 'part' ? stepName(doc, target.path) : target.kind === 'node' || target.kind === 'note' ? target.id : undefined;
  return name !== undefined && known.has(name) ? name : { refused: animationTexts().command.notAnimated(ref) };
}

type Edge = NonNullable<AnimateStep['edges']>[number];

const joins = (scene: MotionGraph, { from, to }: Edge): boolean => scene.edges.some((e) => (e.from === from && e.to === to) || (e.from === to && e.to === from));

/** The elements of a step with the ends of its connections after the rest, as .oak writes them. */
function elementsOf(doc: JsonObject, scene: MotionGraph, refs: readonly string[], edges: readonly Edge[]): { ids: string[]; edges?: Edge[] } | Refusal {
  const cut = edges.find((e) => !joins(scene, e));
  if (cut) return { refused: commandsTexts().refs.noConnection(cut.from, cut.to) };
  const ends = new Set(edges.flatMap((e) => [e.from, e.to]));
  const ids: string[] = [];
  for (const ref of refs) {
    if (ends.has(ref)) continue;
    const id = resolveElement(doc, scene, ref);
    if (isRefusal(id)) return id;
    if (!ends.has(id)) ids.push(id);
  }
  return { ids: [...new Set([...ids, ...ends])], ...(edges.length > 0 ? { edges: edges.map(({ from, to }) => ({ from, to })) } : {}) };
}

const toStep = (step: AnimateStep): JsonObject => ({
  ...(step.ids && step.ids.length > 0 ? { ids: [...step.ids] } : {}),
  ...(step.edges ? { edges: step.edges.map(({ from, to }) => ({ from, to })) } : {}),
  ...(step.label ? { label: step.label } : {}),
  ...(step.holdMs === undefined ? {} : { holdMs: step.holdMs }),
  ...(step.actions && step.actions.length > 0 ? { actions: step.actions } : {}),
});


const refused = (reason: string): CommandResult => refuse(`animation_edit: ${reason}`);

function setEdit(doc: JsonObject, { action: _action, ...fields }: ArgsOf<'set'>): CommandResult {
  const t = animationTexts().command;
  const given = Object.entries(fields).filter(([, value]) => value !== undefined);
  if (given.length === 0) return refused(t.needsSetting);
  const patch = Object.fromEntries(given.map(([key, value]) => [key, value ?? undefined]));
  const next = patchAt(isObject(doc.animate) ? doc : { ...doc, animate: {} }, 'animate', patch);
  const summary = t.changed(given.map(([key, value]) => `${key} ${value ?? '-'}`).join(', '));
  return edited(doc, withSteps(next, stepsOf(next)), [], summary);
}

/** One step per element. Its connections are left out when the step would take the same ones by itself, so they follow the elements if the steps change places. */
function autoSteps(scene: MotionGraph): AnimateStep[] {
  const auto = autoSequence(scene);
  const taken = buildTimeline(scene, { steps: auto.map((s) => ({ ids: s.nodes })) }, 'walkthrough').steps;
  return auto.map((s, i) => {
    const same = s.edges.every((index) => taken[i]?.edges.includes(index));
    const edges = same ? [] : s.edges.flatMap((index) => scene.edges.filter((e) => e.index === index).map((e) => ({ from: e.from ?? '', to: e.to ?? '' })));
    return { ids: s.nodes, ...(edges.length > 0 ? { edges } : {}) };
  });
}

function autoEdit(doc: JsonObject, scene: MotionGraph): CommandResult {
  const t = animationTexts().command;
  if (scene.nodes.length === 0) return refused(t.nothingDrawn);
  const steps = autoSteps(scene).map(toStep);
  return edited(doc, withSteps(doc, steps), scene.nodes.map((n) => n.key), t.ordered(steps.length));
}

function addEdit(doc: JsonObject, scene: MotionGraph, args: ArgsOf<'add_step'>): CommandResult {
  const t = animationTexts().command;
  const steps = stepsOf(doc);
  const at = args.at ?? steps.length;
  if (at > steps.length) return refused(t.noPlace(at, steps.length));
  const elements = elementsOf(doc, scene, args.ids ?? [], args.edges ?? []);
  if (isRefusal(elements)) return refused(elements.refused);
  const step = toStep({ ...elements, label: args.label, holdMs: args.holdMs, actions: args.actions });
  if (!holdsSomething(step)) return refused(sceneTexts().emptyStep);
  return edited(doc, withSteps(doc, spliced(steps, at, 0, step)), elements.ids, t.added(at, elements.ids.join(', ') || str(step.label)));
}

function updateEdit(doc: JsonObject, scene: MotionGraph, args: ArgsOf<'update_step'>): CommandResult {
  const t = animationTexts().command;
  const steps = stepsOf(doc);
  const old = AnimateStepSchema.safeParse(steps[args.at]);
  if (!old.success) return refused(t.noStep(args.at, steps.length));
  const { ids, edges, label, holdMs, actions } = args;
  if ([ids, edges, label, holdMs, actions].every((field) => field === undefined)) return refused(t.needsStepField);
  const step = { ...old.data };
  if (ids !== undefined || edges !== undefined) {
    const lines = edges === undefined ? (step.edges ?? []).filter((e) => joins(scene, e)) : (edges ?? []);
    const elements = elementsOf(doc, scene, ids ?? [], lines);
    if (isRefusal(elements)) return refused(elements.refused);
    const kept = ids === undefined ? (step.ids ?? []).filter((id) => !elements.ids.includes(id)) : [];
    step.ids = [...kept, ...elements.ids];
    step.edges = elements.edges;
  }
  if (label !== undefined) step.label = label ?? undefined;
  if (holdMs !== undefined) step.holdMs = holdMs ?? undefined;
  if (actions !== undefined) step.actions = actions ?? undefined;
  const next = toStep(step);
  if (!holdsSomething(next)) return refused(sceneTexts().emptyStep);
  return edited(doc, withSteps(doc, spliced(steps, args.at, 1, next)), step.ids ?? [], t.updated(args.at));
}

function moveEdit(doc: JsonObject, { from, to }: ArgsOf<'move_step'>): CommandResult {
  const t = animationTexts().command;
  const steps = stepsOf(doc);
  const step = steps[from];
  if (!step) return refused(t.noStep(from, steps.length));
  if (to >= steps.length) return refused(t.noStep(to, steps.length));
  return edited(doc, withSteps(doc, spliced(spliced(steps, from, 1), to, 0, step)), [], t.moved(from, to));
}

function removeEdit(doc: JsonObject, { at }: ArgsOf<'remove_step'>): CommandResult {
  const t = animationTexts().command;
  const steps = stepsOf(doc);
  if (!steps[at]) return refused(t.noStep(at, steps.length));
  return edited(doc, withSteps(doc, spliced(steps, at, 1)), [], t.removed(at));
}

function clearEdit(doc: JsonObject, { scope }: ArgsOf<'clear'>): CommandResult {
  const t = animationTexts().command;
  if (scope !== 'all') return edited(doc, withSteps(doc, []), [], t.clearedSteps);
  const { animate: _animate, ...rest } = doc;
  return edited(doc, rest, [], t.clearedAll);
}

/** Runs an edit on the steps of a scenario, or on the only one of a tap, as if they were those of the animation. */
function editPlace(doc: JsonObject, args: AnimationArgs, edit: (view: JsonObject) => CommandResult): CommandResult {
  const { scenario, tap } = args;
  const t = commandsTexts();
  if (scenario === undefined && tap === undefined) return edit(doc);
  if (scenario !== undefined && tap !== undefined) return refused(t.scenarios.onePlace);
  const isTap = tap !== undefined;
  const onlyActions = ACTION_EDITS.some((name) => name === args.action);
  if (args.action === 'set' || (args.action === 'clear' && args.scope === 'all') || (isTap && !onlyActions)) return refused(t.scenarios.notThere(args.action));
  const [key, field, name] = isTap ? (['taps', 'on', tap] as const) : (['scenarios', 'id', scenario] as const);
  const list = Array.isArray(doc[key]) ? doc[key] : [];
  const at = list.findIndex((item) => isObject(item) && item[field] === name);
  const owner = list[at];
  if (!isObject(owner)) return refused(isTap ? t.taps.none(tap) : t.scenarios.none(scenario ?? ''));
  const { animate: _animate, ...rest } = doc;
  const result = edit(withSteps(rest, isTap ? [{ actions: objects(owner.actions) }] : objects(owner.steps)));
  if (!result.doc) return result;
  const steps = stepsOf(result.doc);
  const left: JsonObject[] = isTap ? steps.map(({ actions }) => ({ ...owner, actions: actions ?? [] })) : [{ ...owner, steps }];
  return { ...result, doc: withList(doc, key, spliced(list, at, 1, ...left)), summary: `${result.summary} (${isTap ? t.taps.place(tap) : t.scenarios.place(scenario ?? '')})` };
}

function editAnimation(doc: JsonObject, args: AnimationArgs, { boxes }: CommandCtx): CommandResult {
  switch (args.action) {
    case 'set':
      return setEdit(doc, args);
    case 'auto':
      return autoEdit(doc, motionScene(doc, boxes));
    case 'add_step':
      return addEdit(doc, motionScene(doc, boxes), args);
    case 'update_step':
      return updateEdit(doc, motionScene(doc, boxes), args);
    case 'move_step':
      return moveEdit(doc, args);
    case 'remove_step':
      return removeEdit(doc, args);
    case 'clear':
      return clearEdit(doc, args);
    default: {
      const result = editActions(doc, args);
      return isRefusal(result) ? refused(result.refused) : result;
    }
  }
}

export const animationEditCommand = defineCommand({
  name: 'animation_edit',
  title: 'Editar animación',
  description: DESCRIPTION,
  args: AnimationArgsSchema,
  toolShape: AnimationMcpShape,
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, args, ctx) {
    const result = editPlace(doc, args, (view) => editAnimation(view, args, ctx));
    const wrong = result.doc && newStepProblem(doc, result.doc, ctx.shared);
    return wrong === undefined ? result : refused(wrong);
  },
});

export const ANIMATION_COMMANDS: readonly Command[] = [animationEditCommand];
