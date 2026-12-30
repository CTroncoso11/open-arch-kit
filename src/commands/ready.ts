import { z } from 'zod';
import { docKind, isObject, stepsOf, withSteps, type Box, type Json, type JsonObject } from '../model/index.js';
import { ACTIONS_MAX } from 'oak-format/engine/model/limits.js';
import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import { scenarioProblems } from 'oak-format/engine/model/data/scenario-rules.js';
import { DATA_LIMITS } from 'oak-format/engine/model/data/types.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { isLookName } from 'oak-format/engine/model/look/rules.js';
import {
  CHAIN_EFFECTS,
  READY_CASES,
  READY_ENDPOINTS,
  READY_MOTIONS,
  READY_SCENES,
  buildResult,
  chain,
  endpointSteps,
  isMissing,
  playAction,
  suggestRoles,
  type ChainOrder,
  type ReadyBuild,
  type ReadyDrawing,
  type ReadyEndpointId,
  type ReadyResult,
  type ReadyRoleSpec,
  type ReadyRoles,
  type ReadySpec,
} from '../model/scene/ready/index.js';
import type { Action, ActionTarget } from 'oak-format/engine/model/scene/data.js';
import { actionListProblems, stepsProblems } from 'oak-format/engine/model/scene/rules.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { readyTexts, readyTextsFor, type ReadyTexts } from '../i18n/ready.js';
import { definitionsSeen } from './definitions.js';
import { edgeKey, isRefusal, type Refusal } from './refs.js';
import { defineCommand, edited, refuse, type Command, type CommandCtx, type CommandResult } from './types.js';
import { newProblem } from './wrongs.js';

/* Puts a ready animation, scene, chain, technical case or endpoint call on the diagram, with the definitions it needs. */

const KINDS = ['motion', 'scene', 'chain', 'case', 'endpoint'] as const;
const MODES = ['append', 'replace', 'scenario'] as const;
const ORDERS = ['flechas', 'arriba', 'izquierda', 'centro'] as const satisfies readonly ChainOrder[];
const ENDPOINT_IDS = ['listar', 'crear', 'ver', 'borrar'] as const satisfies readonly ReadyEndpointId[];
const CHAIN_GAP_MS = 250;

const ReadyArgsSchema = z.object({
  kind: z.enum(KINDS).describe('motion (animación), scene (escena), chain (cadena), case (caso técnico) o endpoint (llamada a una API).'),
  id: z
    .string()
    .optional()
    .describe(
      `Cuál: motion: ${Object.keys(READY_MOTIONS).join(', ')}; scene: ${READY_SCENES.map((s) => s.id).join(', ')}; case: ${READY_CASES.map((s) => s.id).join(', ')}; endpoint: ${ENDPOINT_IDS.join(', ')}. chain no lleva.`,
    ),
  roles: z
    .record(z.string(), z.string())
    .optional()
    .describe(
      `Qué pieza hace cada papel, por id. ${[...READY_SCENES, ...READY_CASES].map((s) => `${s.id}: ${s.roles.map((r) => r.id).join(', ')}`).join('; ')}; endpoint: client, api, base, pay. Los que falten se adivinan.`,
    ),
  ids: z.array(z.string()).optional().describe('motion: las piezas (o conexiones "a->b") que se animan. chain: solo estas cajas.'),
  knob: z.number().optional().describe('case: cuántas veces (reintentos, fallas, llamadas).'),
  effect: z.enum(CHAIN_EFFECTS).optional().describe('chain: el efecto de cada caja.'),
  order: z.enum(ORDERS).optional().describe('chain: en qué orden.'),
  gapMs: z.number().min(0).optional().describe('chain: espera entre una caja y la siguiente.'),
  answer: z.number().int().optional().describe('endpoint: el código que responde.'),
  row: z.boolean().optional().describe('endpoint: apunta a la fila de la caja (api.crear).'),
  times: z.number().int().min(1).optional().describe('motion: repeticiones.'),
  mode: z.enum(MODES).optional().describe('append (default): agrega los pasos a la animación; replace: la reemplaza; scenario: crea un caso aparte.'),
  scenario: z.string().optional().describe('mode scenario: id del caso.'),
  title: z.string().optional().describe('mode scenario: título del caso.'),
  connect: z.boolean().optional().describe('true agrega las conexiones que falten.'),
});
type ReadyArgs = z.output<typeof ReadyArgsSchema>;

/** The boxes and free shapes of the diagram, where the canvas has them; without boxes, in the order of the file. */
export function drawingOf(doc: JsonObject, boxes: Readonly<Record<string, Box>>, only?: readonly string[]): ReadyDrawing {
  const elements = lookElements(doc);
  const found = elements.flatMap(({ role, element }) => (role === 'node' || role === 'shape' ? (typeof element.id === 'string' ? [{ id: element.id, element }] : []) : []));
  const placed = found.every(({ id }) => Object.hasOwn(boxes, id));
  const pieces = found
    .map(({ id, element }, i) => {
      const box = placed ? boxes[id] : undefined;
      const title = typeof element.label === 'string' ? element.label : typeof element.title === 'string' ? element.title : id;
      return { id, title, x: box?.x ?? i, y: box?.y ?? i };
    })
    .filter(({ id }) => only === undefined || only.includes(id));
  const known = new Set(pieces.map((piece) => piece.id));
  /* A connection to a row of a box (`api.crear`) is one to the box. */
  const boxOf = (end: string): string => (known.has(end) ? end : boxOfRow(end));
  const links = elements.flatMap(({ role, element: { from, to } }) => {
    if ((role !== 'edge' && role !== 'relation') || typeof from !== 'string' || typeof to !== 'string') return [];
    const link = { from: boxOf(from), to: boxOf(to) };
    return known.has(link.from) && known.has(link.to) ? [link] : [];
  });
  return { pieces, links };
}

export const refused = (reason: string): Refusal => ({ refused: reason });

/** The roles that were given, and a guess for the rest. */
function rolesFor(drawing: ReadyDrawing, spec: ReadyRoleSpec, given: ReadyRoles = {}): ReadyRoles | Refusal {
  const t = readyTexts().command;
  const unknownRole = Object.keys(given).find((role) => !spec.roles.some(({ id }) => id === role));
  if (unknownRole !== undefined) return refused(t.noRole(unknownRole, spec.roles.map(({ id }) => id).join(', ')));
  const unknownPiece = Object.values(given).find((piece) => !drawing.pieces.some(({ id }) => id === piece));
  if (unknownPiece !== undefined) return refused(t.noPiece(unknownPiece));
  const taken = new Set(Object.values(given));
  const open = spec.roles.filter(({ id }) => !Object.hasOwn(given, id));
  const guessed = suggestRoles({ ...drawing, pieces: drawing.pieces.filter(({ id }) => !taken.has(id)) }, { id: spec.id, roles: open.filter((role) => !role.optional) });
  return { ...guessed, ...given };
}

interface Built {
  build: (drawing: ReadyDrawing) => ReadyBuild;
  /** A connection that the diagram needs to have by itself: the one to the row of a box. */
  direct?: { from: string; to: string };
  roles: ReadyRoles;
  label: string;
}

function specBuild(drawing: ReadyDrawing, list: readonly ReadySpec[], args: ReadyArgs, names: Readonly<Record<string, { name: string }>>, texts: ReadyTexts): Built | Refusal {
  const spec = list.find(({ id }) => id === args.id);
  if (!spec) return refused(readyTexts().command.noReady(args.id ?? '', list.map(({ id }) => id).join(', ')));
  const roles = rolesFor(drawing, spec, args.roles);
  if (isRefusal(roles)) return roles;
  return { roles, label: names[spec.id]?.name ?? spec.id, build: (now) => spec.build(now, roles, args.knob, texts) };
}

function motionBuild(doc: JsonObject, args: ReadyArgs, texts: ReadyTexts): Built | Refusal {
  const t = readyTexts().command;
  const name = args.id ?? '';
  const ready = Object.hasOwn(READY_MOTIONS, name) ? READY_MOTIONS[name] : undefined;
  if (!ready) return refused(t.noReady(name, Object.keys(READY_MOTIONS).join(', ')));
  const refs = args.ids ?? (args.roles?.on === undefined ? [] : [args.roles.on]);
  if (refs.length === 0) return refused(t.needsPiece);
  if (refs.length > ACTIONS_MAX) return refused(t.tooMany(ACTIONS_MAX));
  const pieces = pieceIndex(doc, 3);
  const targets: ActionTarget[] = [];
  for (const ref of refs) {
    const [from, to] = ref.split('->').map((end) => end.trim());
    const target: ActionTarget = from !== undefined && to !== undefined && !pieces.piece(ref) ? { from, to } : ref;
    if (!pieces.of(target)) return refused(t.noPiece(ref));
    if (typeof target !== 'string' && ready.suits === 'box') return refused(t.onlyBoxes(name));
    targets.push(target);
  }
  const names = texts.motions;
  const label = Object.entries(names).find(([id]) => id === name)?.[1].name ?? name;
  const actions: Action[] = targets.map((on) => playAction(name, on, args.times === undefined ? {} : { times: args.times }));
  return { roles: {}, label, build: () => buildResult([{ label, actions }]) };
}

/** `texts`: those of what stays written in the diagram. */
function builderFor(doc: JsonObject, drawing: ReadyDrawing, args: ReadyArgs, texts: ReadyTexts): Built | Refusal {
  const t = readyTexts().command;
  switch (args.kind) {
    case 'motion':
      return motionBuild(doc, args, texts);
    case 'scene':
      return specBuild(drawing, READY_SCENES, args, texts.scenes, texts);
    case 'case':
      return specBuild(drawing, READY_CASES, args, texts.cases, texts);
    case 'chain':
      return {
        roles: {},
        label: texts.command.chain,
        build: (now) => chain(now, { effect: args.effect ?? 'rebote', order: args.order ?? 'flechas', gapMs: args.gapMs ?? CHAIN_GAP_MS }, texts),
      };
    case 'endpoint': {
      const id = ENDPOINT_IDS.find((known) => known === args.id);
      if (!id) return refused(t.noReady(args.id ?? '', ENDPOINT_IDS.join(', ')));
      const roles = rolesFor(drawing, { id: 'endpoint', roles: [{ id: 'client' }, { id: 'api' }, { id: 'base' }, { id: 'pay' }] }, args.roles);
      if (isRefusal(roles)) return roles;
      const { method, path, ok } = READY_ENDPOINTS[id];
      const direct = args.row === true && roles.client !== undefined && roles.api !== undefined ? { direct: { from: roles.client, to: `${roles.api}.${id}` } } : {};
      return { ...direct, roles, label: `${method} ${path}`, build: (now) => endpointSteps(now, roles, id, args.answer ?? ok, args.row === true, texts) };
    }
  }
}

/** The text of a value with its keys in order, to tell two definitions apart. */
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value) ?? '';
  return `{${Object.entries(value)
    .filter(([, inside]) => inside !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, inside]) => `${JSON.stringify(key)}:${canonical(inside)}`)
    .join(',')}}`;
};

interface Placed {
  /** The name each ready definition has in this file. */
  names: ReadonlyMap<string, string>;
  added: [string, Json][];
}

/** A name that is there with the same content is reused; with another content, the new one gets -2, -3… */
function placeNames(wanted: Readonly<Record<string, Json>>, seen: Readonly<Record<string, unknown>>, own: JsonObject): Placed {
  const known = new Map<string, unknown>([...Object.entries(own), ...Object.entries(seen)]);
  const names = new Map<string, string>();
  const added: [string, Json][] = [];
  for (const [name, definition] of Object.entries(wanted)) {
    let chosen = name;
    for (let n = 2; known.has(chosen) && canonical(known.get(chosen)) !== canonical(definition); n++) chosen = `${name}-${n}`;
    if (!known.has(chosen)) {
      added.push([chosen, definition]);
      known.set(chosen, definition);
    }
    names.set(name, chosen);
  }
  return { names, added };
}

function renamed(actions: readonly Action[], packets: ReadonlyMap<string, string>, motions: ReadonlyMap<string, string>): Action[] {
  return actions.map((action): Action => {
    const then = action.then ? { then: renamed(action.then, packets, motions) } : {};
    if (action.do === 'send') return { ...action, packet: packets.get(action.packet) ?? action.packet, ...then };
    if (action.do === 'play') return { ...action, motion: motions.get(action.motion) ?? action.motion, ...then };
    return { ...action, ...then };
  });
}

/** A step as the file writes it: without the fields that say nothing. */
const plain = (step: AnimateStep): JsonObject => JSON.parse(JSON.stringify(step)) as JsonObject;

const addTo = (doc: JsonObject, key: 'motions' | 'packets', added: readonly [string, Json][]): JsonObject =>
  added.length === 0 ? doc : { ...doc, [key]: Object.fromEntries([...Object.entries(isObject(doc[key]) ? doc[key] : {}), ...added]) };

interface Written {
  doc: JsonObject;
  added: string[];
}

/** The ready packets that carry a word, with that of these texts. */
function worded(packets: ReadyResult['packets'], words: ReadyTexts['packets']): ReadyResult['packets'] {
  return Object.fromEntries(
    Object.entries(packets).map(([name, packet]) => {
      const label = Object.entries(words).find(([id]) => id === name)?.[1];
      return [name, label === undefined ? packet : { ...packet, label }];
    }),
  );
}

function written(doc: JsonObject, built: ReadyResult, args: ReadyArgs, label: string, ctx: CommandCtx): Written | Refusal {
  const t = readyTexts().command;
  const seen = definitionsSeen(doc, ctx.shared);
  const ownOf = (key: 'motions' | 'packets'): JsonObject => (isObject(doc[key]) ? doc[key] : {});
  const motions = placeNames(built.motions, seen.motions ?? {}, ownOf('motions'));
  const packets = placeNames(worded(built.packets, readyTextsFor(doc.lang).packets), seen.packets ?? {}, ownOf('packets'));
  const steps = built.steps.map((step) => plain(step.actions ? { ...step, actions: renamed(step.actions, packets.names, motions.names) } : step));
  let made: JsonObject | undefined;
  let next = addTo(addTo(doc, 'motions', motions.added), 'packets', packets.added);
  const added = [
    ...(motions.added.length > 0 ? [t.motions(motions.added.map(([name]) => name).join(', '))] : []),
    ...(packets.added.length > 0 ? [t.packets(packets.added.map(([name]) => name).join(', '))] : []),
  ];
  const mode = args.mode ?? 'append';
  if (mode === 'scenario') {
    const scenarios = Array.isArray(next.scenarios) ? next.scenarios : [];
    if (scenarios.length >= DATA_LIMITS.scenarios) return refused(t.tooManyScenarios(DATA_LIMITS.scenarios));
    const taken = new Set(scenarios.map((s) => (isObject(s) ? s.id : undefined)));
    const base = args.scenario ?? (args.id ?? args.kind).toLowerCase();
    if (!isLookName(base)) return refused(t.badName(base));
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    made = { id, title: args.title ?? label, steps };
    next = { ...next, scenarios: [...scenarios, made] };
    added.push(t.scenario(id, steps.length));
  } else {
    const old = stepsOf(next);
    next = withSteps(next, mode === 'replace' ? steps : [...old, ...steps]);
    /* The pulse preset takes no actions. */
    if (isObject(next.animate) && next.animate.preset === 'pulse') next = { ...next, animate: { ...next.animate, preset: 'scene' } };
    added.push(mode === 'replace' ? t.replaced(steps.length) : t.appended(steps.length));
  }
  const problem = built.steps.flatMap((step) => (step.actions === undefined ? [] : actionListProblems(step.actions)))[0] ?? (made === undefined ? stepsProblems(stepsOf(next)) : scenarioProblems(made))[0];
  return problem === undefined ? { doc: next, added } : refused(problem.message);
}

function applyReady(doc: JsonObject, args: ReadyArgs, ctx: CommandCtx): CommandResult | Refusal {
  const t = readyTexts().command;
  if (docKind(doc) === undefined) return refused(t.noDiagram);
  const only = args.kind === 'chain' ? args.ids : undefined;
  let drawing = drawingOf(doc, ctx.boxes, only);
  if (drawing.pieces.length === 0) return refused(t.nothingDrawn);
  const builder = builderFor(doc, drawing, args, readyTextsFor(doc.lang));
  if (isRefusal(builder)) return builder;
  let next = doc;
  const lacking = (now: JsonObject, shape: ReadyDrawing): ReadyBuild => {
    const made = builder.build(shape);
    const { direct } = builder;
    if (!direct || pieceIndex(now, 3).edge(direct.from, direct.to)) return made;
    if (isMissing(made)) return { missing: [...made.missing, direct] };
    return made.steps.length === 0 ? made : { missing: [direct] };
  };
  let result = lacking(doc, drawing);
  const links: string[] = [];
  if (isMissing(result)) {
    const list = result.missing.map(({ from, to }) => `${from} -> ${to}`).join(', ');
    const kind = docKind(doc);
    if (!args.connect || (kind !== 'architecture' && kind !== 'flow')) return refused(t.missing(list));
    const key = edgeKey(doc);
    const old = Array.isArray(doc[key]) ? doc[key] : [];
    next = { ...doc, [key]: [...old, ...result.missing.map(({ from, to }) => ({ from, to }))] };
    links.push(t.links(list));
    drawing = drawingOf(next, ctx.boxes, only);
    result = lacking(next, drawing);
    if (isMissing(result)) return refused(t.missing(result.missing.map(({ from, to }) => `${from} -> ${to}`).join(', ')));
  }
  if (result.steps.length === 0) return refused(t.needsRoles(Object.entries(builder.roles).map(([role, piece]) => `${role}: ${piece}`).join(', ')));
  const made = written(next, result, args, builder.label, ctx);
  if (isRefusal(made)) return made;
  const wrong = newProblem(doc, made.doc, ctx.shared);
  if (wrong !== undefined) return refused(wrong);
  const roles = Object.entries(builder.roles).map(([role, piece]) => `${role}: ${piece}`);
  const summary = t.applied(builder.label, [...links, ...made.added].join('; '));
  const touched = [...new Set(Object.values(builder.roles))];
  const out = edited(doc, made.doc, touched, summary);
  return roles.length > 0 ? { ...out, detail: t.roles(roles.join(', ')) } : out;
}

const DESCRIPTION =
  'Pone en el diagrama una pieza lista, con las definiciones que necesita, en un solo paso deshacible. ' +
  'kind motion {id, ids}: una animación en esas piezas. kind scene {id, roles?}: una escena (se cae un servidor, pago aprobado, mucho tráfico, versión nueva). ' +
  'kind chain {effect?, order?, gapMs?, ids?}: las cajas se animan una tras otra. kind case {id, roles?, knob?}: un caso técnico (reintentos, cortacircuitos, caché, cola, balanceador, límite). ' +
  'kind endpoint {id, roles?, answer?, row?}: el recorrido de una llamada a la API. ' +
  'mode: append (default), replace o scenario. Si faltan conexiones se niega y las nombra: connect: true las agrega.';

export const readyApplyCommand = defineCommand({
  name: 'ready_apply',
  title: 'Piezas listas',
  description: DESCRIPTION,
  args: ReadyArgsSchema,
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, args, ctx) {
    const result = applyReady(doc, args, ctx);
    return isRefusal(result) ? refuse(`ready_apply: ${result.refused}`) : result;
  },
});

export const READY_COMMANDS: readonly Command[] = [readyApplyCommand];
