import { z } from 'zod';
import {
  align,
  containerOf,
  distribute,
  dropPositions,
  findLane,
  findShape,
  findZone,
  getAt,
  graphKind,
  GRAPHS,
  groupShapes,
  isLocked,
  isObject,
  moveNodes,
  moveShapes,
  moveZone,
  nudge,
  patchAt,
  put,
  pinAll,
  placedIds,
  reparent,
  ungroupShapes,
  unlocked,
  withGroups,
  zoneMembers,
  type AlignMode,
  type Container,
  type JsonObject,
  type Point,
} from '../model/index.js';
import { isPiece, shiftedLook } from '../model/pieces.js';
import { isRefusal, resolveRefs, selectionOf, targetRef, type Refusal, type Target } from './refs.js';
import { RefListSchema } from './schemas.js';
import { defineCommand, edited, POSITIONED, refuse, type CommandCtx, type CommandResult } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const MIN_ALIGN = 2;
const MIN_DISTRIBUTE = 3;

const typeName = (doc: JsonObject): string => (typeof doc.type === 'string' ? doc.type : commandsTexts().common.thisDocument);

/** Boxes the layout writes into `positions`: nodes, state notes and empty zones. */
const isPlaced = (doc: JsonObject, id: string): boolean => placedIds(doc).includes(id);

function commentAt(doc: JsonObject, path: string, at: (x: number, y: number) => Point): JsonObject {
  const c = getAt(doc, path);
  if (!isObject(c)) return doc;
  const p = at(typeof c.x === 'number' ? c.x : 0, typeof c.y === 'number' ? c.y : 0);
  return patchAt(doc, path, { x: Math.round(p.x), y: Math.round(p.y) });
}

interface Shift {
  /** New absolute top-left (move) or undefined to shift by `delta`. */
  to?: Point;
  delta: Point;
}

/**
 * Moves shapes, comments, placed boxes and zones. Placed boxes go through `moveNodes`/`nudge`, so locked ones stay and
 * keep `{ locked }`; the rest of the canvas is pinned first so it keeps its place, as a drag on the web does.
 */
function shiftTargets(what: string, doc: JsonObject, items: readonly { target: Target; ref: string; shift: Shift }[], { boxes, shared }: Pick<CommandCtx, 'boxes' | 'shared'>): CommandResult {
  const texts = commandsTexts().layout;
  let next = doc;
  const pins: Record<string, Point> = {};
  const nudged: { id: string; delta: Point }[] = [];
  const touched: string[] = [];
  const locked: string[] = [];
  for (const { target: t, ref, shift } of items) {
    if (t.kind === 'shape') {
      const s = findShape(next, t.id);
      const x = typeof s?.x === 'number' ? s.x : 0;
      const y = typeof s?.y === 'number' ? s.y : 0;
      next = moveShapes(next, [t.id], shift.to ? { x: shift.to.x - x, y: shift.to.y - y } : shift.delta);
      touched.push(t.id);
      continue;
    }
    if (t.kind === 'comment') {
      next = commentAt(next, t.path, (x, y) => shift.to ?? { x: x + shift.delta.x, y: y + shift.delta.y });
      touched.push(t.id);
      continue;
    }
    if (t.kind === 'part' && !shift.to && isPiece(doc, t.path)) {
      next = patchAt(next, t.path, shiftedLook(next, t.path, shift.delta, shared));
      touched.push(targetRef(doc, t));
      continue;
    }
    const graph = graphKind(doc) !== undefined;
    if (t.kind !== 'node' && t.kind !== 'note' && t.kind !== 'zone') {
      return refuse(`${what}: ${!graph && t.kind === 'part' && t.id !== undefined ? texts.noPositions(typeName(doc), POSITIONED.join(', ')) : texts.notMovable(ref)}`);
    }
    if (isLocked(doc, t.id)) {
      locked.push(t.id);
      continue;
    }
    if (isPlaced(doc, t.id)) {
      if (shift.to) put(pins, t.id, shift.to);
      else nudged.push({ id: t.id, delta: shift.delta });
      touched.push(t.id);
      continue;
    }
    const box = boxes[t.id];
    if (!box && shift.to) return refuse(`${what}: ${texts.zoneWithoutBoxes(t.id)}`);
    next = moveZone(next, t.id, shift.to && box ? { x: shift.to.x - box.x, y: shift.to.y - box.y } : shift.delta, boxes);
    touched.push(t.id);
  }
  if (Object.keys(pins).length > 0) next = moveNodes(pinAll(next, boxes), pins);
  for (const { id, delta } of nudged) next = nudge(next, [id], delta, boxes);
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
      return target ? [{ target, ref: m.id, shift: { to: { x: m.x, y: m.y }, delta: { x: 0, y: 0 } } }] : [];
    });
    return shiftTargets('move', doc, items, ctx);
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
      (target.kind === 'node' || target.kind === 'zone') && carried.has(target.id) ? [] : [{ target, ref: ids[i] ?? '', shift: { delta: { x: dx, y: dy } } }],
    );
    return shiftTargets('nudge', doc, items, ctx);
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
    'Mueve nodos a otro contenedor sin cambiar su contenido: into es el id del carril (flow), la zona (architecture), el namespace (class) o el estado compuesto (state) destino; "root" los saca de todo contenedor. Con dx y dy además los desplaza en el mismo paso, todo en una sola operación deshacible. Los nodos bloqueados no se mueven. Rechaza refs que no sean nodos y contenedores que no existan en este tipo de diagrama.',
  args: z.object({
    ids: RefListSchema,
    into: z.string().min(1).describe('Id del carril (flow), zona (architecture), namespace (class) o estado compuesto (state) destino; "root" los saca de todo contenedor.'),
    dx: z.number().optional().describe('Desplazamiento opcional en el mismo paso (px, + a la derecha).'),
    dy: z.number().optional().describe('Desplazamiento opcional en el mismo paso (px, + hacia abajo).'),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { ids, into, dx = 0, dy = 0 }, ctx) {
    const nodes = nodeIds(doc, ids, 'reparent', false);
    if (!Array.isArray(nodes)) return refuse(nodes.refused);
    const container = containerFor(doc, into, 'reparent');
    if (isRefusal(container)) return refuse(container.refused);
    const free = unlocked(doc, nodes);
    const locked = nodes.filter((id) => !free.includes(id));
    const kind = graphKind(doc);
    const ignoredRoot = kind !== undefined && GRAPHS[kind].container === 'lane' && container.kind === 'root';
    const toReparent = ignoredRoot ? [] : free.filter((id) => !sameContainer(containerOf(doc, id), container));
    const moved = dx !== 0 || dy !== 0;
    const held = locked.length > 0 ? commandsTexts().common.held(locked.join(', ')) : '';
    const names = free.join(', ') || commandsTexts().common.nothing;
    if (free.length === 0 || (!moved && toReparent.length === 0)) {
      return edited(doc, doc, [], `${commandsTexts().common.movedTo(names, into)}${held}`);
    }
    let next = pinAll(doc, ctx.boxes);
    if (moved) {
      const to: Record<string, Point> = {};
      for (const id of free) {
        const b = ctx.boxes[id];
        if (b) to[id] = { x: Math.round(b.x + dx), y: Math.round(b.y + dy) };
      }
      next = moveNodes(next, to);
    }
    for (const id of toReparent) next = reparent(next, id, container);
    if (toReparent.length > 0) next = pinAll(next, ctx.boxes);
    return edited(doc, next, free, `${commandsTexts().common.movedTo(names, into)}${held}`, { kind: 'node', ids: free });
  },
});

const groupCommand = defineCommand({
  name: 'group',
  title: 'Agrupar formas libres',
  description:
    'Agrupa o desagrupa formas libres (nunca conexiones): mode group crea un grupo nuevo (no reutiliza ids ni nombres de grupo existentes) y necesita al menos 2 formas libres; mode ungroup quita el grupo de las formas indicadas. Un grupo se selecciona y mueve como uno; en el editor Ctrl+G agrupa y Ctrl+Shift+G desagrupa. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema.describe('Formas libres.'),
    mode: z.enum(['group', 'ungroup']).default('group').describe('group crea el grupo; ungroup lo quita.'),
  }),
  scope: 'diagram',
  run(doc, { ids, mode }) {
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(targets.refused);
    const shapeIds: string[] = [];
    for (const [i, t] of targets.entries()) {
      if (t.kind !== 'shape') return refuse(`group: ${commandsTexts().layout.notFreeShape(ids[i] ?? '')}`);
      if (!shapeIds.includes(t.id)) shapeIds.push(t.id);
    }
    if (mode === 'group' && shapeIds.length < 2) return refuse(commandsTexts().layout.groupNeedsShapes);
    const base = mode === 'ungroup' ? withGroups(doc, shapeIds) : shapeIds;
    const next = mode === 'ungroup' ? ungroupShapes(doc, base) : groupShapes(doc, base);
    const selected = withGroups(next, base);
    const texts = commandsTexts().layout;
    const summary = mode === 'ungroup' ? texts.ungrouped(base.join(', ')) : texts.grouped(base.join(', '));
    return edited(doc, next, base, summary, { kind: 'shape', ids: selected });
  },
});

export const LAYOUT_COMMANDS = [moveCommand, nudgeCommand, alignCommand, distributeCommand, autoArrangeCommand, reparentCommand, groupCommand];
