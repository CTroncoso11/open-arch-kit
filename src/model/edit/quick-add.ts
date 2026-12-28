import type { Box, Container, FlowShape, JsonObject, PaletteItem, Point, StateShape } from 'oak-format/engine/model/model.js';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { catalogEntry, catalogEntryOf, catalogEntryOfShape } from 'oak-format/engine/model/catalog.js';
import { iconPlacement } from 'oak-format/engine/model/graph.js';
import { addEdge, addItem, containerOf, findNode, graphKind, pinAll } from 'oak-format/engine/model/ops.js';
import { addShape, entryShapeSize, findShape, newShapeSize, patchShape, shapeKind } from 'oak-format/engine/model/shapes.js';
import { tie } from 'oak-format/engine/model/ties.js';
import type { Size } from 'oak-format/engine/model/edit/placement.js';
import { setLabel } from './labels.js';
import { ICON_SIZE } from 'oak-format/engine/size/defaults.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';

const FLOW_KEEP: ReadonlySet<FlowShape> = new Set(['action', 'decision', 'note', 'fork']);
const STATE_KEEP: ReadonlySet<StateShape> = new Set(['choice', 'fork']);

const pick = <T extends string>(v: unknown, keep: ReadonlySet<T>, fallback: T): T => [...keep].find((k) => k === v) ?? fallback;

const archBox = (n: JsonObject): PaletteItem => ({
  type: 'box',
  ...(n.box3d === true ? { box3d: true } : {}),
  ...(n.variant === 'ext' || n.variant === 'prop' ? { variant: n.variant } : {}),
});

/** A palette item that creates a free shape like `shape`. */
function shapeItem(shape: JsonObject): PaletteItem | undefined {
  if (shape.kind === 'arrow') return undefined;
  if (shape.kind === 'icon') return typeof shape.icon === 'string' ? { type: 'icon', ref: shape.icon, title: typeof shape.text === 'string' ? shape.text : modelTexts().names.icon, free: true } : undefined;
  const entry = catalogEntryOfShape(shape);
  return entry && { type: 'shape', id: entry.id };
}

/** A palette item that creates an element like `id`: a node (start/end shapes give a plain step instead) or a free shape. */
export function itemLike(doc: JsonObject, id: string): PaletteItem | undefined {
  const free = findShape(doc, id);
  if (free) return shapeItem(free);
  const kind = graphKind(doc);
  const n = findNode(doc, id);
  if (!kind || !n) return undefined;
  const entry = catalogEntryOf(kind, n)?.item;
  if (entry?.type === 'shape') return entry;
  switch (kind) {
    case 'architecture':
      return typeof n.tech === 'string' ? { type: 'tech', key: n.tech, title: n.tech } : archBox(n);
    case 'flow':
      return { type: 'flow', shape: pick(n.kind, FLOW_KEEP, 'action') };
    case 'er':
      return { type: 'entity' };
    case 'class':
      return { type: 'class', shape: n.stereotype === 'interface' ? 'interface' : 'class' };
    case 'state':
      return { type: 'state', shape: pick(n.kind, STATE_KEEP, 'state') };
  }
}

/** Size of the free shape an item creates in this diagram, or undefined when it creates a node of it. */
export function freeSize(doc: JsonObject, item: PaletteItem, shared?: Definitions): Size | undefined {
  if (item.type === 'icon') return iconPlacement(graphKind(doc), item) === 'shape' ? ICON_SIZE : undefined;
  const entry = item.type === 'shape' ? catalogEntry(item.id) : undefined;
  return entry?.create?.into === 'shape' ? entryShapeSize(doc, entry, shared) : undefined;
}

interface AskedSize {
  width?: number;
  height?: number;
}

const askedSize = (shape: JsonObject): AskedSize => ({
  ...(typeof shape.width === 'number' ? { width: shape.width } : {}),
  ...(typeof shape.height === 'number' ? { height: shape.height } : {}),
});

const fieldsOf = (item: PaletteItem): JsonObject => structuredClone((item.type === 'shape' ? catalogEntry(item.id)?.create?.fields : undefined) ?? {});

/** Size of the copy a "+" makes of this free shape; its text is not copied. */
export function shapeLikeSize(doc: JsonObject, shape: JsonObject, shared?: Definitions): Size | undefined {
  const item = shapeItem(shape);
  if (!item) return undefined;
  if (item.type === 'icon') return ICON_SIZE;
  const fields = fieldsOf(item);
  return newShapeSize(doc, { kind: shapeKind(fields), fields }, askedSize(shape), shared);
}

function addFree(doc: JsonObject, item: PaletteItem, centre: Point, size: Size, label: string | undefined, asked: AskedSize, shared: Definitions | undefined): { doc: JsonObject; id: string } {
  const around = ({ w, h }: Size): { from: Point; to: Point } => ({ from: { x: centre.x - w / 2, y: centre.y - h / 2 }, to: { x: centre.x + w / 2, y: centre.y + h / 2 } });
  if (item.type === 'icon') return addShape(doc, { kind: 'icon', ...around(size), text: label ?? item.title, fields: { icon: item.ref } });
  const fields = fieldsOf(item);
  const spec = { kind: shapeKind(fields), fields, ...(label ? { text: label } : {}) };
  if (spec.kind === 'arrow') return addShape(doc, { ...spec, ...around(size) });
  const added = addShape(doc, { ...spec, ...around(newShapeSize(doc, spec, asked, shared)) });
  return { doc: patchShape(added.doc, added.id, { width: asked.width, height: asked.height }), id: added.id };
}

export interface QuickAdded {
  doc: JsonObject;
  id: string;
  made: 'node' | 'shape';
}

/**
 * One step: an element made from `item` (default: one like `from`), centred on `centre`, connected from `from`, whatever
 * the two are: a connection of the diagram between two nodes, an arrow tied to both when one is a free shape.
 */
export function quickAddAny(
  doc: JsonObject,
  from: string,
  centre: Point,
  boxes: Record<string, Box>,
  item: PaletteItem | undefined = itemLike(doc, from),
  label?: string,
  into?: Container,
  shared?: Definitions,
): QuickAdded | undefined {
  const source = findShape(doc, from);
  if (!item) return undefined;
  const size = freeSize(doc, item, shared);
  if (!source && !size) {
    const made = quickAdd(doc, from, centre, boxes, item, label, into, shared);
    return made && { doc: made.doc, id: made.id, made: 'node' };
  }
  if (!source && !findNode(doc, from)) return undefined;
  const text = label?.trim() || undefined;
  if (size) {
    const own = source && shapeItem(source);
    const same = source && own?.type === 'shape' && item.type === 'shape' && own.id === item.id;
    const added = addFree(doc, item, centre, size, text, same ? askedSize(source) : {}, shared);
    return { doc: tie(added.doc, from, added.id, boxes).doc, id: added.id, made: 'shape' };
  }
  const made = addItem(pinAll(doc, boxes), item, centre, into ?? { kind: 'root' }, shared);
  const added = made.selection.kind === 'node' ? made.selection.ids[0] : undefined;
  if (added === undefined) return undefined;
  const named = text ? setLabel(made.doc, { kind: 'node', id: added }, text, true) : undefined;
  const id = named?.id ?? added;
  const at: Box = { x: centre.x, y: centre.y, w: 0, h: 0 };
  return { doc: tie(named?.doc ?? made.doc, from, id, { ...boxes, [id]: at }).doc, id, made: 'node' };
}

/**
 * One step: a node made from `item` (default: one like `from`), centred on `centre`, in `into` (default: the container of
 * `from`), connected from `from`; a `label` names it (its id follows the name).
 */
export function quickAdd(
  doc: JsonObject,
  from: string,
  centre: Point,
  boxes: Record<string, Box>,
  item: PaletteItem | undefined = itemLike(doc, from),
  label?: string,
  into: Container = containerOf(doc, from),
  shared?: Definitions,
): { doc: JsonObject; id: string; edge: number } | undefined {
  const kind = graphKind(doc);
  if (!kind || !item || !findNode(doc, from)) return undefined;
  const made = addItem(pinAll(doc, boxes), item, centre, into, shared);
  const added = made.selection.kind === 'node' ? made.selection.ids[0] : undefined;
  if (added === undefined) return undefined;
  const linked = addEdge(made.doc, from, added);
  const named = label?.trim() ? setLabel(linked.doc, { kind: 'node', id: added }, label, true) : undefined;
  return { doc: named?.doc ?? linked.doc, id: named?.id ?? added, edge: linked.index };
}
