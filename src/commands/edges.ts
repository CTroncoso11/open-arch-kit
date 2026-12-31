import { z } from 'zod';
import {
  addEdge,
  anchorIds,
  allowsSelfLoop,
  ARCH_KINDS,
  bindRelation,
  CLASS_KINDS,
  CLASS_RELATION_KINDS,
  clearRelationKey,
  EDGE_KINDS,
  edgeAt,
  edgeEnds,
  edgeObjects,
  edgePreset,
  ER_KINDS,
  findEdge,
  findShape,
  FLOW_KINDS,
  graphKind,
  hasManualPath,
  KEY_REFUSAL_TEXT,
  patchEdge,
  reconnectEdge,
  REFUSAL_TEXT,
  resetPath,
  reverseEdge,
  STATE_KINDS,
  setEndSide,
  setLabelAt,
  setRelationKey,
  setVia,
  shapeKind,
  tie,
  tieBetween,
  type Box,
  type JsonObject,
  type Patch,
  type VisualKind,
} from '../model/index.js';
import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import { boxParts, portEndIn } from 'oak-format/engine/model/four/box-parts.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { fieldSchema } from '../model/fields.js';
import { FORMAT_DATA } from 'oak-format/engine/model/look/rules.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { isRefusal, resolveRef, targetRef, type Refusal } from './refs.js';
import { EdgeLineSchema, EdgeMarkerSchema, EdgeSideSchema } from 'oak-format/engine/specs/style.js';
import { RefSchema } from './schemas.js';
import { defineCommand, edited, POSITIONED, refuse, type CommandResult } from './types.js';
import { commandsTexts } from '../i18n/commands.js';
import type { EdgeEnd } from '../model/edit/edges.js';

export interface LinkOptions {
  /** What the file defines for all its pages: the templates with the ports. */
  shared?: Definitions | undefined;
  kind?: string | undefined;
  label?: string | undefined;
  fromColumns?: readonly string[] | undefined;
  toColumns?: readonly string[] | undefined;
}

/** The kinds each graph type accepts on its nodes and on its connections. */
export const NODE_KINDS: Readonly<Record<VisualKind, readonly string[]>> = {
  flow: FLOW_KINDS,
  architecture: ARCH_KINDS,
  er: ER_KINDS,
  class: CLASS_KINDS,
  state: STATE_KINDS,
};

const CONNECTION_KINDS: Readonly<Record<VisualKind, readonly string[]>> = {
  flow: EDGE_KINDS,
  architecture: EDGE_KINDS,
  er: [],
  class: CLASS_RELATION_KINDS,
  state: EDGE_KINDS,
};

/** Where a connection can go: the boxes, their ports (`box.port`), and in an architecture also their rows (`box.row`), each with the box that has it. */
function endsOf(doc: JsonObject, shared: Definitions | undefined): (id: string) => string | undefined {
  const boxes = new Set(edgeEnds(doc));
  const pieces = pieceIndex(doc, FORMAT_DATA);
  const parts = boxParts(doc, shared);
  return (id) => {
    if (boxes.has(id)) return id;
    if (pieces.piece(id)?.path.includes('endpoints')) return boxOfRow(id);
    const end = portEndIn(parts, id);
    return end?.port && end.box;
  };
}

/** Adds the edge `from → to`; refuses unknown ends, self-loops where the type forbids them and duplicates. */
function linkNodes(doc: JsonObject, from: string, to: string, opts: LinkOptions = {}): JsonObject | Refusal {
  const boxOf = endsOf(doc, opts.shared);
  const missing = [from, to].find((id) => boxOf(id) === undefined);
  if (missing !== undefined) return { refused: commandsTexts().common.noElement(missing) };
  if (boxOf(from) === boxOf(to) && !allowsSelfLoop(doc)) return { refused: REFUSAL_TEXT.self };
  const key = opts.fromColumns === undefined && opts.toColumns === undefined ? undefined : { fromColumns: opts.fromColumns, toColumns: opts.toColumns };
  if (findEdge(doc, from, to, opts.kind, key) >= 0) return { refused: REFUSAL_TEXT.duplicate };
  const added = addEdge(doc, from, to, opts.kind, key);
  return opts.label === undefined ? added.doc : patchEdge(added.doc, added.index, { label: opts.label });
}

const isFree = (doc: JsonObject, id: string): boolean => findShape(doc, id) !== undefined;

/** Joins a free shape with anything (a node, a zone, another shape), in any diagram type, with an arrow tied to both. */
function linkFree(doc: JsonObject, from: string, to: string, boxes: Record<string, Box>, label?: string, fields?: JsonObject): { doc: JsonObject; id: string } | Refusal {
  const known = anchorIds(doc);
  const missing = [from, to].find((id) => !known.has(id));
  if (missing !== undefined) return { refused: commandsTexts().common.noElement(missing) };
  if (from === to) return { refused: REFUSAL_TEXT.self };
  const arrow = [from, to].find((id) => findShape(doc, id)?.kind === 'arrow');
  if (arrow !== undefined) return { refused: commandsTexts().edges.freeArrow(arrow) };
  if (tieBetween(doc, from, to)) return { refused: REFUSAL_TEXT.duplicate };
  return tie(doc, from, to, boxes, { label, ...(fields ? { fields } : {}) });
}

/** `linkNodes` between nodes of the diagram, `linkFree` as soon as one end is a free shape. */
export function linkAny(doc: JsonObject, from: string, to: string, boxes: Record<string, Box>, opts: LinkOptions = {}): JsonObject | Refusal {
  if (!isFree(doc, from) && !isFree(doc, to)) return linkNodes(doc, from, to, opts);
  const made = linkFree(doc, from, to, boxes, opts.label);
  return isRefusal(made) ? made : made.doc;
}

/** The index of the edge a ref names, or the refusal. */
export function edgeIndex(doc: JsonObject, ref: string, what: string): number | Refusal {
  const t = resolveRef(doc, ref);
  if (isRefusal(t)) return t;
  return t.kind === 'edge' ? t.index : { refused: `${what}: ${commandsTexts().edges.notConnection(ref)}` };
}

/** Whether another relation besides `index` joins the same two entities. */
export function hasOtherRelation(doc: JsonObject, index: number, from: string, to: string): boolean {
  return edgeObjects(doc).some((relation, i) => i !== index && relation.from === from && relation.to === to);
}

/** A relation between tables only has the cardinalities that the drawing knows; the other lines write any text. */
export const cardinalityProblem = (cards: { fromCard?: unknown; toCard?: unknown }): string | undefined =>
  [cards.fromCard, cards.toCard].flatMap((card) => (typeof card === 'string' ? (fieldSchema('erRelation', 'fromCard')?.safeParse(card).error?.issues[0]?.message ?? []) : []))[0];

export const connectCommand = defineCommand({
  name: 'connect',
  title: 'Conectar elementos',
  description:
    'Agrega una conexión de un elemento a otro. Entre nodos es una conexión del diagrama; si un extremo es una forma libre (en cualquier tipo de diagrama), es una flecha pegada a los dos elementos, que los sigue al moverlos. De un nodo a otro, con tipo (kind), etiqueta y preset (list_shapes) opcionales. Acepta marcadores start/end (incluye pata de gallo: cf-one, cf-zero-one, cf-many, cf-zero-many), línea line, multiplicidades fromCard/toCard y roles fromRole/toRole. Un preset con relation fija el tipo de relación de clase; con edge aplica su estilo a la conexión. En ER, fromColumns y toColumns fijan la clave foránea de la relación; sin ellas la clave se deduce y se crean las columnas que falten cuando es la primera relación entre esas tablas. No duplica una conexión que ya existe. Un solo paso deshacible.',
  args: z.object({
    from: z.string().min(1).describe('Id del nodo o de la forma libre de origen.'),
    to: z.string().min(1).describe('Id del nodo o de la forma libre de destino; caja.fila para un endpoint, caja.puerto para un puerto de su elemento.'),
    kind: z.string().optional().describe('Tipo de conexión del diagrama (flow, sync, async, prop...) o de relación de clase.'),
    label: z.string().optional().describe('Etiqueta de la conexión.'),
    preset: z.string().optional().describe('Preset de conexión (list_shapes): relation en relaciones de clase, edge en conexiones normales.'),
    start: EdgeMarkerSchema.optional().describe('Marcador inicial: none, arrow, open, triangle, diamond, circle, cross, slash, cf-one, cf-zero-one, cf-many, cf-zero-many.'),
    end: EdgeMarkerSchema.optional().describe('Marcador final (mismos valores que start).'),
    line: EdgeLineSchema.optional().describe('Línea: solid, dashed o dotted.'),
    exit: EdgeSideSchema.optional().describe('Lado fijo por donde sale: top, right, bottom, left (default: automático).'),
    enter: EdgeSideSchema.optional().describe('Lado fijo por donde entra (default: automático).'),
    fromCard: z.string().optional().describe('Multiplicidad en el origen.'),
    toCard: z.string().optional().describe('Multiplicidad en el destino.'),
    fromRole: z.string().optional().describe('Rol en el origen.'),
    toRole: z.string().optional().describe('Rol en el destino.'),
    fromColumns: z.array(z.string()).optional().describe('Columnas de la entidad from que forman la clave foránea (solo ER); van con toColumns.'),
    toColumns: z.array(z.string()).optional().describe('Columnas de la entidad to que forman la clave foránea (solo ER); van con fromColumns.'),
  }),
  scope: 'diagram',
  run(doc, { from, to, kind, label, preset, start, end, line, exit, enter, fromCard, toCard, fromRole, toRole, fromColumns, toColumns }, ctx): CommandResult {
    const config = preset !== undefined ? edgePreset(preset) : undefined;
    if (preset !== undefined && !config) return refuse(`connect: ${commandsTexts().edges.noPreset(preset)}`);
    const diagram = graphKind(doc);
    if (isFree(doc, from) || isFree(doc, to)) {
      const look = { start: start ?? config?.edge?.start, end: end ?? config?.edge?.end, line: line ?? config?.edge?.line, exit, enter };
      const fields = Object.fromEntries(Object.entries(look).flatMap(([key, v]) => (v === undefined ? [] : [[key, v]])));
      const made = linkFree(doc, from, to, ctx.boxes, label ?? config?.edge?.label, fields);
      if (isRefusal(made)) return refuse(made.refused);
      return edited(doc, made.doc, [made.id], commandsTexts().edges.connected(from, to), { kind: 'shape', ids: [made.id] });
    }
    if (diagram === undefined) {
      const type = typeof doc.type === 'string' ? doc.type : commandsTexts().common.untyped;
      return refuse(`connect: ${commandsTexts().edges.connectNotApplicable(type, POSITIONED.join(', '))}`);
    }
    const isClass = diagram === 'class';
    const isEr = diagram === 'er';
    const explicitKey = fromColumns !== undefined || toColumns !== undefined;
    if (explicitKey && !isEr) return refuse(`connect: ${commandsTexts().edges.columnsOnlyEr}`);
    if (explicitKey && (fromColumns === undefined || toColumns === undefined)) {
      return refuse(`connect: ${commandsTexts().edges.columnsTogether}`);
    }
    const edgeKind = kind ?? (isClass ? config?.relation : config?.edge?.kind);
    const allowedKinds = CONNECTION_KINDS[diagram];
    if (edgeKind !== undefined && !allowedKinds.includes(edgeKind)) {
      const t = commandsTexts().edges;
      return refuse(`connect: ${allowedKinds.length === 0 ? t.noKind(diagram) : t.badKind(edgeKind, diagram, allowedKinds.join(', '))}`);
    }
    if (isEr) {
      const wrong = cardinalityProblem({ fromCard, toCard });
      if (wrong !== undefined) return refuse(`connect: ${wrong}`);
    }
    const edgeLabel = label ?? (isClass ? undefined : config?.edge?.label);
    const linkOpts: LinkOptions = { kind: edgeKind, label: edgeLabel, shared: ctx.shared };
    if (fromColumns !== undefined && toColumns !== undefined) {
      linkOpts.fromColumns = fromColumns;
      linkOpts.toColumns = toColumns;
    }
    const next = linkNodes(doc, from, to, linkOpts);
    if (isRefusal(next)) return refuse(next.refused);
    const index = edgeObjects(next).length - 1;
    const patch: Patch = { ...(exit ? { exit } : {}), ...(enter ? { enter } : {}) };
    if (!isClass && !isEr && config?.edge) {
      if (config.edge.start !== undefined) patch.start = config.edge.start;
      if (config.edge.end !== undefined) patch.end = config.edge.end;
      if (config.edge.line !== undefined) patch.line = config.edge.line;
    }
    if (!isClass && !isEr) {
      if (start !== undefined) patch.start = start;
      if (end !== undefined) patch.end = end;
      if (line !== undefined) patch.line = line;
    }
    if (isClass || !isEr) {
      if (fromCard !== undefined) patch.fromCard = fromCard;
      if (toCard !== undefined) patch.toCard = toCard;
      if (fromRole !== undefined) patch.fromRole = fromRole;
      if (toRole !== undefined) patch.toRole = toRole;
    } else {
      if (fromCard !== undefined) patch.fromCard = fromCard;
      if (toCard !== undefined) patch.toCard = toCard;
    }
    let resultDoc = Object.keys(patch).length > 0 ? patchEdge(next, index, patch) : next;
    if (isEr) {
      if (fromColumns !== undefined && toColumns !== undefined) {
        const keyed = setRelationKey(resultDoc, index, fromColumns, toColumns);
        if ('refused' in keyed) return refuse(keyed.refused);
        resultDoc = keyed.doc;
      } else {
        const create = !hasOtherRelation(resultDoc, index, from, to);
        const bound = bindRelation(resultDoc, index, { create });
        if ('refused' in bound) {
          if (bound.refused === 'missing' || bound.refused === 'needs-column') return refuse(KEY_REFUSAL_TEXT[bound.refused]);
        } else resultDoc = bound.doc;
      }
    }
    return edited(doc, resultDoc, [`${from}->${to}`], commandsTexts().edges.connected(from, to), { kind: 'edge', index });
  },
});

const reverseEdgeCommand = defineCommand({
  name: 'reverse_edge',
  title: 'Invertir conexión',
  description: 'Invierte el sentido de una conexión: cambia sus extremos, sus cardinalidades y el trazado manual, así la línea mantiene su forma. Un solo paso deshacible.',
  args: z.object({ id: RefSchema }),
  scope: 'diagram',
  types: POSITIONED,
  run(doc, { id }) {
    const index = edgeIndex(doc, id, 'reverse_edge');
    if (isRefusal(index)) return refuse(index.refused);
    const next = reverseEdge(doc, index);
    return edited(doc, next, [targetRef(doc, { kind: 'edge', index })], commandsTexts().edges.reversed(id), { kind: 'edge', index });
  },
});

/** `reconnectEdge`, also onto a row of a box; a connection from a box to one of its own rows is a loop. */
function reconnected(doc: JsonObject, index: number, end: EdgeEnd, node: string, shared: Definitions | undefined): ReturnType<typeof reconnectEdge> {
  const edge = edgeAt(doc, index);
  const other = edge?.[end === 'from' ? 'to' : 'from'];
  const boxOf = endsOf(doc, shared);
  const box = boxOf(node);
  if (!edge || typeof other !== 'string' || box === undefined) return { refused: 'missing' };
  if (edge[end] === node) return { doc };
  if (box === boxOf(other) && !allowsSelfLoop(doc)) return { refused: 'self' };
  if (box === node) return reconnectEdge(doc, index, end, node);
  const [from, to] = end === 'from' ? [node, other] : [other, node];
  if (findEdge(doc, from, to, typeof edge.kind === 'string' ? edge.kind : undefined) >= 0) return { refused: 'duplicate' };
  return { doc: patchEdge(doc, index, { [end]: node, via: undefined, labelAt: undefined }) };
}

const reconnectEdgeCommand = defineCommand({
  name: 'reconnect_edge',
  title: 'Reconectar conexión',
  description:
    'Mueve un extremo de una conexión (from: salida, to: entrada) a otro nodo y, con side, fija el lado del nodo donde llega; el trazado manual se descarta. Rechaza bucles donde el tipo no los admite y conexiones repetidas. Un solo paso deshacible.',
  args: z.object({
    id: RefSchema,
    end: z.enum(['from', 'to']).describe('Extremo que se mueve: from (salida) o to (entrada).'),
    node: z.string().min(1).describe('Id del nodo nuevo para ese extremo, o caja.fila de un endpoint.'),
    side: EdgeSideSchema.optional().describe('Lado del nodo: top, right, bottom, left (default: automático).'),
  }),
  scope: 'diagram',
  types: POSITIONED,
  run(doc, { id, end, node, side }, ctx) {
    const index = edgeIndex(doc, id, 'reconnect_edge');
    if (isRefusal(index)) return refuse(index.refused);
    const original = edgeAt(doc, index);
    const r = reconnected(doc, index, end, node, ctx.shared);
    if ('refused' in r) return refuse(REFUSAL_TEXT[r.refused]);
    let next = setEndSide(r.doc, index, end, side);
    if (graphKind(doc) === 'er' && original && original[end] !== node && original.fromColumns !== undefined && original.toColumns !== undefined) {
      const relation = edgeAt(next, index);
      const from = relation && typeof relation.from === 'string' ? relation.from : '';
      const to = relation && typeof relation.to === 'string' ? relation.to : '';
      const cleared = clearRelationKey(next, index);
      const create = !hasOtherRelation(cleared, index, from, to);
      const bound = bindRelation(cleared, index, { create });
      if ('refused' in bound) {
        if (bound.refused === 'missing' || bound.refused === 'needs-column') return refuse(KEY_REFUSAL_TEXT[bound.refused]);
        next = cleared;
      } else next = bound.doc;
    }
    return edited(doc, next, [targetRef(next, { kind: 'edge', index })], commandsTexts().edges.reconnected(id, end, node), { kind: 'edge', index });
  },
});

function routeEdgeIndex(doc: JsonObject, ref: string, what: string): number | Refusal {
  const t = resolveRef(doc, ref);
  if (isRefusal(t)) return t;
  if (t.kind === 'edge') return t.index;
  const shape = t.kind === 'shape' ? findShape(doc, t.id) : undefined;
  if (shape && shapeKind(shape) === 'arrow') {
    return { refused: `${what}: ${commandsTexts().edges.freeArrowRoute(ref)}`, instead: ['style {route}'] };
  }
  return { refused: `${what}: ${commandsTexts().edges.notConnection(ref)}` };
}

const edgeRouteCommand = defineCommand({
  name: 'edge_route',
  title: 'Trazado manual de conexión',
  description:
    'Ajusta el recorrido de una conexión sin reconectarla: via son los puntos de quiebre en orden (px, hasta 64; null o [] los quita), exit y enter fijan el lado fijo por donde sale o entra (top, right, bottom, left; null los deja automáticos) sin mover los extremos, labelAt coloca la etiqueta a lo largo de la línea (0 a 1; null la centra) y reset quita quiebres, lados fijos y posición de etiqueta. Para cambiar los extremos usa reconnect_edge; para el tipo de línea, marcadores o el trazado de una flecha libre usa style (route: ortho, curved, straight). Un solo paso deshacible.',
  args: z
    .object({
      id: RefSchema.describe('Conexión: "origen->destino" o "edges.N".'),
      via: z.array(z.object({ x: z.number(), y: z.number() })).max(64).nullable().optional().describe('Puntos de quiebre en orden; null o [] los quita.'),
      exit: EdgeSideSchema.nullable().optional().describe('Lado de salida fijo: top, right, bottom, left; null lo deja automático.'),
      enter: EdgeSideSchema.nullable().optional().describe('Lado de entrada fijo: top, right, bottom, left; null lo deja automático.'),
      labelAt: z.number().min(0).max(1).nullable().optional().describe('Posición de la etiqueta a lo largo de la conexión (0 a 1); null la centra.'),
      reset: z.boolean().optional().describe('Restablece el recorrido: quita quiebres, lados fijos y posición de etiqueta.'),
    })
    .refine((v) => v.via !== undefined || v.exit !== undefined || v.enter !== undefined || v.labelAt !== undefined || v.reset !== undefined, {
      error: () => commandsTexts().edges.routeNeedsField,
    })
    .refine((v) => v.reset !== true || (v.via === undefined && v.exit === undefined && v.enter === undefined && v.labelAt === undefined), {
      error: () => commandsTexts().edges.resetAlone,
    }),
  scope: 'diagram',
  run(doc, args) {
    const index = routeEdgeIndex(doc, args.id, 'edge_route');
    if (isRefusal(index)) return refuse(index.refused, index.instead);
    const t = commandsTexts().edges;
    const selection = { kind: 'edge' as const, index };
    const touched = [targetRef(doc, { kind: 'edge', index })];
    if (args.reset === true) {
      const next = hasManualPath(doc, index) ? resetPath(doc, index) : doc;
      return edited(doc, next, touched, t.routeReset(args.id), selection);
    }
    const parts: string[] = [];
    let next = doc;
    if (args.via !== undefined) {
      const via = args.via ?? [];
      next = setVia(next, index, via);
      parts.push(via.length > 0 ? t.bends(via.length) : t.noBends);
    }
    if (args.exit !== undefined) {
      next = setEndSide(next, index, 'from', args.exit ?? undefined);
      parts.push(args.exit === null ? t.exitAuto : t.exit(args.exit));
    }
    if (args.enter !== undefined) {
      next = setEndSide(next, index, 'to', args.enter ?? undefined);
      parts.push(args.enter === null ? t.enterAuto : t.enter(args.enter));
    }
    if (args.labelAt !== undefined) {
      if (args.labelAt === null) {
        next = patchEdge(next, index, { labelAt: undefined });
        parts.push(t.labelCentered);
      } else {
        const at = Math.min(1, Math.max(0, args.labelAt));
        next = setLabelAt(next, index, at);
        parts.push(t.labelAt(Math.round(at * 100) / 100));
      }
    }
    return edited(doc, next, touched, t.routed(args.id, parts.join(', ')), selection);
  },
});

export const EDGE_COMMANDS = [connectCommand, reverseEdgeCommand, reconnectEdgeCommand, edgeRouteCommand];
