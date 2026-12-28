import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { animationSummary, diffAnimation, type AnimationDiff } from './animation-diff.js';
import { fourChanges } from './four-diff.js';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import { ownIconKey } from 'oak-format/engine/model/icons/own.js';
import type { ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import { lookKeys } from 'oak-format/engine/model/look/table.js';
import { isObject, type Box, type Json, type JsonObject, type Point } from 'oak-format/engine/model/model.js';
import { containerOf, edgeObjects, findLane, findNode, findZone, graphKind, nodeIds, takenIds } from 'oak-format/engine/model/ops.js';
import { shapeLabel, shapesOf } from 'oak-format/engine/model/shapes.js';

export type DiffStatus = 'added' | 'removed' | 'changed';
export type DiffTarget = 'node' | 'zone' | 'edge' | 'shape';
export type DiffAspect = 'texto' | 'tipo' | 'estilo' | 'posición' | 'grupo' | 'detalles';

/** The name of an aspect for the reader; the aspect itself is a value of the diff. */
export function aspectName(aspect: DiffAspect): string {
  const t = modelTexts().diff.aspects;
  const names: Record<DiffAspect, string> = { texto: t.text, tipo: t.type, estilo: t.style, posición: t.position, grupo: t.group, detalles: t.details };
  return names[aspect];
}

export interface DiffItem {
  /** Unique within one diff: `node:a`, `zone:z`, `edge:a>b:kind#0`. */
  key: string;
  target: DiffTarget;
  status: DiffStatus;
  label: string;
  /** Node, zone or free shape id (edges have none). */
  id: string | undefined;
  /** Edge indexes in the version (`before`) and in the current diagram (`after`). */
  before: number | undefined;
  after: number | undefined;
  aspects: DiffAspect[];
}

export interface DocDiff {
  items: DiffItem[];
  added: number;
  removed: number;
  changed: number;
  /** What changed of the movement, when something did: it is said in one line, since no piece of it stands on the canvas. */
  animation?: AnimationDiff;
  /** What changed in the constants, templates, transitions, effects and packages, in words: see `withDefinitions`. */
  definitions?: string[];
}

/** Rendered boxes of both sides (nodes and containers), the fallback position of elements the document does not pin. */
export interface DiffBoxes {
  before?: Record<string, Box>;
  after?: Record<string, Box>;
}

/** Diagram units a pinned element must travel to count as moved. */
export const MOVE_THRESHOLD = 16;

const TEXT_KEYS = new Set(['label', 'title', 'name', 'text', 'note', 'description', 'subtitle']);
const KIND_KEYS = new Set(['kind', 'tech', 'stereotype', 'shape', 'type']);
const STYLE_KEYS = new Set(['variant', 'box3d', 'style', 'icon', 'status', 'dashed', 'width', 'height', 'size', 'rotate', 'color', ...lookKeys('node'), ...lookKeys('edge')]);
const ROUTE_KEYS = new Set(['via', 'exit', 'enter', 'entry', 'labelAt']);
const ASPECT_ORDER: readonly DiffAspect[] = ['texto', 'tipo', 'estilo', 'posición', 'grupo', 'detalles'];

function sameJson(a: Json | undefined, b: Json | undefined): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  if (!isObject(a) || !isObject(b)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => sameJson(a[k], b[k]));
}

function aspectOf(key: string): DiffAspect {
  if (TEXT_KEYS.has(key)) return 'texto';
  if (KIND_KEYS.has(key)) return 'tipo';
  if (STYLE_KEYS.has(key)) return 'estilo';
  return ROUTE_KEYS.has(key) ? 'posición' : 'detalles';
}

/** Aspects whose fields differ, leaving out `skip` (ids and child lists). */
function fieldAspects(a: JsonObject, b: JsonObject, skip: ReadonlySet<string>): Set<DiffAspect> {
  const out = new Set<DiffAspect>();
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!skip.has(key) && !sameJson(a[key], b[key])) out.add(aspectOf(key));
  }
  return out;
}

const written = (text: Json | undefined): string | undefined => (typeof text === 'string' && text.trim() !== '' ? text.trim() : undefined);

export const textOf = (o: JsonObject | undefined): string | undefined => written(o?.label ?? o?.title ?? o?.name);

/** What a free shape says, or what it is when it says nothing. */
export const shapeName = (shape: JsonObject): string => textOf(shape) ?? written(shape.text) ?? shapeLabel(shape);

const pointIn = (o: Json | undefined, x: string, y: string): Point | undefined => {
  const [px, py] = isObject(o) ? [o[x], o[y]] : [];
  return typeof px === 'number' && typeof py === 'number' ? { x: px, y: py } : undefined;
};

const pinned = (doc: JsonObject, id: string): Point | undefined => pointIn(isObject(doc.positions) ? doc.positions[id] : undefined, 'x', 'y');

const isFar = (a: Point | undefined, b: Point | undefined): boolean => !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) > MOVE_THRESHOLD;

/** A move counts only when someone placed the element on at least one side: auto layout shifting it is not a change. */
function moved(before: JsonObject, after: JsonObject, id: string, boxes: DiffBoxes): boolean {
  const pa = pinned(before, id);
  const pb = pinned(after, id);
  if (!pa && !pb) return false;
  return isFar(pa ?? boxes.before?.[id], pb ?? boxes.after?.[id]);
}

/** A free shape, or one end of an arrow, went to another place. */
const shapeMoved = (a: JsonObject, b: JsonObject): boolean => isFar(pointIn(a, 'x', 'y'), pointIn(b, 'x', 'y')) || isFar(pointIn(a, 'x2', 'y2'), pointIn(b, 'x2', 'y2'));

const sorted = (set: Set<DiffAspect>): DiffAspect[] => ASPECT_ORDER.filter((a) => set.has(a));

interface Element {
  id: string;
  obj: JsonObject;
}

function nodesOf(doc: JsonObject): Element[] {
  return nodeIds(doc).flatMap((id) => {
    const obj = findNode(doc, id);
    return obj ? [{ id, obj }] : [];
  });
}

/** Zones, composite states, lanes and namespaces: every id in use that is neither a node nor a free shape. */
function zonesOf(doc: JsonObject): Element[] {
  const skip = new Set([...nodeIds(doc), ...shapesOf(doc).flatMap((s) => (typeof s.id === 'string' ? [s.id] : []))]);
  return [...takenIds(doc)].flatMap((id) => {
    const obj = skip.has(id) ? undefined : (findZone(doc, id) ?? findLane(doc, id));
    return obj ? [{ id, obj }] : [];
  });
}

const shapesIn = (doc: JsonObject): Element[] => shapesOf(doc).flatMap((obj) => (typeof obj.id === 'string' ? [{ id: obj.id, obj }] : []));
const SHAPE_SKIP = new Set(['id', 'x', 'y', 'x2', 'y2']);

const blank = (target: DiffTarget, status: DiffStatus, key: string, label: string): DiffItem => ({
  key,
  target,
  status,
  label,
  id: undefined,
  before: undefined,
  after: undefined,
  aspects: [],
});

function diffById(
  target: Exclude<DiffTarget, 'edge'>,
  before: Element[],
  after: Element[],
  compare: (a: Element, b: Element) => Set<DiffAspect>,
): DiffItem[] {
  const old = new Map(before.map((e) => [e.id, e]));
  const now = new Map(after.map((e) => [e.id, e]));
  const item = (status: DiffStatus, e: Element, aspects: DiffAspect[] = []): DiffItem => ({
    ...blank(target, status, `${target}:${e.id}`, target === 'shape' ? shapeName(e.obj) : (textOf(e.obj) ?? e.id)),
    id: e.id,
    aspects,
  });
  const out: DiffItem[] = [];
  for (const e of after) {
    const was = old.get(e.id);
    if (!was) {
      out.push(item('added', e));
      continue;
    }
    const aspects = sorted(compare(was, e));
    if (aspects.length) out.push(item('changed', e, aspects));
  }
  for (const e of before) if (!now.has(e.id)) out.push(item('removed', e));
  return out;
}

const endOf = (v: Json | undefined): string => (typeof v === 'string' ? v : '');
const edgeKey = (e: JsonObject): string => `${endOf(e.from)}>${endOf(e.to)}:${endOf(e.kind)}`;
const EDGE_SKIP = new Set(['from', 'to', 'kind']);

interface IndexedEdge {
  index: number;
  edge: JsonObject;
}

const edgeLabel = (e: JsonObject): string => {
  const name = textOf(e);
  return `${endOf(e.from)} → ${endOf(e.to)}${name ? ` (${name})` : ''}`;
};

/** Edges match by from/to/kind; parallel edges with the same ends pair up in order. */
function diffEdges(before: JsonObject, after: JsonObject): DiffItem[] {
  const old = new Map<string, IndexedEdge[]>();
  edgeObjects(before).forEach((edge, index) => old.set(edgeKey(edge), [...(old.get(edgeKey(edge)) ?? []), { index, edge }]));
  const used = new Map<string, number>();
  const out: DiffItem[] = [];
  edgeObjects(after).forEach((e, i) => {
    const k = edgeKey(e);
    const nth = used.get(k) ?? 0;
    used.set(k, nth + 1);
    const was = old.get(k)?.[nth];
    const key = `edge:${k}#${nth}`;
    if (!was) {
      out.push({ ...blank('edge', 'added', key, edgeLabel(e)), after: i });
      return;
    }
    const aspects = sorted(fieldAspects(was.edge, e, EDGE_SKIP));
    if (aspects.length) out.push({ ...blank('edge', 'changed', key, edgeLabel(e)), before: was.index, after: i, aspects });
  });
  for (const [k, list] of old) {
    const first = used.get(k) ?? 0;
    list.slice(first).forEach(({ index, edge }, n) => out.push({ ...blank('edge', 'removed', `edge:${k}#${first + n}`, edgeLabel(edge)), before: index }));
  }
  return out;
}

/** Whether the document is a graph diagram (flow, architecture, ER, class, state) whose differences can be drawn. */
export const isDiffable = (doc: JsonObject): boolean => graphKind(doc) !== undefined;

/**
 * What changed from `before` (a saved version) to `after` (the diagram now): nodes, containers and free shapes matched by id, edges
 * by from/to/kind, with the look that is drawn: a style that changes marks each element that uses it. Only the movement for documents that are not graph diagrams of the same kind.
 */
export function diffDocs(before: ResolvedDoc, after: ResolvedDoc, boxes: DiffBoxes = {}): DocDiff {
  const kind = graphKind(after);
  const animation = diffAnimation(before, after);
  const moves = animation ? { animation } : {};
  if (!kind || graphKind(before) !== kind) return { items: [], added: 0, removed: 0, changed: 0, ...moves };
  const g = GRAPHS[kind];
  const zoneSkip = new Set(['id', g.nodes, ...(g.zones ? [g.zones] : []), ...(g.members ? [g.members.ids] : [])]);
  const nodeSkip = new Set(['id']);
  const where = (doc: JsonObject, id: string): string => JSON.stringify(containerOf(doc, id));
  const aspectsOf = (a: Element, b: Element, skip: ReadonlySet<string>): Set<DiffAspect> => {
    const set = fieldAspects(a.obj, b.obj, skip);
    if (animation?.icons.includes(ownIconKey(b.obj.icon) ?? '')) set.add('estilo');
    if (moved(before, after, a.id, boxes)) set.add('posición');
    return set;
  };
  const items = [
    ...diffById('node', nodesOf(before), nodesOf(after), (a, b) => {
      const set = aspectsOf(a, b, nodeSkip);
      if (where(before, a.id) !== where(after, b.id)) set.add('grupo');
      return set;
    }),
    ...diffById('zone', zonesOf(before), zonesOf(after), (a, b) => aspectsOf(a, b, zoneSkip)),
    ...diffById('shape', shapesIn(before), shapesIn(after), (a, b) => {
      const set = fieldAspects(a.obj, b.obj, SHAPE_SKIP);
      if (shapeMoved(a.obj, b.obj)) set.add('posición');
      return set;
    }),
    ...diffEdges(before, after),
  ];
  const count = (s: DiffStatus): number => items.filter((i) => i.status === s).length;
  return { items, added: count('added'), removed: count('removed'), changed: count('changed'), ...moves };
}

/** A diff with what changed in the definitions of format 4. `before` and `after` are the files as they are written: the solved documents that `diffDocs` takes have none. */
export function withDefinitions(diff: DocDiff, before: JsonObject, after: JsonObject): DocDiff {
  const definitions = fourChanges(before, after);
  return definitions.length > 0 ? { ...diff, definitions } : diff;
}

export const countLabel = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const isChanged = (diff: DocDiff): boolean => diff.items.length > 0 || diff.animation !== undefined || diff.definitions !== undefined;

/** The counts of added, deleted and changed elements, and what changed of the movement and the format 4 definitions, in one line. */
export function diffSummary(diff: DocDiff): string {
  const t = modelTexts().diff;
  const parts = [
    diff.added ? t.added(diff.added) : '',
    diff.removed ? t.removed(diff.removed) : '',
    diff.changed ? t.changed(diff.changed) : '',
    diff.animation ? animationSummary(diff.animation) : '',
    ...(diff.definitions ?? []),
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : t.none;
}
