import { z } from 'zod';
import {
  addShape,
  allDocIds,
  ARCH_KINDS,
  ARCH_VARIANTS,
  catalogEntry,
  CLASS_KINDS,
  containerOf,
  clipBounds,
  copyPayload,
  detachOrphans,
  tiesWithin,
  duplicateShapes,
  edgePreset,
  findShape,
  findZone,
  FLOW_KINDS,
  FREE_SHAPE_KINDS,
  GRAPHS,
  graphKind,
  ID_PATTERN,
  idError,
  insertNodes,
  isObject,
  isShapeKind,
  newShapeSize,
  moveNodes,
  NODE_SIDE_MAX,
  nearSpot,
  parseClip,
  pasteClip,
  patchAt,
  patchEdge,
  patchNode,
  patchShape,
  patchZone,
  pinAll,
  selectionOfParts,
  placedIds,
  produce,
  put,
  removeComment,
  removeSelection,
  removeShapes,
  renameId,
  retargetRefs,
  setLabel,
  shapeBox,
  shapeDefaultSize,
  shapesOf,
  sidesFor,
  STATE_KINDS,
  takeId,
  unionBox,
  type Box,
  type Container,
  type JsonObject,
  type Patch,
  type Point,
  type Selection,
} from '../model/index.js';
import { classValue } from '../model/look/edit.js';
import { classIssue } from 'oak-format/engine/model/look/names.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { pieceRole } from '../model/pieces.js';
import { CORNER_MAX, PIECE_GLOW_MAX, PIECE_SCALE_MAX, PIECE_SCALE_MIN, PIECE_SHIFT_MAX, PIECE_TURN_MAX } from 'oak-format/engine/model/limits.js';
import { FIGURES, TITLE_CASES, TITLE_PLACES } from 'oak-format/engine/model/kinds.js';
import { patchLane } from 'oak-format/engine/model/ops.js';
import { TITLE_KEYS, isBoxMotion, lookKeys, takesLook, valueProblem, type DressRole } from 'oak-format/engine/model/look/table.js';
import { partsOf } from '../model/parts/index.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { definitionsSeen, nameProblem, pieceIconProblem } from './definitions.js';
import { cardinalityProblem, linkAny, NODE_KINDS } from './edges.js';
import { FIELD_COMMANDS, JsonValueSchema, writeFields } from './fields.js';
import { deleteRaw } from './raw.js';
import { isRefusal, resolveRef, resolveRefs, targetRef, type Refusal, type Target } from './refs.js';
import {
  ArrowSpeedSchema,
  CarrySchema,
  ClassRelationKindSchema,
  DashSchema,
  EdgeLineSchema,
  EdgeMarkerSchema,
  EdgeRouteSchema,
  EdgeWeightSchema,
  EverySchema,
  FontSchema,
  FontSizeSchema,
  FreeDirectionSchema,
  GradientAngleSchema,
  HeadSizeSchema,
  LineMotionSchema,
  NamedPaintSchema,
  OpacitySchema,
  ShadowBlurSchema,
  ShadowOpacitySchema,
  ShadowSchema,
  ShadowShiftSchema,
  ShapeFillSchema,
  StatusSchema,
  TextAlignSchema,
  TextVAlignSchema,
  TravelSchema,
  ZSchema,
} from 'oak-format/engine/specs/style.js';
import { RefListSchema, RefSchema } from './schemas.js';
import { defineCommand, edited, POSITIONED, refuse, type CommandResult } from './types.js';
import { newProblem } from './wrongs.js';
import { commandsTexts } from '../i18n/commands.js';
import { lookTexts } from 'oak-format/engine/i18n/look.js';
import { dslTexts } from 'oak-format/engine/i18n/dsl.js';
import { sceneTexts } from 'oak-format/engine/i18n/scene.js';
import { isTech } from 'oak-format/engine/tech.js';
import type { Size } from 'oak-format/engine/model/edit/placement.js';

const KIND_HELP = [
  `flow: ${FLOW_KINDS.join(', ')}`,
  `architecture: ${ARCH_KINDS.join(', ')}`,
  `class: ${CLASS_KINDS.join(', ')}`,
  `state: ${STATE_KINDS.join(', ')}`,
].join(' · ');

const COPY_OFFSET = 24;

/** The container a ref names for new or pasted nodes: a flow lane, an architecture zone, a composite state or a class namespace. */
function containerFor(doc: JsonObject, ref: string | undefined, what: string): Container | Refusal {
  if (ref === undefined) return { kind: 'root' };
  const kind = graphKind(doc);
  if (!kind || GRAPHS[kind].container === 'none') return { refused: `${what}: ${commandsTexts().elements.noGroups(kind)}` };
  const t = resolveRef(doc, ref);
  if (isRefusal(t)) return t;
  const lanes = GRAPHS[kind].container === 'lane';
  if (lanes && t.kind === 'lane') return { kind: 'lane', id: t.id };
  if (!lanes && t.kind === 'zone') return { kind: 'zone', id: t.id };
  return { refused: `${what}: ${commandsTexts().elements.notGroup(ref, commandsTexts().elements.groupNoun[kind])}` };
}

function unpin(doc: JsonObject, id: string): JsonObject {
  if (!isObject(doc.positions) || !Object.hasOwn(doc.positions, id)) return doc;
  return produce(doc, (d) => {
    if (!isObject(d.positions)) return;
    delete d.positions[id];
    if (Object.keys(d.positions).length === 0) delete d.positions;
  });
}

function freeSpotFor(doc: JsonObject, boxes: Record<string, Box>, size: Size, shared?: Definitions): Point {
  const known: Box[] = [];
  for (const id of placedIds(doc)) {
    const b = boxes[id];
    if (b) known.push(b);
  }
  for (const s of shapesOf(resolveLook(doc, shared))) {
    if (typeof s.x === 'number' && typeof s.y === 'number') known.push(shapeBox(s));
  }
  if (isObject(doc.positions)) {
    for (const [id, p] of Object.entries(doc.positions)) {
      if (boxes[id] || !isObject(p)) continue;
      if (typeof p.x === 'number' && typeof p.y === 'number') known.push({ x: p.x, y: p.y, w: 0, h: 0 });
    }
  }
  const anchor = unionBox(known);
  if (!anchor) return { x: 0, y: 0 };
  return nearSpot(anchor, size, sidesFor(doc.direction), { boxes: known });
}

/** The document with the connections `add_node` asks for: from another element to the new one, and from it to another. */
function joined(doc: JsonObject, id: string, n: { from?: string | undefined; to?: string | undefined; edgeLabel?: string | undefined }, boxes: Record<string, Box>, shared: Definitions | undefined): JsonObject | Refusal {
  let next = doc;
  for (const [from, to] of [
    [n.from, id],
    [id, n.to],
  ] as const) {
    if (from === undefined || to === undefined) continue;
    const linked = linkAny(next, from, to, boxes, { label: n.edgeLabel, shared });
    if (isRefusal(linked)) return linked;
    next = linked;
  }
  return next;
}

const addNodeCommand = defineCommand({
  name: 'add_node',
  title: 'Agregar nodo',
  description: `Agrega un nodo a un diagrama con nodos (${POSITIONED.join(', ')}) o una forma libre (shape con create.into = shape) a cualquier tipo de diagrama. En nodos acepta carril/zona/namespace/estado compuesto, posición y conexiones; las formas libres van en shapes. En architecture acepta variant (default, soft, dark, ext, prop, risk) y box3d; en otros tipos se rechazan. El id sale de la etiqueta si no se da. Para cambiar después un campo usa set_fields; para el texto usa set_text.`,
  args: z.object({
    label: z.string().min(1).optional().describe('Texto del nodo o de la forma libre (title en architecture). En formas libres es opcional.'),
    id: z.string().optional().describe('Id nuevo (default: derivado de label).'),
    kind: z.string().optional().describe(KIND_HELP),
    shape: z.string().optional().describe('Id del catálogo de formas (list_shapes): en un nodo combina sus campos; si es libre crea una forma libre en cualquier diagrama.'),
    tech: z.string().optional().describe('Clave del catálogo (list_tech, find_icons_for): pone ícono y estereotipo. flow y architecture.'),
    icon: z.string().optional().describe('Ícono (list_icons, find_icons_for). flow y architecture.'),
    sub: z.string().optional().describe('Subtítulo (flow) o estereotipo (architecture).'),
    variant: z.enum(ARCH_VARIANTS, { error: () => commandsTexts().elements.badVariant }).optional().describe('Variante del nodo de architecture: default, soft, dark, ext, prop o risk. Solo architecture.'),
    box3d: z.boolean().optional().describe('Dibuja el nodo de architecture como caja 3D. Solo architecture.'),
    parent: z.string().optional().describe('Id del carril (flow), zona (architecture), namespace (class) o estado compuesto (state).'),
    x: z.number().optional().describe('Posición fija (esquina superior izquierda, px). Con y.'),
    y: z.number().optional(),
    w: z.number().positive().max(NODE_SIDE_MAX).optional().describe('Ancho del nodo o de la forma libre (px).'),
    h: z.number().positive().max(NODE_SIDE_MAX).optional().describe('Alto del nodo o de la forma libre (px).'),
    from: z.string().optional().describe('Conecta desde este nodo hacia el nuevo.'),
    to: z.string().optional().describe('Conecta el nuevo hacia este nodo.'),
    edgeLabel: z.string().optional().describe('Etiqueta de las conexiones nuevas.'),
    fields: z.record(z.string(), JsonValueSchema).optional().describe('Más campos del elemento nuevo, los de set_fields. Una forma chart necesita chart y data.'),
  }),
  scope: 'diagram',
  run(doc, { fields: given, ...n }, ctx) {
    const withFields = (result: CommandResult): CommandResult => {
      if (!result.doc || given === undefined) return result;
      const next = writeFields(result.doc, result.touched, given, ctx);
      return isRefusal(next) ? refuse(`add_node: ${next.refused}`, next.instead) : { ...result, doc: next };
    };
    const kind = graphKind(doc);
    const taken = allDocIds(doc);
    const t = commandsTexts().elements;
    if ((n.box3d !== undefined || n.variant !== undefined) && kind !== 'architecture') {
      return refuse(`add_node: ${t.architectureOnly}`);
    }
    if (n.id !== undefined && !ID_PATTERN.test(n.id)) return refuse(`add_node: ${t.badId(n.id)}`);
    if (n.id !== undefined && taken.has(n.id)) return refuse(`add_node: ${t.idTaken(n.id)}`);
    if (n.shape !== undefined) {
      const entry = catalogEntry(n.shape);
      if (!entry && !isShapeKind(n.shape)) return refuse(`add_node: ${t.noShape(n.shape)}`);
      const freeEntry = entry?.create?.into === 'shape' || (!entry && isShapeKind(n.shape));
      if (freeEntry) {
        if (n.box3d !== undefined || n.variant !== undefined) return refuse(`add_node: ${t.architectureOnlyNotFree}`);
        const fields = entry ? structuredClone(entry.create?.fields ?? {}) : { kind: n.shape as string };
        if (n.kind !== undefined) {
          if (!isShapeKind(n.kind)) return refuse(`add_node: ${t.badKind(n.kind, t.freeShapes, FREE_SHAPE_KINDS.join(', '))}`);
          fields.kind = n.kind;
        }
        const shape = isShapeKind(fields.kind) ? fields.kind : 'rect';
        if (shape === 'icon') {
          if (n.icon === undefined || n.icon === '') return refuse(`add_node: ${t.missingIcon}`);
          const problem = pieceIconProblem(doc, n.icon, ctx);
          if (problem) return refuse(`add_node: ${problem}`);
          fields.icon = n.icon;
        }
        if (shape === 'chart' && (given?.chart === undefined || given.data === undefined)) return refuse(`add_node: ${sceneTexts().data.chartData}`);
        const def = shapeDefaultSize(shape);
        const entrySize = entry?.size ?? def;
        const asked = { ...(n.w === undefined ? {} : { width: n.w }), ...(n.h === undefined ? {} : { height: n.h }) };
        const size =
          shape === 'arrow' || shape === 'icon'
            ? { w: n.w ?? (entrySize.w > 0 ? entrySize.w : def.w), h: n.h ?? entrySize.h }
            : newShapeSize(doc, { kind: shape, fields, ...(n.label === undefined ? {} : { text: n.label }) }, asked, ctx.shared);
        const from = n.x !== undefined && n.y !== undefined ? { x: n.x, y: n.y } : freeSpotFor(doc, ctx.boxes, size, ctx.shared);
        const to = { x: from.x + (n.w ?? size.w), y: from.y + (n.h ?? size.h) };
        const base = entry?.create?.base ?? shape;
        const id = n.id ?? takeId(n.label ?? base, taken);
        const added = addShape(doc, { id, kind: shape, from, to, ...(n.label !== undefined ? { text: n.label } : {}), fields });
        const nextDoc =
          shape === 'arrow' || shape === 'icon' || (n.w !== undefined && n.h !== undefined)
            ? added.doc
            : patchShape(added.doc, added.id, {
                ...(n.w === undefined ? { width: undefined } : {}),
                ...(n.h === undefined ? { height: undefined } : {}),
              });
        const linked = joined(nextDoc, added.id, n, ctx.boxes, ctx.shared);
        if (isRefusal(linked)) return refuse(`add_node: ${linked.refused}`);
        return withFields({ doc: linked, touched: [added.id], summary: commandsTexts().common.added(added.id), selection: { kind: 'shape', ids: [added.id] } });
      }
    }
    if (!kind) {
      const parts = partsOf(doc) !== undefined;
      const type = typeof doc.type === 'string' ? doc.type : commandsTexts().common.untyped;
      return refuse(`add_node: ${t.addNodeNotApplicable(type, parts)}`, [...(parts ? ['part_add'] : []), 'add_node {shape}']);
    }
    if (n.label === undefined) return refuse(`add_node: ${t.missingLabel}`);
    if (n.kind !== undefined && !NODE_KINDS[kind].includes(n.kind)) return refuse(`add_node: ${t.badKind(n.kind, kind, NODE_KINDS[kind].join(', '))}`);
    const id = n.id ?? takeId(n.label, taken, GRAPHS[kind].idSep);
    const into = containerFor(doc, n.parent, 'add_node');
    if (isRefusal(into)) return refuse(into.refused);
    let shapeFields: JsonObject = {};
    let shapeZone = false;
    if (n.shape !== undefined) {
      const entry = catalogEntry(n.shape);
      if (!entry) return refuse(`add_node: ${t.noShape(n.shape)}`);
      if (entry.kind !== kind) return refuse(`add_node: ${t.shapeOfOtherKind(n.shape, entry.kind, kind)}`);
      shapeFields = structuredClone(entry.create?.fields ?? entry.match);
      shapeZone = entry.create?.into === 'zone';
    }
    const pinned = n.x !== undefined && n.y !== undefined ? { x: n.x, y: n.y } : undefined;
    const obj: JsonObject = { id, ...shapeFields };
    if (n.kind !== undefined) obj.kind = n.kind;
    if (!shapeZone) {
      if (n.w !== undefined) obj.w = n.w;
      if (n.h !== undefined) obj.h = n.h;
    }
    if (kind === 'flow' || kind === 'architecture') {
      if (n.tech !== undefined) {
        const wrong = isTech(n.tech) ? undefined : dslTexts().spec.unknownTech(n.tech);
        if (wrong !== undefined) return refuse(`add_node: ${wrong}`);
        obj.tech = n.tech;
      }
      if (n.icon !== undefined) {
        const problem = pieceIconProblem(doc, n.icon, ctx);
        if (problem) return refuse(`add_node: ${problem}`);
        obj.icon = n.icon;
      }
      if (n.sub !== undefined) obj[kind === 'flow' ? 'sub' : 'stereotype'] = n.sub;
    }
    if (kind === 'architecture') {
      if (n.box3d !== undefined) obj.box3d = n.box3d;
      if (n.variant !== undefined) obj.variant = n.variant;
    }
    if (shapeZone) {
      if (n.from !== undefined || n.to !== undefined) return refuse(`add_node: ${t.zoneNotConnectable}`);
      obj.title = n.label;
      const next = produce(doc, (d) => {
        const owner = into.kind === 'zone' ? findZone(d, into.id) : d;
        if (!owner) return;
        const zones = Array.isArray(owner.zones) ? owner.zones : [];
        owner.zones = [...zones, obj];
        if (pinned !== undefined) {
          const positions = isObject(d.positions) ? d.positions : {};
          if (!isObject(d.positions)) d.positions = positions;
          put(positions, id, { x: pinned.x, y: pinned.y });
        }
      });
      return withFields({ doc: next, touched: [id], summary: n.parent ? t.addedIn(id, n.parent) : commandsTexts().common.added(id), selection: { kind: 'zone', id } });
    }
    const inserted = insertNodes(doc, [{ obj, at: pinned ?? { x: 0, y: 0 } }], into);
    if (inserted === doc) return refuse(`add_node: ${t.notAdded(id)}`);
    const labelled = setLabel(inserted, { kind: 'node', id }, n.label).doc;
    const next = joined(pinned ? moveNodes(labelled, { [id]: pinned }) : unpin(labelled, id), id, n, ctx.boxes, ctx.shared);
    if (isRefusal(next)) return refuse(`add_node: ${next.refused}`);
    return withFields({ doc: next, touched: [id], summary: n.parent ? t.addedIn(id, n.parent) : commandsTexts().common.added(id), selection: { kind: 'node', ids: [id] } });
  },
});

/** Top-left where a copy of `ids` goes: the first free spot beside them (reading direction first), as the editor does. */
function besideOrigin(doc: JsonObject, ids: readonly string[], boxes: Record<string, Box>): Point {
  const own = unionBox(ids.flatMap((id) => boxes[id] ?? []));
  if (!own) {
    const pos = isObject(doc.positions) ? doc.positions : {};
    const pinned = unionBox(ids.flatMap((id) => {
      const p = pos[id];
      return isObject(p) && typeof p.x === 'number' && typeof p.y === 'number' ? [{ x: p.x, y: p.y, w: 0, h: 0 }] : [];
    }));
    return pinned ? { x: pinned.x + COPY_OFFSET, y: pinned.y + COPY_OFFSET } : { x: COPY_OFFSET, y: COPY_OFFSET };
  }
  const obstacles = placedIds(doc).flatMap((id) => boxes[id] ?? []);
  return nearSpot(own, own, sidesFor(doc.direction), { boxes: obstacles });
}

/** The container all `ids` share, else the root. */
function sharedContainer(doc: JsonObject, ids: readonly string[]): Container {
  const all = ids.map((id) => containerOf(doc, id));
  const first = all[0];
  return first && all.every((c) => JSON.stringify(c) === JSON.stringify(first)) ? first : { kind: 'root' };
}

const duplicateCommand = defineCommand({
  name: 'duplicate',
  title: 'Duplicar',
  description:
    'Duplica nodos (con las conexiones entre ellos) junto a los originales, en el primer lugar libre, y formas libres; ids nuevos únicos. Igual que Ctrl+D y copiar/pegar en el editor. Un solo paso deshacible.',
  args: z.object({ ids: RefListSchema }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, { ids }, ctx) {
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(targets.refused);
    const nodes: string[] = [];
    const shapes: string[] = [];
    for (const [i, t] of targets.entries()) {
      if (t.kind === 'node') nodes.push(t.id);
      else if (t.kind === 'shape') shapes.push(t.id);
      else return refuse(`duplicate: ${commandsTexts().elements.notDuplicable(ids[i] ?? '')}`);
    }
    let next = doc;
    const madeNodes: string[] = [];
    let moved: Point | undefined;
    let renamed: ReadonlyMap<string, string> | undefined;
    const clip = nodes.length > 0 ? copyPayload(doc, nodes, ctx.boxes, ctx.shared) : undefined;
    if (clip) {
      delete clip.shapes;
      const origin = besideOrigin(doc, nodes, ctx.boxes);
      const copy = pasteClip(pinAll(doc, ctx.boxes), clip, origin, sharedContainer(doc, nodes), ctx.shared);
      next = copy.doc;
      madeNodes.push(...copy.ids);
      renamed = copy.renamed;
      const from = clipBounds(clip);
      if (from) moved = { x: Math.round(origin.x - from.x), y: Math.round(origin.y - from.y) };
    }
    const copies = duplicateShapes(next, [...shapes, ...tiesWithin(doc, [...nodes, ...shapes])], moved, renamed);
    next = copies.doc;
    const made = [...madeNodes, ...copies.ids];
    const selection = selectionOfParts({ nodes: madeNodes, shapes: copies.ids });
    return edited(doc, next, made, commandsTexts().elements.duplicated([...nodes, ...shapes].join(', '), made.join(', ')), selection);
  },
});

export const pasteCommand = defineCommand({
  name: 'paste',
  title: 'Pegar nodos',
  description:
    'Pega los nodos y las formas libres copiados en el editor (texto del portapapeles open-arch-kit/nodes@1) con ids nuevos y las conexiones entre ellos, más lo que usan del archivo y que falte aquí (estilos, colores, animaciones, paquetes e iconos propios); la esquina superior izquierda de la copia queda en x, y. Un solo paso deshacible.',
  args: z.object({
    clip: z.string().min(1).describe('Texto del portapapeles del editor.'),
    x: z.number().describe('Esquina superior izquierda de la copia (px).'),
    y: z.number(),
    into: z.string().optional().describe('Carril, zona, estado compuesto o namespace donde pegar (default: la raíz).'),
  }),
  scope: 'diagram',
  types: POSITIONED,
  needs: { boxes: true },
  run(doc, { clip: text, x, y, into }, ctx) {
    const clip = parseClip(text);
    if (!clip) return refuse(`paste: ${commandsTexts().elements.notClip}`);
    const target = containerFor(doc, into, 'paste');
    if (isRefusal(target)) return refuse(target.refused);
    const r = pasteClip(pinAll(doc, ctx.boxes), clip, { x, y }, target, ctx.shared);
    const made = [...r.ids, ...r.shapes];
    if (made.length === 0) return refuse(commandsTexts().elements.pasteOtherType);
    return edited(doc, r.doc, made, commandsTexts().elements.pasted(made.join(', ')), selectionOfParts({ nodes: r.ids, shapes: r.shapes }));
  },
});

interface Removal {
  parts: string[];
  edges: number[];
  nodes: string[];
  zones: string[];
  lanes: string[];
  shapes: string[];
  comments: string[];
}

function removalOf(targets: readonly Target[]): Removal | Refusal {
  const r: Removal = { parts: [], edges: [], nodes: [], zones: [], lanes: [], shapes: [], comments: [] };
  for (const t of targets) {
    if (t.kind === 'part' && t.path === '') return { refused: commandsTexts().common.deleteRoot };
    if (t.kind === 'part') r.parts.push(t.path);
    else if (t.kind === 'edge') r.edges.push(t.index);
    else if (t.kind === 'node' || t.kind === 'note') r.nodes.push(t.id);
    else if (t.kind === 'zone') r.zones.push(t.id);
    else if (t.kind === 'lane') r.lanes.push(t.id);
    else if (t.kind === 'shape') r.shapes.push(t.id);
    else r.comments.push(t.id);
  }
  return r;
}

/** Drawings made of parts know what goes with a part, such as the section that is left without tasks. */
const removeParts = (doc: JsonObject, paths: readonly string[]): JsonObject => partsOf(doc)?.remove(doc, paths) ?? deleteRaw(doc, paths);

/**
 * The web delete: nodes take their edges, positions and memberships; zones and lanes hand their contents over (a
 * composite state goes with what it holds); comments pinned on what is gone stay where they were.
 */
function removeTargets(doc: JsonObject, r: Removal): JsonObject {
  let next = r.parts.length > 0 ? removeParts(doc, r.parts) : doc;
  for (const index of [...new Set(r.edges)].sort((a, b) => b - a)) next = removeSelection(next, { kind: 'edge', index });
  if (r.nodes.length > 0) next = removeSelection(next, { kind: 'node', ids: r.nodes });
  for (const id of r.zones) next = removeSelection(next, { kind: 'zone', id });
  for (const id of r.lanes) next = removeSelection(next, { kind: 'lane', id });
  next = removeShapes(next, r.shapes);
  for (const id of r.comments) next = removeComment(next, id);
  return detachOrphans(next, doc);
}

const deleteCommand = defineCommand({
  name: 'delete',
  title: 'Borrar elementos',
  description:
    'Borra nodos, conexiones, zonas, carriles, formas o comentarios como el editor: un nodo se lleva sus conexiones y su posición; una zona o un carril entrega su contenido (un estado compuesto se borra con lo que tiene); los comentarios sobre lo borrado quedan en su lugar. Un solo paso deshacible.',
  args: z.object({ ids: RefListSchema }),
  scope: 'diagram',
  run(doc, { ids }) {
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(targets.refused);
    const removal = removalOf(targets);
    if (isRefusal(removal)) return refuse(removal.refused);
    const touched = targets.map((t) => targetRef(doc, t));
    return edited(doc, removeTargets(doc, removal), touched, commandsTexts().common.removed(ids.join(', ')), { kind: 'none' });
  },
});

const renameCommand = defineCommand({
  name: 'rename',
  title: 'Renombrar id',
  description:
    'Cambia el id de un nodo, zona o carril; sus conexiones, carriles, posiciones, comentarios y pasos de animación lo siguen. Un solo paso deshacible.',
  args: z.object({ id: RefSchema, to: z.string().min(1).describe('Id nuevo (letras, números, _ . -).') }),
  scope: 'diagram',
  types: POSITIONED,
  run(doc, args) {
    const t = resolveRef(doc, args.id);
    if (isRefusal(t)) return refuse(t.refused);
    if (t.kind !== 'node' && t.kind !== 'zone' && t.kind !== 'lane') return refuse(`rename: ${commandsTexts().elements.notRenamable(args.id)}`);
    const to = args.to.trim();
    const error = idError(doc, t.id, to);
    if (error) return refuse(error);
    const next = retargetRefs(renameId(doc, t.id, to), t.id, to);
    const selection: Selection = t.kind === 'node' ? { kind: 'node', ids: [to] } : { kind: t.kind, id: to };
    return edited(doc, next, [to], commandsTexts().elements.renamed(t.id, to), selection);
  },
});

const Nullable = <T extends z.ZodType>(schema: T, what: string) => schema.nullable().optional().describe(`${what} null lo quita.`);

const ClassSchema = z.union([z.string().min(1), z.array(z.string().min(1))], { error: () => lookTexts().classValue });

const StyleShape = {
  class: Nullable(ClassSchema, 'Estilos .nombre del archivo que lleva el elemento (style_rule los crea): un nombre o una lista; reemplaza los que tenía.'),
  fill: Nullable(
    z.union([NamedPaintSchema, ShapeFillSchema], { error: () => lookTexts().paint }),
    'Relleno del nodo: paleta, #rrggbb o un color del archivo. En una forma libre un color activa el relleno; true y false solo lo activan o lo quitan.',
  ),
  fillTo: Nullable(NamedPaintSchema, 'Segundo color del relleno del nodo, para un degradado que empieza en fill.'),
  fillAngle: Nullable(GradientAngleSchema, 'Hacia dónde va el degradado, en grados de 0 a 360 (90 = de arriba abajo, el de siempre).'),
  stroke: Nullable(NamedPaintSchema, 'Borde del nodo: paleta, #rrggbb o un color del archivo.'),
  z: Nullable(ZSchema, 'Orden de apilado de nodos y formas libres: entero de -1000000 a 1000000 (0 por defecto, mayor = más al frente).'),
  color: Nullable(NamedPaintSchema, 'Color de la conexión, relación o forma libre: paleta, #rrggbb o un color del archivo.'),
  route: Nullable(EdgeRouteSchema, 'Trazado de la conexión, relación o flecha libre: ortho, curved o straight.'),
  line: Nullable(EdgeLineSchema, 'Línea de la conexión, de la forma libre o del borde del nodo.'),
  dash: Nullable(DashSchema, 'Rayas propias de la línea: [raya, hueco, …], de 2 a 6 números de 0.5 a 64. Manda sobre line. No en relaciones er ni de clase.'),
  weight: Nullable(EdgeWeightSchema, 'Grosor de la conexión, relación, forma libre o borde del nodo: thin, normal, thick o un número de 0.5 a 24.'),
  opacity: Nullable(OpacitySchema, 'Opacidad de 0 a 1.'),
  radius: Nullable(z.number().min(0).max(999), 'Radio de las esquinas: 0 a 64 en un nodo, 0 a 999 en una forma libre.'),
  start: Nullable(EdgeMarkerSchema, 'Extremo inicial de la conexión o de la forma libre.'),
  end: Nullable(EdgeMarkerSchema, 'Extremo final de la conexión o de la forma libre.'),
  headSize: Nullable(HeadSizeSchema, 'Tamaño de las puntas de la conexión, relación o flecha libre: 0.5 a 4 veces.'),
  direction: Nullable(FreeDirectionSchema, 'Dirección de una forma libre: right, left, up o down.'),
  fixed: Nullable(z.boolean(), 'Mantiene la proporción de una forma libre al redimensionar.'),
  preset: Nullable(z.string().min(1), 'Preset de conexión (list_shapes): aplica su tipo o estilo.'),
  fromCard: Nullable(z.string(), 'Multiplicidad en el origen de la conexión.'),
  toCard: Nullable(z.string(), 'Multiplicidad en el destino de la conexión.'),
  fromRole: Nullable(z.string(), 'Rol en el origen de la conexión.'),
  toRole: Nullable(z.string(), 'Rol en el destino de la conexión.'),
  relation: Nullable(ClassRelationKindSchema, 'Tipo de relación UML en una relación de clase.'),
  status: Nullable(StatusSchema, 'Estado: exist, prop (propuesto, ámbar), risk (riesgo, rojo), open.'),
  textColor: Nullable(NamedPaintSchema, 'Color del texto del nodo o de la forma libre.'),
  font: Nullable(FontSchema, 'Fuente: sans, serif, mono o hand.'),
  fontSize: Nullable(FontSizeSchema, 'Tamaño del texto (8 a 48).'),
  align: Nullable(TextAlignSchema, 'Alineación horizontal del texto.'),
  valign: Nullable(TextVAlignSchema, 'Alineación vertical del texto.'),
  shadow: Nullable(ShadowSchema, 'Sombra del nodo o de la forma libre: none (sin sombra, ni la del tema), soft, deep o hard.'),
  shadowColor: Nullable(NamedPaintSchema, 'Color de la sombra. Este y los cuatro que siguen cambian la sombra; sin shadow, parten de soft.'),
  shadowX: Nullable(ShadowShiftSchema('shadowX'), 'Cuánto cae la sombra a la derecha, de -64 a 64 px.'),
  shadowY: Nullable(ShadowShiftSchema('shadowY'), 'Cuánto cae la sombra hacia abajo, de -64 a 64 px.'),
  shadowBlur: Nullable(ShadowBlurSchema, 'Desenfoque de la sombra, de 0 a 64 px.'),
  shadowOpacity: Nullable(ShadowOpacitySchema, 'Opacidad de la sombra, de 0 a 1.'),
  motion: Nullable(LineMotionSchema, 'Movimiento que el elemento tiene siempre: none (quieto) o el nombre de una animación del archivo (motion_define); en conexiones y flechas libres, también dashes, dot o glow.'),
  speed: Nullable(ArrowSpeedSchema, 'Velocidad de dashes, dot, glow o carry: slow, normal o fast. No va con una animación del archivo.'),
  travel: Nullable(TravelSchema, 'Sentido de dashes, dot o carry: forward, back o both (va y vuelve).'),
  carry: Nullable(CarrySchema, 'Paquete del archivo (packet_define) que pasa siempre por la conexión o relación. No va con motion dot.'),
  every: Nullable(EverySchema, 'Cada cuántos ms sale un paquete de carry: 200 a 60000 (1200 por defecto).'),
  figure: Nullable(z.enum(FIGURES), 'Silueta, sin cambiar qué es.'),
  subColor: Nullable(NamedPaintSchema, 'Color de los textos secundarios.'),
  iconColor: Nullable(NamedPaintSchema, 'Color del icono.'),
  iconFill: Nullable(NamedPaintSchema, 'Fondo del recuadro del icono.'),
  titleFill: Nullable(NamedPaintSchema, 'Fondo del título de una zona.'),
  titleCase: Nullable(z.enum(TITLE_CASES), 'Letras del título de una zona: mayúsculas o como está escrito.'),
  titlePlace: Nullable(z.enum(TITLE_PLACES), 'Lugar del título de una zona.'),
  labelAt: Nullable(z.number().min(0).max(1), 'Lugar del texto de un mensaje de sequence en su línea: 0 inicio, 1 fin.'),
  glow: Nullable(z.number().min(0).max(PIECE_GLOW_MAX), `Luz alrededor: 0 a ${PIECE_GLOW_MAX} px.`),
  glowColor: Nullable(NamedPaintSchema, 'Color de la luz.'),
  rotate: Nullable(z.number().min(-PIECE_TURN_MAX).max(PIECE_TURN_MAX), 'Giro en grados.'),
  scale: Nullable(z.number().min(PIECE_SCALE_MIN).max(PIECE_SCALE_MAX), `Tamaño con que se dibuja: ${PIECE_SCALE_MIN} a ${PIECE_SCALE_MAX} veces.`),
  shiftX: Nullable(z.number().min(-PIECE_SHIFT_MAX).max(PIECE_SHIFT_MAX), 'Px a la derecha; las conexiones lo siguen.'),
  shiftY: Nullable(z.number().min(-PIECE_SHIFT_MAX).max(PIECE_SHIFT_MAX), 'Px hacia abajo, igual.'),
  corner: Nullable(z.number().min(0).max(CORNER_MAX), `Radio de las esquinas de la línea: 0 a ${CORNER_MAX}.`),
  labelFill: Nullable(NamedPaintSchema, 'Fondo de la etiqueta.'),
  labelStroke: Nullable(NamedPaintSchema, 'Borde de la etiqueta.'),
  labelColor: Nullable(NamedPaintSchema, 'Texto de la etiqueta.'),
  labelFont: Nullable(FontSchema, 'Fuente de la etiqueta.'),
  labelSize: Nullable(FontSizeSchema, 'Tamaño de la etiqueta (8 a 48).'),
};

type StyleKey = keyof typeof StyleShape;
type FieldValue = string | number | boolean | string[] | number[] | null;
type StyleFields = { [K in StyleKey]?: FieldValue | undefined };

/** The kinds of elements that take different fields. In a drawing without boxes, `piece` has a look, `link` is one of its lines, and `part` is anything else. */
type StyledKind = 'node' | 'composite' | 'edge' | 'classRelation' | 'erRelation' | 'shape' | 'arrow' | 'zone' | 'piece' | 'link' | 'message' | 'part';

const RELATION_FIELDS: readonly StyleKey[] = ['fromCard', 'toCard', 'fromRole', 'toRole', 'preset'];
const SHAPE_FIELDS: readonly StyleKey[] = ['class', 'fill', 'z', 'radius', 'start', 'end', 'direction', 'fixed'];
/** The look that each kind takes (`lookKeys`), and what else can be changed here. */
const STYLED: Record<StyledKind, { role?: DressRole; more: readonly StyleKey[] }> = {
  node: { role: 'node', more: ['class', 'z', 'status'] },
  composite: { role: 'node', more: ['class', 'z', 'status', ...TITLE_KEYS] },
  edge: { role: 'edge', more: ['class', ...RELATION_FIELDS] },
  classRelation: { role: 'relation', more: ['class', ...RELATION_FIELDS, 'relation'] },
  erRelation: { role: 'relation', more: ['class', 'fromCard', 'toCard', 'status'] },
  shape: { role: 'shape', more: SHAPE_FIELDS },
  arrow: { role: 'arrow', more: SHAPE_FIELDS },
  zone: { role: 'zone', more: ['class'] },
  piece: { role: 'piece', more: ['class', 'status'] },
  link: { role: 'link', more: ['class', 'status'] },
  message: { role: 'link', more: ['class', 'status', 'labelAt'] },
  part: { more: ['status'] },
};
const isStyleKey = (key: string): key is StyleKey => Object.hasOwn(StyleShape, key);
const STYLE_KEYS: readonly StyleKey[] = Object.keys(StyleShape).filter(isStyleKey);
const fieldsOf = (kind: StyledKind): StyleKey[] => {
  const { role, more } = STYLED[kind];
  return [...new Set([...more, ...(role === undefined ? [] : lookKeys(role).filter(isStyleKey))])];
};
/** Those whose corners end where the ones of a style do. */
const BOXED: readonly StyledKind[] = ['node', 'composite', 'zone', 'piece'];
/** They get another field, or more than one. */
const TURNED: readonly StyleKey[] = ['preset', 'relation'];

const helpText = (): string => {
  const list = (kind: StyledKind): string => fieldsOf(kind).join(', ');
  return commandsTexts().elements.styleHelp({ node: list('node'), edge: list('edge'), classRelation: list('classRelation'), erRelation: list('erRelation'), shape: list('shape'), arrow: list('arrow'), zone: list('zone'), piece: list('piece'), link: list('link') });
};

/** What a part of a drawing without boxes is: some of them have a look, and the rest only a status. */
function partKind(doc: JsonObject, path: string): StyledKind {
  const role = pieceRole(doc, path);
  if (role === 'link' && doc.type === 'sequence') return 'message';
  return role === 'zone' || role === 'piece' || role === 'link' ? role : 'part';
}

function kindOf(doc: JsonObject, t: Target): StyledKind | undefined {
  const type = graphKind(doc);
  if (t.kind === 'shape') return findShape(doc, t.id)?.kind === 'arrow' ? 'arrow' : 'shape';
  if (type === undefined) return t.kind === 'part' ? partKind(doc, t.path) : undefined;
  if (t.kind === 'zone' || t.kind === 'lane') return type === 'state' ? 'composite' : 'zone';
  if (t.kind === 'node') return 'node';
  if (t.kind !== 'edge') return undefined;
  return type === 'class' ? 'classRelation' : type === 'er' ? 'erRelation' : 'edge';
}

interface StyleResult {
  fields: Record<string, FieldValue>;
  used: Set<StyleKey>;
}

/** The style fields that apply to a kind of element; `null` clears a field. */
function styleFor(kind: StyledKind, style: StyleFields): StyleResult {
  const { role, more } = STYLED[kind];
  const fields: Record<string, FieldValue> = {};
  const used = new Set<StyleKey>(fieldsOf(kind).filter((key) => TURNED.includes(key) && style[key] !== undefined));
  const preset = used.has('preset') && typeof style.preset === 'string' ? edgePreset(style.preset) : undefined;
  if (kind === 'classRelation') {
    if (preset?.relation) fields.kind = preset.relation;
    if (style.relation !== undefined) fields.kind = style.relation;
  } else if (preset?.edge) {
    for (const [key, value] of Object.entries(preset.edge)) if (value !== undefined) fields[key] = value;
  }
  for (const key of fieldsOf(kind)) {
    const value = style[key];
    if (value === undefined || TURNED.includes(key)) continue;
    if (value !== null && !more.includes(key) && role !== undefined && !takesLook(role, key, value)) continue;
    fields[key] = value;
    used.add(key);
  }
  if ((kind === 'shape' || kind === 'arrow') && typeof style.fill === 'string') {
    fields.fill = true;
    if (style.color === undefined) fields.color = style.fill;
  }
  return { fields, used };
}

const toPatch = (fields: Record<string, FieldValue>): Patch => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v ?? undefined]));

function patchTarget(doc: JsonObject, t: Target, patch: Patch): JsonObject {
  switch (t.kind) {
    case 'node':
      return patchNode(doc, t.id, patch);
    case 'zone':
      return patchZone(doc, t.id, patch);
    case 'lane':
      return patchLane(doc, t.id, patch);
    case 'edge':
      return patchEdge(doc, t.index, patch);
    case 'shape':
      return patchShape(doc, t.id, patch);
    case 'part':
      return patchAt(doc, t.path, patch);
    default:
      return doc;
  }
}

/** Fields that depend on another one of the same element, or on what an animation changes. */
const MOVING: readonly StyleKey[] = ['motion', 'speed', 'carry'];

const styleCommand = defineCommand({
  name: 'style',
  title: 'Estilo',
  description:
    'Cambia el aspecto de elementos. Un color es de la paleta (teal, green, amber, red, gray, blue), #rrggbb o un nombre de los colores del archivo (style_rule set_color). Nodos, conexiones, relaciones y formas libres: class (nombre o lista de estilos del archivo; style_rule los crea) y opacity 0-1. Nodos (flow, architecture, state, er, class): fill, fillTo y fillAngle (degradado), stroke, line, dash y weight del borde, radius 0-64, z (entero de apilado, 0 por defecto, mayor = más al frente; compartido con las formas libres), status. Texto de nodos y formas libres: textColor, font sans|serif|mono|hand, fontSize 8-48, align left|center|right, valign top|middle|bottom. Sombra de nodos y formas libres: shadow none|soft|deep|hard, y shadowColor, shadowX, shadowY, shadowBlur y shadowOpacity para cambiarla. Conexiones (flow, architecture, state): route ortho|curved|straight, line solid|dashed|dotted, dash [raya, hueco, …], weight thin|normal|thick o 0.5-24, color, start y end (marcadores), headSize 0.5-4, fromCard, toCard, fromRole, toRole y preset (list_shapes). Relaciones de clase: route ortho|curved|straight, color, weight, headSize, preset, relation (tipo UML), fromCard, toCard, fromRole y toRole. Relaciones er: route ortho|curved|straight, color, weight, headSize, fromCard y toCard. Formas libres: color, fill (color, true o false), radius, line, dash, weight, start, end, direction, fixed; en flechas libres (incluidas las del catálogo conn-*), route ortho|curved|straight y headSize. Movimiento que un elemento tiene siempre: motion, con none o el nombre de una animación del archivo (motion_define); en conexiones, relaciones y flechas libres, también dashes|dot|glow, con speed slow|normal|fast y travel forward|back|both. En conexiones y relaciones, carry (un paquete de packet_define que pasa siempre) y every (cada cuántos ms). Lo que pasa en un momento va en animation_edit. Zonas, carriles, namespaces y secciones: fill, fillTo, stroke, line, dash, weight, radius, opacity, sombra, textColor, subColor, font, fontSize y title*. Las piezas de sequence, gantt, mindmap, gitgraph, chart, wireframe, sankey y topic toman lo mismo que un nodo, menos z; sus mensajes y flujos, color, line, dash, weight y opacity. En todos los tipos: figure cambia la silueta; glow y glowColor le dan luz; scale, rotate, shiftX y shiftY la agrandan, giran y corren. En una línea, corner redondea sus esquinas y label* viste su etiqueta. El fondo de la página va en style_rule; un aspecto completo, en look_apply. null quita el campo. Para cambiar quién queda encima de quién usa mejor order: calcula los z por ti.',
  args: z.object({ ids: RefListSchema, ...StyleShape }),
  scope: 'diagram',
  run(doc, { ids, class: classes, ...rest }, ctx) {
    const names = [classes ?? []].flat().map((name) => name.replace(/^\./, ''));
    const style: StyleFields = { ...rest, ...(classes === undefined ? {} : { class: classValue(names) ?? null }) };
    const t = commandsTexts().elements;
    const given = STYLE_KEYS.filter((k) => style[k] !== undefined);
    if (given.length === 0) return refuse(`style: ${t.styleMissing(helpText())}`);
    if (typeof style.preset === 'string' && !edgePreset(style.preset)) return refuse(`style: ${commandsTexts().edges.noPreset(style.preset)}`);
    const definitions = definitionsSeen(doc, ctx.shared);
    const badClass = names.map((name) => classIssue(name, definitions.styles)).find((issue) => issue !== undefined);
    const problem = nameProblem(style, definitions) ?? (badClass === undefined ? undefined : `class: ${badClass}`);
    if (problem) return refuse(`style: ${problem}`);
    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(targets.refused);
    const used = new Set<StyleKey>();
    let next = doc;
    const touched: string[] = [];
    const kinds = new Set<StyledKind>();
    for (const t of targets) {
      const kind = kindOf(doc, t);
      if (kind === undefined) continue;
      kinds.add(kind);
      const { fields, used: applied } = styleFor(kind, style);
      for (const k of applied) used.add(k);
      if (Object.keys(fields).length === 0) continue;
      next = patchTarget(next, t, toPatch(fields));
      touched.push(targetRef(doc, t));
    }
    const isForLines = typeof style.motion === 'string' && !isBoxMotion(style.motion) && !used.has('motion') && (kinds.has('node') || kinds.has('composite') || kinds.has('shape') || kinds.has('piece'));
    if (isForLines) return refuse(`style: ${lookTexts().boxMotion}`);
    const unused = given.filter((k) => !used.has(k));
    const type = typeof doc.type === 'string' ? doc.type : commandsTexts().common.thisDocument;
    if (unused.length > 0) return refuse(`style: ${t.styleUnused(unused.join(', '), ids.join(', '), type, helpText())}`);
    const wrong = (BOXED.some((kind) => kinds.has(kind)) && typeof style.radius === 'number' ? valueProblem('radius', style.radius) : undefined) ?? (kinds.has('erRelation') ? cardinalityProblem(style) : undefined) ?? (MOVING.some((k) => style[k] !== undefined) ? newProblem(doc, next, ctx.shared) : undefined);
    if (wrong !== undefined) return refuse(`style: ${wrong}`);
    return edited(doc, next, touched, t.styled(ids.join(', ')));
  },
});

export const ELEMENT_COMMANDS = [addNodeCommand, duplicateCommand, pasteCommand, deleteCommand, renameCommand, styleCommand, ...FIELD_COMMANDS];
