import { z } from 'zod';
import {
  align,
  containerOf,
  distribute,
  dropPositions,
  findLane,
  findShape,
  findZone,
  graphKind,
  GRAPHS,
  groupShapes,
  isLocked,
  isObject,
  lockTest,
  moveNodes,
  moveZones,
  nudge,
  objectAt,
  patchElements,
  put,
  pinAll,
  placedIds,
  reparentNodes,
  reparentZone,
  selectionOfParts,
  shapesOf,
  shiftShapes,
  ungroupShapes,
  unlocked,
  unwrapZones,
  wrapInZone,
  zoneContainer,
  zoneMembers,
  type AlignMode,
  type Container,
  type Json,
  type JsonObject,
  type Patch,
  type Point,
  type ShapeMove,
} from '../model/index.js';
import { shiftedLook } from '../model/pieces.js';
import { pieceRoles } from 'oak-format/engine/model/look/pieces.js';
import { isRefusal, resolveRefs, selectionOf, targetRef, type Refusal, type Target } from './refs.js';
import { RefListSchema } from './schemas.js';
import { defineCommand, edited, POSITIONED, refuse, type CommandCtx, type CommandResult } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const MIN_ALIGN = 2;
const MIN_DISTRIBUTE = 3;

const typeName = (doc: JsonObject): string => (typeof doc.type === 'string' ? doc.type : commandsTexts().common.thisDocument);

/** Boxes the layout writes into `positions`: nodes, state notes and empty zones. */
const placedIn = (doc: JsonObject): ReadonlySet<string> => new Set(placedIds(doc));

function commentAt(doc: JsonObject, path: string, to: Point | undefined, delta: Point): Patch {
  const c = objectAt(doc, path);
  const at = to ?? { x: (typeof c?.x === 'number' ? c.x : 0) + delta.x, y: (typeof c?.y === 'number' ? c.y : 0) + delta.y };
  return { x: Math.round(at.x), y: Math.round(at.y) };
}

interface Shifted {
  target: Target;
  ref: string;
  /** New absolute top-left (move) or undefined to shift by `delta`. */
  to?: Point;
}

/**
 * Moves shapes, comments, placed boxes and zones. Placed boxes go through `moveNodes`/`nudge`, so locked ones stay and
 * keep `{ locked }`; the rest of the canvas is pinned first so it keeps its place, as a drag on the web does.
 */
function shiftTargets(what: string, doc: JsonObject, items: readonly Shifted[], delta: Point, { boxes, shared }: Pick<CommandCtx, 'boxes' | 'shared'>): CommandResult {
  const texts = commandsTexts().layout;
  let next = doc;
  const isGraph = graphKind(doc) !== undefined;
  const isHeld = lockTest(doc);
  const placed = placedIn(doc);
  const roles = pieceRoles(doc);
  const pins: Record<string, Point> = {};
  const nudged: string[] = [];
  const shapes: ShapeMove[] = [];
  const zones: { id: string; delta: Point }[] = [];
  const patches = new Map<string, Patch>();
  const touched: string[] = [];
  const locked: string[] = [];
  const flush = (): void => {
    next = patchElements(next, [...patches].map(([path, patch]) => ({ ref: { kind: 'part', path }, patch })));
    patches.clear();
  };
  /** What moves twice moves the second time from where the first one left it. */
  const patch = (path: string, make: () => Patch): void => {
    if (patches.has(path)) flush();
    patches.set(path, make());
  };
  for (const { target: t, ref, to } of items) {
    if (t.kind === 'shape') {
      shapes.push({ id: t.id, ...(to ? { to } : {}), delta });
      touched.push(t.id);
      continue;
    }
    if (t.kind === 'comment') {
      patch(t.path, () => commentAt(next, t.path, to, delta));
      touched.push(t.id);
      continue;
    }
    if (t.kind === 'part' && !to && roles.get(t.path) === 'piece') {
      patch(t.path, () => shiftedLook(next, t.path, delta, shared));
      touched.push(targetRef(doc, t));
      continue;
    }
    if (t.kind !== 'node' && t.kind !== 'note' && t.kind !== 'zone') {
      return refuse(`${what}: ${!isGraph && t.kind === 'part' && t.id !== undefined ? texts.noPositions(typeName(doc), POSITIONED.join(', ')) : texts.notMovable(ref)}`);
    }
    if (isHeld(t.id)) {
      locked.push(t.id);
      continue;
    }
    if (placed.has(t.id)) {
      if (to) put(pins, t.id, to);
      else nudged.push(t.id);
      touched.push(t.id);
      continue;
    }
    const box = boxes[t.id];
    if (!box && to) return refuse(`${what}: ${texts.zoneWithoutBoxes(t.id)}`);
    zones.push({ id: t.id, delta: to && box ? { x: to.x - box.x, y: to.y - box.y } : delta });
    touched.push(t.id);
  }
  flush();
  next = moveZones(shiftShapes(next, shapes), zones, boxes);
  if (Object.keys(pins).length > 0) next = moveNodes(pinAll(next, boxes), pins);
  next = nudge(next, nudged, delta, boxes);
  const held = locked.length > 0 ? commandsTexts().common.held(locked.join(', ')) : '';
  return edited(doc, next, touched, `${texts.moved(touched.join(', ') || commandsTexts().common.nothing)}${held}`, selectionOf(items.map((i) => i.target).filter((t) => touched.includes(targetRef(doc, t)))));
}

const moveCommand = defineCommand({
  name: 'move',
  title: 'Mover elementos',
  description:
    'Fija la posición (esquina superior izquierda, px) de nodos y zonas (flow, architecture, er, class, state) y mueve formas libres y comentarios en cualquier tipo. Los nodos bloqueados no se mueven. Un solo paso deshacible.',
  args: z.object({
    moves: z.array(z.object({ id: z.string().min(1), x: z.number(), y: z.number() })).min(1).describe('Elementos y su nueva posición.'),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { moves }, ctx) {
    const targets = resolveRefs(doc, moves.map((m) => m.id));
    if (isRefusal(targets)) return refuse(targets.refused);
    const items = moves.flatMap((m, i) => {
      const target = targets[i];
      return target ? [{ target, ref: m.id, to: { x: m.x, y: m.y } }] : [];
    });
    return shiftTargets('move', doc, items, { x: 0, y: 0 }, ctx);
  },
});

/** What a zone takes along when it moves: moving those too would move them twice. */
function membersOf(doc: JsonObject, zone: string): string[] {
  const members = zoneMembers(doc, zone);
  return members ? [...members.nodes, ...members.zones] : [];
}

const nudgeCommand = defineCommand({
  name: 'nudge',
  title: 'Desplazar elementos',
  description: 'Desplaza nodos, zonas, formas libres y comentarios dx, dy px desde donde están. En los diagramas que se ordenan solos (sequence, gantt, topic…) lleva una pieza a cualquier lugar con su aspecto (shiftX, shiftY), sin cambiar lo que dice; sus líneas la siguen. Los nodos bloqueados no se mueven. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema,
    dx: z.number().describe('Desplazamiento horizontal (px, + a la derecha).'),
    dy: z.number().describe('Desplazamiento vertical (px, + hacia abajo).'),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { ids, dx, dy }, ctx) {
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(targets.refused);
    const carried = new Set(targets.flatMap((t) => (t.kind === 'zone' ? membersOf(doc, t.id) : [])));
    const items = targets.flatMap((target, i) =>
      (target.kind === 'node' || target.kind === 'zone') && carried.has(target.id) ? [] : [{ target, ref: ids[i] ?? '' }],
    );
    return shiftTargets('nudge', doc, items, { x: dx, y: dy }, ctx);
  },
});

/** Ids of the node targets, or the refusal for the first one that is not a node. */
function nodeIds(doc: JsonObject, refs: readonly string[], what: string, allowNotes = true): string[] | { refused: string } {
  const targets = resolveRefs(doc, refs);
  if (isRefusal(targets)) return targets;
  const ids: string[] = [];
  for (const [i, t] of targets.entries()) {
    if (t.kind !== 'node' && !(allowNotes && t.kind === 'note')) return { refused: `${what}: ${commandsTexts().layout.notNode(refs[i] ?? '')}` };
    ids.push(t.id);
  }
  return ids;
}

function sameContainer(a: Container, b: Container): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'root') return true;
  return b.kind !== 'root' && a.id === b.id;
}

function containerFor(doc: JsonObject, into: string, what: string): Container | Refusal {
  if (into === 'root') return { kind: 'root' };
  const texts = commandsTexts().layout;
  const kind = graphKind(doc);
  if (kind === undefined) return { refused: `${what}: ${texts.onlyRoot}` };
  const container = GRAPHS[kind].container;
  if (container === 'none') return { refused: `${what}: ${texts.noContainers(typeName(doc))}` };
  if (container === 'lane') {
    return findLane(doc, into) ? { kind: 'lane', id: into } : { refused: `${what}: ${texts.noLane(into)}` };
  }
  if (findZone(doc, into)) return { kind: 'zone', id: into };
  if (container === 'group') return { refused: `${what}: ${texts.noNamespace(into)}` };
  return { refused: `${what}: ${kind === 'state' ? texts.noCompositeState(into) : texts.noZone(into)}` };
}

const ALIGN_MODES = ['left', 'center', 'right', 'top', 'middle', 'bottom'] as const satisfies readonly AlignMode[];

const alignCommand = defineCommand({
  name: 'align',
  title: 'Alinear',
  description:
    'Alinea dos o más nodos por su borde o su centro (left, center, right, top, middle, bottom), sobre la grilla de 8 px, igual que el editor. Los bloqueados no se mueven. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema,
    mode: z.enum(ALIGN_MODES).describe('left, center, right (horizontal) · top, middle, bottom (vertical).'),
  }),
  scope: 'diagram',
  types: POSITIONED,
  needs: { boxes: true },
  run(doc, { ids, mode }, ctx) {
    const nodes = nodeIds(doc, ids, 'align');
    if (!Array.isArray(nodes)) return refuse(nodes.refused);
    if (nodes.length < MIN_ALIGN) return refuse(commandsTexts().layout.alignNeedsNodes);
    const next = align(doc, nodes, mode, ctx.boxes);
    return edited(doc, next, nodes, commandsTexts().layout.aligned(nodes.join(', '), commandsTexts().layout.alignLabels[mode]), { kind: 'node', ids: nodes });
  },
});

const distributeCommand = defineCommand({
  name: 'distribute',
  title: 'Distribuir',
  description:
    'Reparte tres o más nodos con espacios iguales en horizontal (h) o vertical (v); el primero y el último se quedan, igual que el editor. Los bloqueados no se mueven. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema,
    axis: z.enum(['h', 'v']).describe('h: horizontal · v: vertical.'),
  }),
  scope: 'diagram',
  types: POSITIONED,
  needs: { boxes: true },
  run(doc, { ids, axis }, ctx) {
    const nodes = nodeIds(doc, ids, 'distribute');
    if (!Array.isArray(nodes)) return refuse(nodes.refused);
    if (nodes.length < MIN_DISTRIBUTE) return refuse(commandsTexts().layout.distributeNeedsNodes);
    const next = distribute(doc, nodes, axis, ctx.boxes);
    const texts = commandsTexts().layout;
    const summary = axis === 'h' ? texts.distributedHorizontally(nodes.join(', ')) : texts.distributedVertically(nodes.join(', '));
    return edited(doc, next, nodes, summary, { kind: 'node', ids: nodes });
  },
});

const autoArrangeCommand = defineCommand({
  name: 'auto_arrange',
  title: 'Auto-ordenar',
  description: 'Quita las posiciones manuales para que el diagrama se ordene solo; las posiciones bloqueadas se quedan. Un solo paso deshacible.',
  args: z.object({}),
  scope: 'diagram',
  types: POSITIONED,
  run(doc) {
    const next = dropPositions(doc);
    const touched = Object.keys(isObject(doc.positions) ? doc.positions : {}).filter((id) => !isLocked(doc, id));
    return edited(doc, next, touched, commandsTexts().layout.arranged);
  },
});

const reparentCommand = defineCommand({
  name: 'reparent',
  title: 'Mover a contenedor',
  description:
    'Mueve nodos y zonas (con todo lo que tienen) a otro contenedor sin cambiar su contenido: into es el id del carril (flow), la zona (architecture), el namespace (class) o el estado compuesto (state) destino; "root" los saca de todo contenedor. Las zonas solo van dentro de otras en architecture y state. Con dx y dy además los desplaza en el mismo paso, todo en una sola operación deshacible. Los nodos bloqueados no se mueven. Rechaza lo que no sea un nodo o una zona y los contenedores que no existan en este tipo de diagrama.',
  args: z.object({
    ids: RefListSchema,
    into: z.string().min(1).describe('Id del carril (flow), zona (architecture), namespace (class) o estado compuesto (state) destino; "root" los saca de todo contenedor.'),
    dx: z.number().optional().describe('Desplazamiento opcional en el mismo paso (px, + a la derecha).'),
    dy: z.number().optional().describe('Desplazamiento opcional en el mismo paso (px, + hacia abajo).'),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { ids, into, dx = 0, dy = 0 }, ctx) {
    const chosen = boxesAndZones(doc, ids, 'reparent');
    if (isRefusal(chosen)) return refuse(chosen.refused);
    const container = containerFor(doc, into, 'reparent');
    if (isRefusal(container)) return refuse(container.refused);
    const { zones } = chosen;
    const nesting = zones.length > 0 ? noNesting(doc, zones, container) : undefined;
    if (nesting !== undefined) return refuse(`reparent: ${nesting}`);
    const nodes = chosen.nodes;
    const free = unlocked(doc, nodes);
    const isFree = new Set(free);
    const locked = nodes.filter((id) => !isFree.has(id));
    const kind = graphKind(doc);
    const ignoredRoot = kind !== undefined && GRAPHS[kind].container === 'lane' && container.kind === 'root';
    const toReparent = ignoredRoot ? [] : free.filter((id) => !sameContainer(containerOf(doc, id), container));
    const zonesIn = zones.filter((id) => !sameContainer(zoneContainer(doc, id), container));
    const moved = dx !== 0 || dy !== 0;
    const held = locked.length > 0 ? commandsTexts().common.held(locked.join(', ')) : '';
    const all = [...free, ...zones];
    const names = all.join(', ') || commandsTexts().common.nothing;
    const summary = `${commandsTexts().common.movedTo(names, into)}${held}`;
    if (all.length === 0 || (!moved && toReparent.length + zonesIn.length === 0)) return edited(doc, doc, [], summary);
    let next = pinAll(doc, ctx.boxes);
    if (moved) {
      const to: Record<string, Point> = {};
      for (const id of free) {
        const b = ctx.boxes[id];
        if (b) to[id] = { x: Math.round(b.x + dx), y: Math.round(b.y + dy) };
      }
      next = moveNodes(next, to);
      next = moveZones(next, zones.map((id) => ({ id, delta: { x: dx, y: dy } })), ctx.boxes);
    }
    next = reparentNodes(next, toReparent, container);
    for (const id of zonesIn) next = reparentZone(next, id, container);
    if (toReparent.length + zonesIn.length > 0) next = pinAll(next, ctx.boxes);
    return edited(doc, next, all, summary, selectionOfParts({ nodes: free, shapes: [], zones }));
  },
});

/** The boxes and zones of some references, without what is inside a zone that is there too. */
function boxesAndZones(doc: JsonObject, refs: readonly string[], what: string): { nodes: string[]; zones: string[] } | Refusal {
  const targets = resolveRefs(doc, refs);
  if (isRefusal(targets)) return targets;
  const carried = new Set(targets.flatMap((t) => (t.kind === 'zone' ? membersOf(doc, t.id) : [])));
  const found = { nodes: new Set<string>(), zones: new Set<string>() };
  for (const [i, t] of targets.entries()) {
    if (t.kind !== 'node' && t.kind !== 'zone') return { refused: `${what}: ${commandsTexts().layout.notNode(refs[i] ?? '')}` };
    if (!carried.has(t.id)) found[t.kind === 'node' ? 'nodes' : 'zones'].add(t.id);
  }
  return { nodes: [...found.nodes], zones: [...found.zones] };
}

/** Why some zones cannot go into a container, if they cannot. */
function noNesting(doc: JsonObject, zones: readonly string[], into: Container): string | undefined {
  const kind = graphKind(doc);
  const texts = commandsTexts().layout;
  if (kind === undefined || GRAPHS[kind].container !== 'zone') return texts.noNesting(typeName(doc));
  if (into.kind === 'root') return undefined;
  const around = zones.find((id) => id === into.id || membersOf(doc, id).includes(into.id));
  return around === undefined ? undefined : texts.intoItself(around, into.id);
}

/** Free shapes: a group that is there whole goes inside the new one, and `ungroup` takes away one level. */
function groupedShapes(doc: JsonObject, ids: readonly string[], ungroup: boolean): CommandResult {
  const texts = commandsTexts().layout;
  if (!ungroup && ids.length < 2) return refuse(texts.groupNeedsShapes);
  const next = ungroup ? ungroupShapes(doc, ids) : groupShapes(doc, ids);
  const loose = shapesOf(doc).flatMap((s) => (typeof s.id === 'string' && s.group !== findShape(next, s.id)?.group ? [s.id] : []));
  const touched = ungroup && loose.length > 0 ? loose : [...ids];
  return edited(doc, next, touched, ungroup ? texts.ungrouped(touched.join(', ')) : texts.grouped(touched.join(', ')), { kind: 'shape', ids: touched });
}

/** Boxes and zones: a new container around them. */
function wrapped(doc: JsonObject, refs: readonly string[], { boxes }: Pick<CommandCtx, 'boxes'>): CommandResult {
  const texts = commandsTexts().layout;
  const chosen = boxesAndZones(doc, refs, 'group');
  if (isRefusal(chosen)) return refuse(chosen.refused);
  const kind = graphKind(doc);
  const container = kind === undefined ? 'none' : GRAPHS[kind].container;
  if (container === 'none') return refuse(`group: ${texts.noContainers(typeName(doc))}`);
  if (container !== 'zone' && chosen.zones.length > 0) return refuse(`group: ${texts.noNesting(typeName(doc))}`);
  const made = wrapInZone(pinAll(doc, boxes), chosen);
  if (made.id === undefined) return refuse(`group: ${texts.groupNeedsShapes}`);
  const names = [...chosen.nodes, ...chosen.zones].join(', ');
  return edited(doc, pinAll(made.doc, boxes), [made.id], texts.wrapped(names, made.id), container === 'lane' ? { kind: 'lane', id: made.id } : { kind: 'zone', id: made.id });
}

/** Zones and lanes that go away; what they hold stays where it is. */
function unwrapped(doc: JsonObject, ids: readonly string[], { boxes }: Pick<CommandCtx, 'boxes'>): CommandResult {
  const free = ids.map((id) => zoneMembers(doc, id) ?? { nodes: jsonIds(findLane(doc, id)?.nodes), zones: [] });
  const next = pinAll(unwrapZones(pinAll(doc, boxes), ids), boxes);
  const nested = free.flatMap(({ zones }) => zones);
  const inner = new Set(nested.flatMap((id) => membersOf(doc, id)));
  const outer = (list: readonly string[]): string[] => [...new Set(list)].filter((id) => !inner.has(id) && !ids.includes(id));
  return edited(doc, next, [...ids], commandsTexts().layout.unwrapped(ids.join(', ')), selectionOfParts({ nodes: outer(free.flatMap(({ nodes }) => nodes)), shapes: [], zones: outer(nested) }));
}

const jsonIds = (list: Json | undefined): string[] => (Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []);

const groupCommand = defineCommand({
  name: 'group',
  title: 'Agrupar',
  description:
    'Agrupa o desagrupa (nunca conexiones). Con formas libres (al menos 2), mode group crea un grupo nuevo que se selecciona y mueve como uno; si ya hay un grupo entero entre ellas, queda dentro del nuevo, y ungroup quita un nivel. Con cajas y zonas, group las encierra en un contenedor nuevo (zona en architecture, estado compuesto en state, namespace en class, carril en flow) y ungroup sobre una zona o un carril lo quita y deja su contenido donde está. No mezcles formas libres con cajas. En el editor, Ctrl+G agrupa y Ctrl+Shift+G desagrupa. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema.describe('Formas libres, o cajas y zonas.'),
    mode: z.enum(['group', 'ungroup']).default('group').describe('group crea el grupo; ungroup lo quita.'),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { ids, mode }, ctx) {
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(targets.refused);
    const texts = commandsTexts().layout;
    const isUngroup = mode === 'ungroup';
    const refOf = (kinds: readonly Target['kind'][]): string | undefined => ids[targets.findIndex(({ kind }) => !kinds.includes(kind))];
    const other = refOf(isUngroup ? ['shape', 'zone', 'lane'] : ['shape', 'node', 'zone']);
    if (other !== undefined) return refuse(`group: ${isUngroup ? texts.notGroup(other) : texts.notGroupable(other)}`);
    const found = [...new Set(targets.flatMap((t) => (t.kind === 'shape' || t.kind === 'zone' || t.kind === 'lane' || t.kind === 'node' ? [t.id] : [])))];
    if (refOf(['shape']) === undefined) return groupedShapes(doc, found, isUngroup);
    if (targets.some(({ kind }) => kind === 'shape')) return refuse(`group: ${texts.shapesApart}`);
    return isUngroup ? unwrapped(doc, found, ctx) : wrapped(doc, found, ctx);
  },
});

export const LAYOUT_COMMANDS = [moveCommand, nudgeCommand, alignCommand, distributeCommand, autoArrangeCommand, reparentCommand, groupCommand];
