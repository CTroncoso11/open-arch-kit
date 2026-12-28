import {
  attachedOwner,
  commentsOf,
  findLane,
  findNode,
  findShape,
  findZone,
  GRAPHS,
  graphKind,
  isObject,
  joinPath,
  selectionOfParts,
  type Json,
  type JsonObject,
  type Selection,
} from '../model/index.js';
import { commandsTexts } from '../i18n/commands.js';

/** What a reference (id, `"from->to"` or JSON path) names inside a diagram view. */
export type Target =
  | { kind: 'node'; id: string }
  | { kind: 'note'; id: string; owner: string }
  | { kind: 'zone'; id: string }
  | { kind: 'lane'; id: string }
  | { kind: 'edge'; index: number }
  | { kind: 'shape'; id: string }
  | { kind: 'comment'; id: string; path: string }
  /** Any other object (sequence steps, gantt tasks, mind map nodes...): `container` is the key of the array holding it. */
  | { kind: 'part'; path: string; id: string | undefined; container: string };

export interface Refusal {
  refused: string;
  instead?: readonly string[];
}

export const isRefusal = <T>(v: T | Refusal): v is Refusal => typeof v === 'object' && v !== null && 'refused' in v;

export const EDGE_KEYS: ReadonlySet<string> = new Set(['edges', 'relations', 'transitions', 'messages']);
export const NODE_KEYS: ReadonlySet<string> = new Set(['nodes', 'entities', 'classes', 'states', 'participants']);

/** An object of a diagram, its JSON path in it, and the key of the array or object that holds it. */
export interface Visit {
  obj: JsonObject;
  path: string;
  container: string;
}

function walk(value: Json, path: string, container: string, out: Visit[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => walk(item, joinPath(path, i), container, out));
    return;
  }
  if (!isObject(value)) return;
  if (path !== '') out.push({ obj: value, path, container });
  for (const [key, child] of Object.entries(value)) if (key !== 'positions') walk(child, joinPath(path, key), key, out);
}

export function visits(doc: JsonObject): Visit[] {
  const out: Visit[] = [];
  walk(doc, '', '', out);
  return out;
}

const EDGE_REF = /^(.+?)\s*->\s*(.+)$/;

const part = (v: Visit): Target => ({ kind: 'part', path: v.path, id: typeof v.obj.id === 'string' ? v.obj.id : undefined, container: v.container });

function byId(doc: JsonObject, id: string): Target | undefined {
  if (graphKind(doc) !== undefined) {
    if (findNode(doc, id)) return { kind: 'node', id };
    const owner = attachedOwner(doc, id);
    if (owner !== undefined) return { kind: 'note', id, owner };
    if (findZone(doc, id)) return { kind: 'zone', id };
    if (findLane(doc, id)) return { kind: 'lane', id };
  }
  if (findShape(doc, id)) return { kind: 'shape', id };
  const all = visits(doc);
  const other = all.find((v) => v.obj.id === id && v.container !== 'comments');
  if (other) return part(other);
  const index = commentsOf(doc).findIndex((c) => c.id === id);
  return index >= 0 ? { kind: 'comment', id, path: joinPath('comments', index) } : undefined;
}

function byArrow(doc: JsonObject, from: string, to: string): Target | undefined {
  if (graphKind(doc) !== undefined) {
    const index = edgeList(doc).findIndex((e) => isObject(e) && e.from === from && e.to === to);
    return index >= 0 ? { kind: 'edge', index } : undefined;
  }
  const hit = visits(doc).find((v) => EDGE_KEYS.has(v.container) && v.obj.from === from && v.obj.to === to);
  return hit && part(hit);
}

function byPath(doc: JsonObject, path: string): Target | undefined {
  if (path === '.') return { kind: 'part', path: '', id: undefined, container: '' };
  const hit = visits(doc).find((v) => v.path === path);
  if (!hit) return undefined;
  if (graphKind(doc) !== undefined) {
    const index = edgeList(doc).indexOf(hit.obj);
    if (index >= 0 && path === joinPath(edgeKey(doc), index)) return { kind: 'edge', index };
  }
  if (hit.container === 'comments' && typeof hit.obj.id === 'string') return { kind: 'comment', id: hit.obj.id, path };
  const id = typeof hit.obj.id === 'string' ? hit.obj.id : undefined;
  const named = id === undefined ? undefined : byId(doc, id);
  return named && named.kind !== 'part' ? named : part(hit);
}

/** Finds an element by id, by `"from->to"` (a connection) or by JSON path relative to the diagram (`edges.2`, `.` for the root). */
export function resolveRef(doc: JsonObject, ref: string): Target | Refusal {
  const arrow = EDGE_REF.exec(ref);
  if (arrow) {
    const [, from = '', to = ''] = arrow;
    return byArrow(doc, from, to) ?? { refused: commandsTexts().refs.noConnection(from, to) };
  }
  return byId(doc, ref) ?? byPath(doc, ref) ?? { refused: commandsTexts().common.noElement(ref) };
}

/** Every reference resolved, or the refusal of the first one that is not found. */
export function resolveRefs(doc: JsonObject, refs: readonly string[]): Target[] | Refusal {
  const out: Target[] = [];
  for (const ref of refs) {
    const t = resolveRef(doc, ref);
    if (isRefusal(t)) return t;
    out.push(t);
  }
  return out;
}

/** Key of the edge array of the view's graph type (`edges`, `relations`, `transitions`). */
export const edgeKey = (doc: JsonObject): string => GRAPHS[graphKind(doc) ?? 'architecture'].edges;

const edgeList = (doc: JsonObject): Json[] => {
  const list = doc[edgeKey(doc)];
  return Array.isArray(list) ? list : [];
};

/** The id of the element, else its JSON path (edges: `edges.2` with the edge key of the type). */
export function targetRef(doc: JsonObject, t: Target): string {
  switch (t.kind) {
    case 'edge':
      return joinPath(edgeKey(doc), t.index);
    case 'part':
      return t.id ?? t.path;
    default:
      return t.id;
  }
}

/** The canvas selection that shows the targets: nodes (with notes), shapes and zones together, else the first element. */
export function selectionOf(targets: readonly Target[]): Selection | undefined {
  const ids = (...kinds: Target['kind'][]): string[] => targets.flatMap((t) => (kinds.includes(t.kind) && t.kind !== 'edge' && t.kind !== 'part' ? [t.id] : []));
  const sel = selectionOfParts({ nodes: ids('node', 'note'), shapes: ids('shape'), zones: ids('zone') });
  if (sel.kind !== 'none') return sel;
  const first = targets[0];
  if (first?.kind === 'lane') return { kind: 'lane', id: first.id };
  if (first?.kind === 'edge') return { kind: 'edge', index: first.index };
  return undefined;
}
