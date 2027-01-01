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
  patchElements,
  patchShape,
  pinAll,
  selectionOfParts,
  placedIds,
  produce,
  put,
  removeComments,
  removeEdges,
  removeLanes,
  removeSelection,
  removeShapes,
  removeZones,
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
import { pieceRoles } from 'oak-format/engine/model/look/pieces.js';
import { CORNER_MAX, PIECE_GLOW_MAX, PIECE_SCALE_MAX, PIECE_SCALE_MIN, PIECE_SHIFT_MAX, PIECE_TURN_MAX } from 'oak-format/engine/model/limits.js';
import { FIGURES, TITLE_CASES, TITLE_PLACES } from 'oak-format/engine/model/kinds.js';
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
import { containerFor } from './container.js';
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
  title: 'Add node',
  description: `Add a node to a diagram with nodes (${POSITIONED.join(', ')}) or a free shape (shape with create.into = shape) to any diagram type. Nodes accept lane/zone/namespace/composite state, position and connections; free shapes go in shapes. architecture accepts variant (default, soft, dark, ext, prop, risk) and box3d; other types refuse them. The id comes from the label if not given. To change a field later use set_fields; for text use set_text.`,
  args: z.object({
    label: z.string().min(1).optional().describe('Text of the node or free shape (title in architecture). Optional on free shapes.'),
    id: z.string().optional().describe('New id (default: derived from label).'),
    kind: z.string().optional().describe(KIND_HELP),
    shape: z.string().optional().describe('Id from the shape catalog (list_shapes): on a node it merges its fields; if it is free it creates a free shape in any diagram.'),
    tech: z.string().optional().describe('Catalog key (list_tech, find_icons_for): sets icon and stereotype. flow and architecture.'),
    icon: z.string().optional().describe('Icon (list_icons, find_icons_for). flow and architecture.'),
    sub: z.string().optional().describe('Subtitle (flow) or stereotype (architecture).'),
    variant: z.enum(ARCH_VARIANTS, { error: () => commandsTexts().elements.badVariant }).optional().describe('Variant of the architecture node: default, soft, dark, ext, prop or risk. architecture only.'),
    box3d: z.boolean().optional().describe('Draw the architecture node as a 3D box. architecture only.'),
    parent: z.string().optional().describe('Id of the lane (flow), zone (architecture), namespace (class) or composite state (state).'),
    x: z.number().optional().describe('Fixed position (top-left corner, px). With y.'),
    y: z.number().optional(),
    w: z.number().positive().max(NODE_SIDE_MAX).optional().describe('Width of the node or free shape (px).'),
    h: z.number().positive().max(NODE_SIDE_MAX).optional().describe('Height of the node or free shape (px).'),
    from: z.string().optional().describe('Connect from this node to the new one.'),
    to: z.string().optional().describe('Connect the new one to this node.'),
    edgeLabel: z.string().optional().describe('Label of the new connections.'),
    fields: z.record(z.string(), JsonValueSchema).optional().describe('More fields of the new element, those of set_fields. A chart shape needs chart and data.'),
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
  title: 'Duplicate',
  description:
    'Duplicate nodes (with the connections between them) next to the originals, in the first free spot, and free shapes; new unique ids. Same as Ctrl+D and copy/paste in the editor. One undoable step.',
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
  title: 'Paste nodes',
  description:
    'Paste the nodes and free shapes copied in the editor (clipboard text open-arch-kit/nodes@1) with new ids and the connections between them, plus what they use from the file and is missing here (styles, colors, animations, packets and custom icons); the top-left corner of the copy goes to x, y. One undoable step.',
  args: z.object({
    clip: z.string().min(1).describe('Clipboard text of the editor.'),
    x: z.number().describe('Top-left corner of the copy (px).'),
    y: z.number(),
    into: z.string().optional().describe('Lane, zone, composite state or namespace to paste into (default: the root).'),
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
  next = removeEdges(next, r.edges);
  if (r.nodes.length > 0) next = removeSelection(next, { kind: 'node', ids: r.nodes });
  next = removeLanes(removeZones(next, r.zones), r.lanes);
  next = removeComments(removeShapes(next, r.shapes), r.comments);
  return detachOrphans(next, doc);
}

const deleteCommand = defineCommand({
  name: 'delete',
  title: 'Delete elements',
  description:
    'Delete nodes, connections, zones, lanes, shapes or comments like the editor: a node takes its connections and its position with it; a zone or a lane hands over its content (a composite state is deleted with what it holds); comments on what is deleted stay where they were. One undoable step.',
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
  title: 'Rename id',
  description:
    'Change the id of a node, zone or lane; its connections, lanes, positions, comments and animation steps follow it. One undoable step.',
  args: z.object({ id: RefSchema, to: z.string().min(1).describe('New id (letters, digits, _ . -).') }),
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

const Nullable = <T extends z.ZodType>(schema: T, what: string) => schema.nullable().optional().describe(`${what} null removes it.`);

const ClassSchema = z.union([z.string().min(1), z.array(z.string().min(1))], { error: () => lookTexts().classValue });

const StyleShape = {
  class: Nullable(ClassSchema, '.name styles of the file that the element carries (style_rule creates them): a name or a list; replaces the ones it had.'),
  fill: Nullable(
    z.union([NamedPaintSchema, ShapeFillSchema], { error: () => lookTexts().paint }),
    'Node fill: palette, #rrggbb or a color of the file. On a free shape a color turns the fill on; true and false only turn it on or off.',
  ),
  fillTo: Nullable(NamedPaintSchema, 'Second fill color of the node, for a gradient that starts at fill.'),
  fillAngle: Nullable(GradientAngleSchema, 'Where the gradient goes, in degrees from 0 to 360 (90 = top to bottom, the default).'),
  stroke: Nullable(NamedPaintSchema, 'Node border: palette, #rrggbb or a color of the file.'),
  z: Nullable(ZSchema, 'Stacking order of nodes and free shapes: integer from -1000000 to 1000000 (default 0, higher = closer to the front).'),
  color: Nullable(NamedPaintSchema, 'Color of the connection, relation or free shape: palette, #rrggbb or a color of the file.'),
  route: Nullable(EdgeRouteSchema, 'Path of the connection, relation or free arrow: ortho, curved or straight.'),
  line: Nullable(EdgeLineSchema, 'Line of the connection, the free shape or the node border.'),
  dash: Nullable(DashSchema, 'Custom dashes of the line: [dash, gap, …], 2 to 6 numbers from 0.5 to 64. Overrides line. Not on er or class relations.'),
  weight: Nullable(EdgeWeightSchema, 'Thickness of the connection, relation, free shape or node border: thin, normal, thick or a number from 0.5 to 24.'),
  opacity: Nullable(OpacitySchema, 'Opacity from 0 to 1.'),
  radius: Nullable(z.number().min(0).max(999), 'Corner radius: 0 to 64 on a node, 0 to 999 on a free shape.'),
  start: Nullable(EdgeMarkerSchema, 'Start end of the connection or free shape.'),
  end: Nullable(EdgeMarkerSchema, 'Final end of the connection or free shape.'),
  headSize: Nullable(HeadSizeSchema, 'Arrowhead size of the connection, relation or free arrow: 0.5 to 4 times.'),
  direction: Nullable(FreeDirectionSchema, 'Direction of a free shape: right, left, up or down.'),
  fixed: Nullable(z.boolean(), 'Keep the proportion of a free shape when resizing.'),
  preset: Nullable(z.string().min(1), 'Connection preset (list_shapes): applies its type or style.'),
  fromCard: Nullable(z.string(), 'Multiplicity at the source of the connection.'),
  toCard: Nullable(z.string(), 'Multiplicity at the target of the connection.'),
  fromRole: Nullable(z.string(), 'Role at the source of the connection.'),
  toRole: Nullable(z.string(), 'Role at the target of the connection.'),
  relation: Nullable(ClassRelationKindSchema, 'UML relation type in a class relation.'),
  status: Nullable(StatusSchema, 'Status: exist, prop (proposed, amber), risk (red), open.'),
  textColor: Nullable(NamedPaintSchema, 'Text color of the node or free shape.'),
  font: Nullable(FontSchema, 'Font: sans, serif, mono or hand.'),
  fontSize: Nullable(FontSizeSchema, 'Text size (8 to 48).'),
  align: Nullable(TextAlignSchema, 'Horizontal text alignment.'),
  valign: Nullable(TextVAlignSchema, 'Vertical text alignment.'),
  shadow: Nullable(ShadowSchema, 'Shadow of the node or free shape: none (no shadow, not even the theme one), soft, deep or hard.'),
  shadowColor: Nullable(NamedPaintSchema, 'Shadow color. This one and the next four change the shadow; without shadow, they start from soft.'),
  shadowX: Nullable(ShadowShiftSchema('shadowX'), 'How far the shadow falls to the right, from -64 to 64 px.'),
  shadowY: Nullable(ShadowShiftSchema('shadowY'), 'How far the shadow falls downward, from -64 to 64 px.'),
  shadowBlur: Nullable(ShadowBlurSchema, 'Shadow blur, from 0 to 64 px.'),
  shadowOpacity: Nullable(ShadowOpacitySchema, 'Shadow opacity, from 0 to 1.'),
  motion: Nullable(LineMotionSchema, 'Motion that the element always has: none (still) or the name of an animation of the file (motion_define); on connections and free arrows, also dashes, dot or glow.'),
  speed: Nullable(ArrowSpeedSchema, 'Speed of dashes, dot, glow or carry: slow, normal or fast. Not used with an animation of the file.'),
  travel: Nullable(TravelSchema, 'Direction of dashes, dot or carry: forward, back or both (goes and returns).'),
  carry: Nullable(CarrySchema, 'Packet of the file (packet_define) that always moves through the connection or relation. Not used with motion dot.'),
  every: Nullable(EverySchema, 'How many ms between packets of carry: 200 to 60000 (default 1200).'),
  figure: Nullable(z.enum(FIGURES), 'Outline, without changing what it is.'),
  subColor: Nullable(NamedPaintSchema, 'Color of the secondary texts.'),
  iconColor: Nullable(NamedPaintSchema, 'Icon color.'),
  iconFill: Nullable(NamedPaintSchema, 'Background of the icon box.'),
  titleFill: Nullable(NamedPaintSchema, 'Background of a zone title.'),
  titleCase: Nullable(z.enum(TITLE_CASES), 'Letter case of a zone title: uppercase or as written.'),
  titlePlace: Nullable(z.enum(TITLE_PLACES), 'Place of a zone title.'),
  labelAt: Nullable(z.number().min(0).max(1), 'Place of the text of a sequence message on its line: 0 start, 1 end.'),
  glow: Nullable(z.number().min(0).max(PIECE_GLOW_MAX), `Glow around: 0 to ${PIECE_GLOW_MAX} px.`),
  glowColor: Nullable(NamedPaintSchema, 'Color of the glow.'),
  rotate: Nullable(z.number().min(-PIECE_TURN_MAX).max(PIECE_TURN_MAX), 'Rotation in degrees.'),
  scale: Nullable(z.number().min(PIECE_SCALE_MIN).max(PIECE_SCALE_MAX), `Size it is drawn with: ${PIECE_SCALE_MIN} to ${PIECE_SCALE_MAX} times.`),
  shiftX: Nullable(z.number().min(-PIECE_SHIFT_MAX).max(PIECE_SHIFT_MAX), 'Px to the right; connections follow it.'),
  shiftY: Nullable(z.number().min(-PIECE_SHIFT_MAX).max(PIECE_SHIFT_MAX), 'Px downward, same.'),
  corner: Nullable(z.number().min(0).max(CORNER_MAX), `Corner radius of the line: 0 to ${CORNER_MAX}.`),
  labelFill: Nullable(NamedPaintSchema, 'Label background.'),
  labelStroke: Nullable(NamedPaintSchema, 'Label border.'),
  labelColor: Nullable(NamedPaintSchema, 'Label text.'),
  labelFont: Nullable(FontSchema, 'Label font.'),
  labelSize: Nullable(FontSizeSchema, 'Label size (8 to 48).'),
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
function partKind(doc: JsonObject, role: DressRole | undefined): StyledKind {
  if (role === 'link' && doc.type === 'sequence') return 'message';
  return role === 'zone' || role === 'piece' || role === 'link' ? role : 'part';
}

function kindOf(doc: JsonObject, t: Target, roles: ReadonlyMap<string, DressRole>): StyledKind | undefined {
  const type = graphKind(doc);
  if (t.kind === 'shape') return findShape(doc, t.id)?.kind === 'arrow' ? 'arrow' : 'shape';
  if (type === undefined) return t.kind === 'part' ? partKind(doc, roles.get(t.path)) : undefined;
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

/** Fields that depend on another one of the same element, or on what an animation changes. */
const MOVING: readonly StyleKey[] = ['motion', 'speed', 'carry'];

const styleCommand = defineCommand({
  name: 'style',
  title: 'Style',
  description:
    'Change the look of elements. A color is from the palette (teal, green, amber, red, gray, blue), #rrggbb or a color name of the file (style_rule set_color). Nodes, connections, relations and free shapes: class (name or list of styles of the file; style_rule creates them) and opacity 0-1. Nodes (flow, architecture, state, er, class): fill, fillTo and fillAngle (gradient), stroke, line, dash and weight of the border, radius 0-64, z (stacking integer, default 0, higher = closer to the front; shared with free shapes), status. Text of nodes and free shapes: textColor, font sans|serif|mono|hand, fontSize 8-48, align left|center|right, valign top|middle|bottom. Shadow of nodes and free shapes: shadow none|soft|deep|hard, and shadowColor, shadowX, shadowY, shadowBlur and shadowOpacity to change it. Connections (flow, architecture, state): route ortho|curved|straight, line solid|dashed|dotted, dash [dash, gap, …], weight thin|normal|thick or 0.5-24, color, start and end (markers), headSize 0.5-4, fromCard, toCard, fromRole, toRole and preset (list_shapes). Class relations: route ortho|curved|straight, color, weight, headSize, preset, relation (UML type), fromCard, toCard, fromRole and toRole. er relations: route ortho|curved|straight, color, weight, headSize, fromCard and toCard. Free shapes: color, fill (color, true or false), radius, line, dash, weight, start, end, direction, fixed; on free arrows (including the conn-* ones of the catalog), route ortho|curved|straight and headSize. Motion that an element always has: motion, with none or the name of an animation of the file (motion_define); on connections, relations and free arrows, also dashes|dot|glow, with speed slow|normal|fast and travel forward|back|both. On connections and relations, carry (a packet of packet_define that always moves through) and every (how many ms between each one). What happens at a given moment goes in animation_edit. Zones, lanes, namespaces and sections: fill, fillTo, stroke, line, dash, weight, radius, opacity, shadow, textColor, subColor, font, fontSize and title*. The pieces of sequence, gantt, mindmap, gitgraph, chart, wireframe, sankey and topic take the same as a node, except z; their messages and flows take color, line, dash, weight and opacity. In all types: figure changes the outline; glow and glowColor give it a glow; scale, rotate, shiftX and shiftY enlarge, turn and shift it. On a line, corner rounds its corners and label* dresses its label. The page background goes in style_rule; a complete look, in look_apply. null removes the field. To change which is on top of which, prefer order: it computes the z for you.',
  args: z.object({ ids: RefListSchema, ...StyleShape }),
  instead: { dashed: 'line: "dashed"', dotted: 'line: "dotted"', lineStyle: 'line', background: 'fill', backgroundColor: 'fill', bg: 'fill', border: 'stroke', borderColor: 'stroke', strokeWidth: 'weight', width: 'weight', exit: 'the command edge_route', enter: 'the command edge_route', via: 'the command edge_route' },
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
    const patches: Parameters<typeof patchElements>[1][number][] = [];
    const touched: string[] = [];
    const kinds = new Set<StyledKind>();
    const roles = pieceRoles(doc);
    for (const t of targets) {
      const kind = kindOf(doc, t, roles);
      if (kind === undefined || t.kind === 'note' || t.kind === 'comment') continue;
      kinds.add(kind);
      const { fields, used: applied } = styleFor(kind, style);
      for (const k of applied) used.add(k);
      if (Object.keys(fields).length === 0) continue;
      patches.push({ ref: t, patch: toPatch(fields) });
      touched.push(targetRef(doc, t));
    }
    const next = patchElements(doc, patches);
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
