import { isJsonObject, type JsonObject, type JsonValue } from '../canvas-ops.js';
import { listComments } from '../comments.js';
import { definitionsFor, readsLook } from 'oak-format/engine/model/look/definitions.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { lookOrigins, type Origin } from 'oak-format/engine/model/look/resolve.js';
import { parsePath } from 'oak-format/engine/model/path.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { commentData } from './comment-data.js';
import type { Data } from './result.js';
import { actionsOn, lineIn, noLines, type LineAt } from './scene-text.js';
import { EDGE_KEYS, NODE_KEYS } from '../commands/refs.js';

/** The diagram a tool works on, and the JSON path prefix of it inside the file ("" or "pages.N.diagram."). */
export interface Scope {
  spec: JsonObject;
  prefix: string;
  type: string;
  /** The colours and styles that the diagram sees, with those that its file shares between pages. */
  definitions: Definitions;
}

export function scopeOf(root: JsonValue, page?: string): Scope {
  if (!isJsonObject(root)) throw new Error('The document is not a JSON object.');
  if (root.type !== 'pages') {
    if (typeof root.type !== 'string') throw new Error('The document has no type.');
    return { spec: root, prefix: '', type: root.type, definitions: definitionsFor(root) };
  }
  const pages = Array.isArray(root.pages) ? root.pages : [];
  const inline = pages.flatMap((p, i) => (isJsonObject(p) && isJsonObject(p.diagram) && typeof p.diagram.type === 'string' ? [{ id: p.id, i, diagram: p.diagram, type: p.diagram.type }] : []));
  const ids = inline.map((p) => String(p.id)).join(', ') || 'none with its diagram inline';
  const chosen = page === undefined ? (inline.length === 1 ? inline[0] : undefined) : inline.find((p) => p.id === page);
  if (!chosen) throw new Error(page === undefined ? `Pages document: pass page (${ids}).` : `There is no page "${page}" with its diagram inline (${ids}).`);
  return { spec: chosen.diagram, prefix: `pages.${chosen.i}.diagram.`, type: chosen.type, definitions: definitionsFor(root, String(chosen.id)) };
}

export type Role = 'node' | 'edge' | 'zone' | 'group' | 'shape' | 'comment' | 'task' | 'endpoint' | 'other';

/** The names for an agent, where they are not those of the code. */
const kindOf = (role: Role): string => (role === 'edge' ? 'connection' : role === 'other' ? 'element' : role);

function roleOf(container: string): Role {
  if (NODE_KEYS.has(container)) return 'node';
  if (EDGE_KEYS.has(container)) return 'edge';
  if (container === 'zones') return 'zone';
  if (container === 'lanes' || container === 'namespaces') return 'group';
  if (container === 'shapes') return 'shape';
  if (container === 'comments') return 'comment';
  if (container === 'tasks') return 'task';
  if (container === 'endpoints') return 'endpoint';
  return 'other';
}

export interface Located {
  /** Full JSON path inside the file. */
  path: string;
  /** What ops and presence use: the element id, else its path. */
  ref: string;
  element: JsonObject;
  role: Role;
  /** Full paths of the objects that hold this one, outermost first (zones, composite states). */
  ancestors: string[];
}

interface Visit {
  obj: JsonObject;
  path: string;
  container: string;
  ancestors: string[];
}

function* walk(value: JsonValue, path: readonly string[], container: string, ancestors: readonly string[]): Generator<Visit> {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) yield* walk(item, [...path, String(i)], container, ancestors);
    return;
  }
  if (!isJsonObject(value)) return;
  const here = path.join('.');
  if (path.length > 0) yield { obj: value, path: here, container, ancestors: [...ancestors] };
  const inner = path.length > 0 ? [...ancestors, here] : ancestors;
  for (const [key, child] of Object.entries(value)) if (key !== 'positions') yield* walk(child, [...path, key], key, inner);
}

const visits = (scope: Scope): Visit[] => [...walk(scope.spec, [], '', [])];

const full = (scope: Scope, path: string): string => `${scope.prefix}${path}`;

function located(scope: Scope, v: Visit, ref?: string): Located {
  const path = full(scope, v.path);
  return { path, ref: ref !== undefined ? ref : typeof v.obj.id === 'string' ? v.obj.id : path, element: v.obj, role: roleOf(v.container), ancestors: v.ancestors.map((a) => full(scope, a)) };
}

const EDGE_REF = /^(.+?)\s*->\s*(.+)$/;

/** The row of a box that `box.row` names. */
function endpointAt({ spec, definitions }: Scope, all: readonly Visit[], ref: string): Visit | undefined {
  const element = pieceIndex(spec, definitions.format).piece(ref)?.element;
  return element && all.find(({ obj }) => obj === element);
}

/** Finds an element by id, by "from->to" (a connection) or by JSON path relative to the diagram ("edges.2"). */
export function locate(scope: Scope, ref: string): Located {
  const all = visits(scope);
  const arrow = EDGE_REF.exec(ref);
  const hit = arrow
    ? all.find((v) => EDGE_KEYS.has(v.container) && v.obj.from === arrow[1] && v.obj.to === arrow[2])
    : (all.find((v) => v.obj.id === ref && v.container !== 'comments') ?? all.find((v) => v.obj.id === ref) ?? all.find((v) => v.path === ref));
  const row = hit ? undefined : endpointAt(scope, all, ref);
  if (row) return located(scope, row, ref);
  if (!hit) throw new Error(arrow ? `There is no connection ${arrow[1]} -> ${arrow[2]}.` : `There is no element "${ref}".`);
  return located(scope, hit);
}

export function labelOf(o: JsonObject): string | undefined {
  for (const key of ['label', 'title', 'name', 'text']) {
    const v = o[key];
    if (typeof v === 'string' && v !== '') return v;
  }
  return undefined;
}

const REFERENCE_KEYS = ['source', 'evidence', 'note', 'notes', 'docs', 'doc', 'href', 'link', 'url', 'adr'] as const;

/** The fields of an object that it has, of these. */
const picked = (from: JsonObject, keys: readonly string[]): JsonObject => Object.fromEntries(keys.flatMap((key) => (from[key] === undefined ? [] : [[key, from[key]]])));

const labelIn = (element: JsonObject | undefined): { label?: string } => {
  const label = element && labelOf(element);
  return label === undefined ? {} : { label };
};

const named = (all: readonly Visit[], id: string): Data => ({ id, ...labelIn(all.find(({ obj }) => obj.id === id)?.obj) });

const connectionData = (edge: JsonObject): JsonObject => picked(edge, ['id', 'from', 'to', 'label', 'kind', 'evidence']);

const styleRef = (selector: string): string => `style ${selector}`;

/** Who gives a value, by the words that `explain_element` takes, or `own`. */
function originOf(origin: Origin): { from: string; package?: string } {
  switch (origin.from) {
    case 'own':
      return { from: 'own' };
    case 'style':
      return { from: styleRef(origin.selector) };
    case 'template':
      return { from: `template ${origin.name}` };
    case 'package':
      return { from: styleRef(origin.selector), package: origin.package };
  }
}

/** The look that is drawn, each value with who gives it: a class, a base style or the element itself. */
function lookOf({ spec, definitions }: Scope, element: JsonObject): { look?: Data[] } {
  const role = readsLook(spec, definitions) ? lookElements(spec).find((item) => item.element === element)?.role : undefined;
  const look = role ? Object.entries(lookOrigins(spec, element, role, definitions)) : [];
  return look.length > 0 ? { look: look.map(([key, origin]) => ({ key, value: origin.value, ...originOf(origin) })) } : {};
}

const afterList = (t: JsonObject): string[] => (typeof t.after === 'string' ? [t.after] : Array.isArray(t.after) ? t.after.filter((a): a is string => typeof a === 'string') : []);

/** What holds an element, the outermost first, and then the lanes and namespaces that name it. */
function containerOf(scope: Scope, all: readonly Visit[], at: Located, id: string | undefined): { container?: Data[] } {
  const holders = at.ancestors.flatMap((path) => {
    const visit = all.find((v) => full(scope, v.path) === path);
    if (!visit) return [];
    const kind = visit.container === 'states' ? 'compositeState' : visit.container === 'lanes' ? 'lane' : kindOf(roleOf(visit.container));
    return [{ kind, ...placed(visit) }];
  });
  const members = all.flatMap((visit) => {
    const [kind, list] = visit.container === 'lanes' ? ['lane', visit.obj.nodes] : visit.container === 'namespaces' ? ['namespace', visit.obj.classes] : [];
    return id !== undefined && Array.isArray(list) && list.includes(id) ? [{ kind, ...placed(visit) }] : [];
  });
  const container = [...holders, ...members];
  return container.length > 0 ? { container } : {};
}

/** A holder by its id, or by its path when it has none. */
const placed = ({ obj, path }: Visit): Data => ({ ...(typeof obj.id === 'string' ? { id: obj.id } : { path }), ...labelIn(obj) });

const rowsOf = ({ endpoints }: JsonObject): JsonObject[] => (Array.isArray(endpoints) ? endpoints.filter(isJsonObject) : []);

/** The rows of a box, with the names that connections and actions use. */
const endpointsOf = (box: JsonObject, id: string): { endpoints?: Data[] } =>
  Array.isArray(box.endpoints) ? { endpoints: rowsOf(box).map((row) => ({ id: `${id}.${String(row.id ?? '?')}`, ...picked(row, ['method', 'path', 'status']) })) } : {};

/** The connections of a box, those of its rows too. */
function connectionsOf(all: readonly Visit[], { element, role, ref }: Located, id: string): Data {
  const names: readonly unknown[] = role === 'endpoint' ? [ref] : [id, ...rowsOf(element).map((row) => `${id}.${String(row.id)}`)];
  const edges = all.filter(({ container }) => EDGE_KEYS.has(container)).map(({ obj }) => obj);
  return {
    in: edges.filter(({ to }) => names.includes(to)).map(connectionData),
    out: edges.filter(({ from }) => names.includes(from)).map(connectionData),
  };
}

function taskLinks(all: readonly Visit[], task: JsonObject, id: string): Data {
  const next = all.filter(({ container, obj }) => container === 'tasks' && afterList(obj).includes(id)).map(({ obj }) => String(obj.id));
  return { dependsOn: afterList(task).map((dep) => named(all, dep)), followedBy: next.map((task) => named(all, task)) };
}

/** The place that the file fixes for an element. */
function positionOf({ spec: { positions } }: Scope, id: string): { position?: JsonObject } {
  const position = isJsonObject(positions) ? positions[id] : undefined;
  return isJsonObject(position) ? { position: picked(position, ['x', 'y']) } : {};
}

/** Whether something of the diagram has this id. */
export const holdsId = (scope: Scope, id: string): boolean => visits(scope).some((v) => v.obj.id === id);

/** What an element is: kind, label, tech, groups, its connections in and out, the actions that use it, comments on it and references stored on it. `element` is all that the file says of it. */
export function explainElement(scope: Scope, ref: string, lineAt: LineAt = noLines): Data {
  const at = locate(scope, ref);
  const all = visits(scope);
  const { element, role } = at;
  const id = typeof element.id === 'string' ? element.id : undefined;
  const isEdge = role === 'edge';
  return {
    id: at.ref,
    kind: kindOf(role),
    type: scope.type,
    ...labelIn(element),
    ...picked(element, ['tech', 'icon']),
    path: at.path,
    ...lineIn(lineAt(parsePath(at.path))),
    ...containerOf(scope, all, at, id),
    ...(isEdge ? { connection: connectionData(element) } : {}),
    ...(id === undefined ? {} : endpointsOf(element, id)),
    ...(id === undefined || isEdge ? {} : { connections: connectionsOf(all, at, id), ...(role === 'task' ? taskLinks(all, element, id) : {}), ...positionOf(scope, id) }),
    ...lookOf(scope, element),
    actions: actionsOn(scope.spec, element, scope.definitions.format),
    references: picked(element, isEdge ? REFERENCE_KEYS.filter((key) => key !== 'evidence') : REFERENCE_KEYS),
    comments: id === undefined ? [] : listComments(scope.spec).filter(({ comment }) => comment.on === id).map(commentData),
    element,
  };
}
