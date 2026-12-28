import { isJsonObject, type JsonObject, type JsonValue } from '../canvas-ops.js';
import { describeComment, listComments } from '../comments.js';
import { definitionsFor, readsLook } from 'oak-format/engine/model/look/definitions.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { lookOrigins, type Origin } from 'oak-format/engine/model/look/resolve.js';
import { parsePath } from 'oak-format/engine/model/path.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { actionsOn, lineNote, noLines, type LineAt } from './scene-text.js';

/** The diagram a tool works on, and the JSON path prefix of it inside the file ("" or "pages.N.diagram."). */
export interface Scope {
  spec: JsonObject;
  prefix: string;
  type: string;
  /** The colours and styles that the diagram sees, with those that its file shares between pages. */
  definitions: Definitions;
}

export function scopeOf(root: JsonValue, page?: string): Scope {
  if (!isJsonObject(root)) throw new Error('El documento no es un objeto JSON.');
  if (root.type !== 'pages') {
    if (typeof root.type !== 'string') throw new Error('El documento no tiene type.');
    return { spec: root, prefix: '', type: root.type, definitions: definitionsFor(root) };
  }
  const pages = Array.isArray(root.pages) ? root.pages : [];
  const inline = pages.flatMap((p, i) => (isJsonObject(p) && isJsonObject(p.diagram) && typeof p.diagram.type === 'string' ? [{ id: p.id, i, diagram: p.diagram, type: p.diagram.type }] : []));
  const ids = inline.map((p) => String(p.id)).join(', ') || 'ninguna con el diagrama en línea';
  const chosen = page === undefined ? (inline.length === 1 ? inline[0] : undefined) : inline.find((p) => p.id === page);
  if (!chosen) throw new Error(page === undefined ? `Documento de páginas: pasa page (${ids}).` : `No existe la página "${page}" con el diagrama en línea (${ids}).`);
  return { spec: chosen.diagram, prefix: `pages.${chosen.i}.diagram.`, type: chosen.type, definitions: definitionsFor(root, String(chosen.id)) };
}

const EDGE_KEYS: ReadonlySet<string> = new Set(['edges', 'relations', 'transitions', 'messages']);
const NODE_KEYS: ReadonlySet<string> = new Set(['nodes', 'entities', 'classes', 'states', 'participants']);

export type Role = 'node' | 'edge' | 'zone' | 'group' | 'shape' | 'comment' | 'task' | 'endpoint' | 'other';

const ROLE_NAME: Record<Role, string> = {
  node: 'nodo',
  edge: 'conexión',
  zone: 'zona',
  group: 'grupo',
  shape: 'forma libre',
  comment: 'comentario',
  task: 'tarea',
  endpoint: 'endpoint',
  other: 'elemento',
};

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

/** The row of a box that `caja.fila` names. */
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
  if (!hit) throw new Error(arrow ? `No existe la conexión ${arrow[1]} -> ${arrow[2]}.` : `No existe el elemento "${ref}".`);
  return located(scope, hit);
}
export function labelOf(o: JsonObject): string | undefined {
  for (const key of ['label', 'title', 'name', 'text']) {
    const v = o[key];
    if (typeof v === 'string' && v !== '') return v;
  }
  return undefined;
}

const FACT_KEYS = ['as', 'kind', 'tech', 'icon', 'stereotype', 'variant', 'status', 'sub', 'class', 'fill', 'stroke', 'route', 'line', 'weight', 'color', 'entry', 'exit', 'do', 'start', 'end', 'duration', 'owner', 'progress', 'method', 'path', 'table', 'show', 'meter', 'meterAs', 'value', 'warn', 'crit', 'max', 'unit', 'latencyMs', 'body'] as const;
const REFERENCE_KEYS = ['source', 'evidence', 'note', 'notes', 'docs', 'doc', 'href', 'link', 'url', 'adr'] as const;
const LIST_KEYS = ['lines', 'attributes', 'methods'] as const;

const show = (v: JsonValue): string => (typeof v === 'string' ? v : JSON.stringify(v));

function named(scope: Scope, id: string): string {
  const v = visits(scope).find((x) => x.obj.id === id);
  const label = v ? labelOf(v.obj) : undefined;
  return label ? `${id} ("${label}")` : id;
}

function edgeLine(e: JsonObject): string {
  const label = typeof e.label === 'string' ? ` : ${e.label}` : '';
  const kind = typeof e.kind === 'string' ? ` [${e.kind}]` : '';
  const evidence = Array.isArray(e.evidence) && e.evidence.length > 0 ? ` · evidencia: ${e.evidence.map(show).join(', ')}` : '';
  return `${show(e.from ?? '?')} → ${show(e.to ?? '?')}${label}${kind}${evidence}`;
}

const styleName = (selector: string): string => `${selector.startsWith('.') ? '' : 'style '}${selector}`;

function originName(origin: Origin): string {
  switch (origin.from) {
    case 'own':
      return 'propio';
    case 'style':
      return `de ${styleName(origin.selector)}`;
    case 'template':
      return `de la plantilla ${origin.name}`;
    case 'package':
      return `de ${styleName(origin.selector)} del paquete ${origin.package}`;
  }
}

/** The look that is drawn, each value with who gives it: a class, a base style or the element itself. */
function lookLines({ spec, definitions }: Scope, element: JsonObject): string[] {
  const role = readsLook(spec, definitions) ? lookElements(spec).find((item) => item.element === element)?.role : undefined;
  const look = role ? Object.entries(lookOrigins(spec, element, role, definitions)) : [];
  return look.length > 0 ? [`Aspecto: ${look.map(([key, origin]) => `${key}: ${show(origin.value)} (${originName(origin)})`).join(' · ')}`] : [];
}

const afterList = (t: JsonObject): string[] => (typeof t.after === 'string' ? [t.after] : Array.isArray(t.after) ? t.after.filter((a): a is string => typeof a === 'string') : []);

function groupsOf(scope: Scope, at: Located, id: string | undefined): string[] {
  const all = visits(scope);
  const holders = at.ancestors.flatMap((path) => {
    const v = all.find((x) => full(scope, x.path) === path);
    if (!v) return [];
    const role = roleOf(v.container);
    return [`${v.container === 'states' ? 'estado compuesto' : ROLE_NAME[role]} ${typeof v.obj.id === 'string' ? named(scope, v.obj.id) : (labelOf(v.obj) ?? v.path)}`];
  });
  if (id === undefined) return holders;
  const members = all.flatMap((v) => {
    const list = v.container === 'lanes' ? v.obj.nodes : v.container === 'namespaces' ? v.obj.classes : undefined;
    return Array.isArray(list) && list.includes(id) ? [`${v.container === 'lanes' ? 'carril' : 'namespace'} ${typeof v.obj.id === 'string' ? named(scope, v.obj.id) : v.path}`] : [];
  });
  return [...holders, ...members];
}

/** Whether something of the diagram has this id. */
export const holdsId = (scope: Scope, id: string): boolean => visits(scope).some((v) => v.obj.id === id);

/** What an element is: kind, label, tech, groups, its connections in and out, the actions that use it, comments on it and references stored on it. */
export function explainElement(scope: Scope, ref: string, lineAt: LineAt = noLines): string {
  const at = locate(scope, ref);
  const el = at.element;
  const id = typeof el.id === 'string' ? el.id : undefined;
  const label = labelOf(el);
  const out = [`${at.ref} · ${ROLE_NAME[at.role]} de un diagrama ${scope.type}${label ? ` · "${label}"` : ''}`, `Ruta JSON: ${at.path}${lineNote(lineAt(parsePath(at.path)))}`];
  if (at.role === 'edge') out.push(`Conexión: ${edgeLine(el)}`);
  const facts = FACT_KEYS.flatMap((k) => (el[k] === undefined || (at.role === 'edge' && k === 'kind') ? [] : [`${k}: ${show(el[k] ?? null)}`]));
  if (facts.length > 0) out.push(`Datos: ${facts.join(' · ')}`);
  out.push(...lookLines(scope, el));
  const actions = actionsOn(scope.spec, el, scope.definitions.format);
  if (actions.length > 0) out.push(`En la animación (${actions.length}):`, ...actions);
  for (const k of LIST_KEYS) {
    const list = el[k];
    if (Array.isArray(list) && list.length > 0) out.push(`${k}: ${list.map(show).join(' | ')}`);
  }
  if (Array.isArray(el.endpoints) && id !== undefined) {
    out.push('Endpoints (se nombran caja.id):', ...el.endpoints.flatMap((row) => (isJsonObject(row) ? [`- ${id}.${show(row.id ?? '?')} · ${show(row.method ?? '?')} ${show(row.path ?? '?')}${row.status === undefined ? '' : ` · ${show(row.status)}`}`] : [])));
  }
  if (Array.isArray(el.columns) && el.columns.length > 0) {
    out.push(`Columnas: ${el.columns.map((c) => (isJsonObject(c) ? [c.name, c.type, c.key].filter((x) => typeof x === 'string').join(' ') : show(c))).join(', ')}`);
  }
  const groups = groupsOf(scope, at, id);
  if (groups.length > 0) out.push(`Dentro de: ${groups.join(' › ')}`);
  if (id !== undefined && at.role !== 'edge') {
    const all = visits(scope);
    const edges = all.filter((v) => EDGE_KEYS.has(v.container));
    const rows = Array.isArray(el.endpoints) ? el.endpoints.flatMap((row) => (isJsonObject(row) ? [`${id}.${String(row.id)}`] : [])) : [];
    const names: readonly unknown[] = at.role === 'endpoint' ? [at.ref] : [id, ...rows];
    const incoming = edges.filter((v) => names.includes(v.obj.to)).map((v) => `- ${edgeLine(v.obj)}`);
    const outgoing = edges.filter((v) => names.includes(v.obj.from)).map((v) => `- ${edgeLine(v.obj)}`);
    out.push(`Entradas (${incoming.length}):`, ...incoming, `Salidas (${outgoing.length}):`, ...outgoing);
    if (at.role === 'task') {
      const deps = afterList(el);
      const next = all.filter((v) => v.container === 'tasks' && afterList(v.obj).includes(id)).map((v) => String(v.obj.id));
      if (deps.length > 0) out.push(`Depende de: ${deps.map((d) => named(scope, d)).join(', ')}`);
      if (next.length > 0) out.push(`La siguen: ${next.map((d) => named(scope, d)).join(', ')}`);
    }
    const positions = scope.spec.positions;
    const pos = isJsonObject(positions) ? positions[id] : undefined;
    if (isJsonObject(pos)) out.push(`Posición fijada: ${show(pos.x ?? null)}, ${show(pos.y ?? null)}`);
  }
  const refs = REFERENCE_KEYS.flatMap((k) => {
    const v = el[k];
    if (v === undefined || (at.role === 'edge' && k === 'evidence')) return [];
    return [`- ${k}: ${Array.isArray(v) ? v.map(show).join(', ') : show(v)}`];
  });
  out.push(refs.length > 0 ? 'Referencias (código, notas, enlaces):' : 'Referencias: (ninguna)', ...refs);
  const comments = id === undefined ? [] : listComments(scope.spec).filter((c) => c.comment.on === id);
  out.push(comments.length > 0 ? `Comentarios sobre ${id} (${comments.length}):` : 'Comentarios: (ninguno)', ...comments.map(describeComment));
  out.push(`JSON: ${JSON.stringify(el)}`);
  return out.join('\n');
}
