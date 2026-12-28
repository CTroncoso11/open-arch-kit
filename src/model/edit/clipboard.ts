import { put } from 'oak-format/engine/model/path.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { endWith } from 'oak-format/engine/model/data/endpoint-names.js';
import { GRAPHS, isGraphKind } from 'oak-format/engine/model/graph.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import { NO_DEFINITIONS, definitionsIn, isEmpty, joinDefinitions, readsLook } from 'oak-format/engine/model/look/definitions.js';
import { addDefinitions, definitionsUsed } from '../look/edit.js';
import { isObject, type Box, type Container, type JsonObject, type Point, type VisualKind } from 'oak-format/engine/model/model.js';
import { edgeObjects, findNode, graphKind, insertNodes, takenIds } from 'oak-format/engine/model/ops.js';
import { insertShapes, isShapeKind, pickShapes, shapeBox } from 'oak-format/engine/model/shapes.js';
import { tiesWithin } from 'oak-format/engine/model/ties.js';
import { snap, unionBox } from 'oak-format/engine/model/edit/placement.js';

/** Marker of the JSON text the canvas puts on the system clipboard; any other text is ignored on paste. */
export const CLIP_MARKER = 'open-arch-kit/nodes@1';

export interface ClipPayload {
  marker: typeof CLIP_MARKER;
  kind: VisualKind;
  nodes: JsonObject[];
  edges: JsonObject[];
  boxes: Record<string, Box>;
  /** Free shapes copied with the nodes, or alone. */
  shapes?: JsonObject[];
  /** What they name of the file: colours, styles, animations, packets and icons. */
  definitions?: Definitions;
}

/** What was copied, as a diagram of its own. */
const clipDiagram = ({ kind, nodes, edges, shapes }: Pick<ClipPayload, 'kind' | 'nodes' | 'edges' | 'shapes'>): JsonObject => ({
  type: kind,
  [GRAPHS[kind].nodes]: nodes,
  [GRAPHS[kind].edges]: edges,
  shapes: shapes ?? [],
});

const isBox = (v: unknown): v is Box =>
  isObject(v) && typeof v.x === 'number' && typeof v.y === 'number' && typeof v.w === 'number' && typeof v.h === 'number';

const stringId = (o: JsonObject): string | undefined => (typeof o.id === 'string' ? o.id : undefined);

const withNote = (kind: VisualKind, id: string): string[] => {
  const suffix = GRAPHS[kind].attached?.suffix;
  return suffix === undefined ? [id] : [id, `${id}${suffix}`];
};

/**
 * Selected nodes, the edges between them, their canvas boxes, the selected free shapes and the definitions all of them
 * use; undefined when no id is one of them. `shared` are the definitions of the file of a page.
 */
export function copyPayload(doc: JsonObject, ids: readonly string[], boxes: Record<string, Box>, shared?: Definitions): ClipPayload | undefined {
  const kind = graphKind(doc);
  if (!kind) return undefined;
  const nodes = [...new Set(ids)].flatMap((id) => {
    const n = findNode(doc, id);
    return n ? [structuredClone(n)] : [];
  });
  const shapes = pickShapes(doc, [...ids, ...tiesWithin(doc, ids)]).map((s) => structuredClone(s));
  if (nodes.length + shapes.length === 0) return undefined;
  const inside = new Set(nodes.flatMap((n) => stringId(n) ?? []));
  const edges = edgeObjects(doc)
    .filter((e) => [e.from, e.to].every((end) => endWith(end, (id) => (inside.has(id) ? id : undefined)) !== undefined))
    .map((e) => structuredClone(e));
  const kept: Record<string, Box> = {};
  for (const key of [...inside].flatMap((id) => withNote(kind, id))) {
    const b = boxes[key];
    if (b) kept[key] = { ...b };
  }
  const definitions = readsLook(doc, shared) ? definitionsUsed(clipDiagram({ kind, nodes, edges, shapes }), joinDefinitions(shared ?? NO_DEFINITIONS, definitionsIn(doc))) : NO_DEFINITIONS;
  return { marker: CLIP_MARKER, kind, nodes, edges, boxes: kept, ...(shapes.length > 0 ? { shapes } : {}), ...(isEmpty(definitions) ? {} : { definitions }) };
}

export const serializeClip = (clip: ClipPayload): string => JSON.stringify(clip);

/** Our own clipboard text, or undefined for anything else (foreign text, other apps, broken JSON). */
export function parseClip(text: string): ClipPayload | undefined {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(v) || v.marker !== CLIP_MARKER || typeof v.kind !== 'string' || !isGraphKind(v.kind)) return undefined;
  if (!Array.isArray(v.nodes) || !Array.isArray(v.edges) || !isObject(v.boxes)) return undefined;
  const nodes = v.nodes.filter(isObject).filter((n) => stringId(n) !== undefined);
  const boxes: Record<string, Box> = {};
  for (const [id, b] of Object.entries(v.boxes)) if (isBox(b)) put(boxes, id, { x: b.x, y: b.y, w: b.w, h: b.h });
  const shapes = (Array.isArray(v.shapes) ? v.shapes : []).filter(isObject).filter((s) => stringId(s) !== undefined && isShapeKind(s.kind));
  if (nodes.length + shapes.length === 0) return undefined;
  const definitions = isObject(v.definitions) ? definitionsIn(v.definitions) : NO_DEFINITIONS;
  return { marker: CLIP_MARKER, kind: v.kind, nodes, edges: v.edges.filter(isObject), boxes, ...(shapes.length > 0 ? { shapes } : {}), ...(isEmpty(definitions) ? {} : { definitions }) };
}

/** Bounding box of what was copied, in the coordinates it had when copied. */
export const clipBounds = (clip: ClipPayload): Box | undefined => unionBox([...Object.values(clip.boxes), ...(clip.shapes ?? []).map(shapeBox)]);

/**
 * Inserts the copied nodes into `target` with fresh unique ids so their bounding box's top-left lands on `origin`,
 * plus the edges between them (renamed) and the copied shapes, which keep their place among the nodes. The definitions
 * they use come too, except the names that `doc` already sees, its own or those of its file in `shared`. Refused (doc
 * unchanged, no ids) for nodes of another diagram type.
 */
export function pasteClip(doc: JsonObject, clip: ClipPayload, origin: Point, target: Container, shared: Definitions = NO_DEFINITIONS): Pasted {
  const pasted = pasteElements(doc, clip, origin, target);
  if (!clip.definitions || pasted.ids.length + pasted.shapes.length === 0) return pasted;
  const missing = definitionsUsed(clipDiagram(clip), clip.definitions, joinDefinitions(shared, definitionsIn(doc)));
  return isEmpty(missing) ? pasted : { ...pasted, doc: addDefinitions(pasted.doc, missing) };
}

interface Pasted {
  doc: JsonObject;
  ids: string[];
  shapes: string[];
  renamed: ReadonlyMap<string, string>;
}

function pasteElements(doc: JsonObject, clip: ClipPayload, origin: Point, target: Container): Pasted {
  const pasted = clip.nodes.length > 0 ? pasteNodes(doc, clip, origin, target) : { doc, ids: [], renamed: new Map<string, string>() };
  if (!clip.shapes || (clip.nodes.length > 0 && pasted.ids.length === 0)) return { ...pasted, shapes: [] };
  const bounds = clipBounds(clip) ?? { x: origin.x, y: origin.y };
  const added = insertShapes(pasted.doc, clip.shapes, { x: snap(origin.x - bounds.x), y: snap(origin.y - bounds.y) }, pasted.renamed);
  return { ...pasted, doc: added.doc, shapes: added.ids };
}

function pasteNodes(doc: JsonObject, clip: ClipPayload, origin: Point, target: Container): { doc: JsonObject; ids: string[]; renamed: ReadonlyMap<string, string> } {
  const kind = graphKind(doc);
  if (kind !== clip.kind) return { doc, ids: [], renamed: new Map() };
  const g = GRAPHS[kind];
  const bounds = clipBounds(clip) ?? { x: origin.x, y: origin.y, w: 0, h: 0 };
  const placeOf = (id: string | undefined): Point | undefined => {
    const b = id !== undefined && Object.hasOwn(clip.boxes, id) ? clip.boxes[id] : undefined;
    return b && { x: b.x - bounds.x + origin.x, y: b.y - bounds.y + origin.y };
  };
  const taken = takenIds(doc);
  const rename = new Map<string, string>();
  const placed: { obj: JsonObject; at: Point }[] = [];
  const extra: Record<string, Point> = {};
  for (const [i, node] of clip.nodes.entries()) {
    const old = stringId(node);
    if (old === undefined) continue;
    const id = takeId(old, taken, g.idSep);
    rename.set(old, id);
    const [, note] = withNote(kind, old);
    const [, noteCopy] = withNote(kind, id);
    placed.push({ obj: { ...structuredClone(node), id }, at: placeOf(old) ?? { x: origin.x + i * 24, y: origin.y + i * 24 } });
    const noteAt = placeOf(note);
    if (noteAt && noteCopy !== undefined) extra[noteCopy] = noteAt;
  }
  const inserted = insertNodes(doc, placed, target);
  if (inserted === doc) return { doc, ids: [], renamed: new Map() };
  const edges = clip.edges.flatMap((e) => {
    const [from, to] = [e.from, e.to].map((end) => endWith(end, (id) => rename.get(id)));
    return from !== undefined && to !== undefined ? [{ ...structuredClone(e), from, to }] : [];
  });
  const pos = isObject(inserted.positions) ? inserted.positions : {};
  const notes = Object.fromEntries(Object.entries(extra).map(([id, p]) => [id, { x: snap(p.x), y: snap(p.y) }]));
  return {
    doc: {
      ...inserted,
      ...(edges.length > 0 ? { [g.edges]: [...edgeObjects(inserted), ...edges] } : {}),
      ...(Object.keys(notes).length > 0 ? { positions: { ...pos, ...notes } } : {}),
    },
    ids: [...rename.values()],
    renamed: rename,
  };
}
