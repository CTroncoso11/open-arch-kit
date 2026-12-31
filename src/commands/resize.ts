import { z } from 'zod';
import {
  MIN_SIDE,
  NODE_SIDE_MAX,
  catalogEntryOfShape,
  findNode,
  findShape,
  graphKind,
  isFixedAspect,
  isObject,
  objectAt,
  patchElements,
  reshapeAll,
  resizeNodes,
  shapeBox,
  shapeDefaultSize,
  shapeKind,
  type Box,
  type JsonObject,
  type Patch,
  type Selection,
  type Size,
} from '../model/index.js';
import {
  MIN_NODE_SIDE,
  RESIZE_HANDLES,
  resizeBox,
  type ResizeOptions,
} from '../model/edit/resize.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { isRefusal, resolveRefs, targetRef, type Refusal, type Target } from './refs.js';
import { RefListSchema } from './schemas.js';
import { defineCommand, edited, refuse } from './types.js';
import { TYPICAL_SIZE, nodeResizer, nodeSize } from '../size/index.js';
import { pieceRoles } from 'oak-format/engine/model/look/pieces.js';
import { pieceBox, pieceLook } from '../model/pieces.js';
import { commandsTexts } from '../i18n/commands.js';
import { num } from 'oak-format/engine/size/read.js';
import type { Point } from 'oak-format/engine/model/model.js';

const ResizeHandleSchema = z.enum(RESIZE_HANDLES);

const StartBoxSchema = z.object({
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
});

type Resizable =
  | { kind: 'node'; id: string; ref: string }
  | { kind: 'shape'; id: string; ref: string }
  | { kind: 'mind'; path: string; ref: string }
  /** A piece that the layout places: its look makes it bigger or smaller. */
  | { kind: 'piece'; path: string; ref: string };

const isMindPath = (doc: JsonObject, path: string): boolean =>
  doc.type === 'mindmap' && (path === 'root' || path.startsWith('root.')) && objectAt(doc, path) !== undefined;

function classify(doc: JsonObject, targets: readonly Target[], refs: readonly string[]): Resizable[] | Refusal {
  const out: Resizable[] = [];
  const roles = pieceRoles(doc);
  for (const [i, t] of targets.entries()) {
    const label = refs[i] ?? targetRef(doc, t);
    if (t.kind === 'node') {
      out.push({ kind: 'node', id: t.id, ref: t.id });
    } else if (t.kind === 'shape') {
      out.push({ kind: 'shape', id: t.id, ref: t.id });
    } else if (t.kind === 'part' && isMindPath(doc, t.path)) {
      out.push({ kind: 'mind', path: t.path, ref: t.path });
    } else if (t.kind === 'part' && roles.get(t.path) === 'piece') {
      out.push({ kind: 'piece', path: t.path, ref: t.path });
    } else if (t.kind === 'zone' || t.kind === 'lane' || t.kind === 'note') {
      return { refused: `resize: ${commandsTexts().resize.fitsContent(label)}` };
    } else {
      return { refused: `resize: ${commandsTexts().resize.notResizable(label)}` };
    }
  }
  return out;
}

function pointOf(doc: JsonObject, id: string): Point | undefined {
  const pos = isObject(doc.positions) ? doc.positions[id] : undefined;
  return isObject(pos) && typeof pos.x === 'number' && typeof pos.y === 'number' ? { x: pos.x, y: pos.y } : undefined;
}

function startBoxOf(doc: JsonObject, r: Resizable, boxes: Record<string, Box>, start?: Box, shared?: Definitions): Box {
  const box = start ?? boxes[r.ref];
  if (r.kind === 'node') {
    if (box) return { x: box.x, y: box.y, w: box.w, h: box.h };
    const own = nodeSize(resolveLook(doc, shared), r.id) ?? TYPICAL_SIZE[graphKind(doc) ?? 'architecture'];
    const point = pointOf(doc, r.id);
    return { x: point?.x ?? 0, y: point?.y ?? 0, w: own.w, h: own.h };
  }
  if (r.kind === 'shape') return box ?? shapeBox(findShape(resolveLook(doc, shared), r.id) ?? {});
  if (r.kind === 'piece' && box) return start ?? pieceBox(resolveLook(doc, shared), r.path, box);
  const node = objectAt(doc, r.path);
  return {
    x: box?.x ?? 0,
    y: box?.y ?? 0,
    w: box?.w ?? num(node?.w) ?? MIN_NODE_SIDE,
    h: box?.h ?? num(node?.h) ?? MIN_NODE_SIDE,
  };
}

function optionsFor(doc: JsonObject, r: Resizable): ResizeOptions {
  const min: Size = r.kind === 'shape' ? { w: MIN_SIDE, h: MIN_SIDE } : { w: MIN_NODE_SIDE, h: MIN_NODE_SIDE };
  if (r.kind === 'mind') return { min };
  if (r.kind === 'piece') return { min, fixedAspect: true, turn: num(objectAt(doc, r.path)?.rotate) };
  const obj = r.kind === 'node' ? findNode(doc, r.id) : findShape(doc, r.id);
  return { min, fixedAspect: isFixedAspect(doc, r.id), turn: num(obj?.rotate) };
}

/** Sizes that go into the document together. */
interface Sizes {
  nodes: { id: string; box: Box }[];
  shapes: { id: string; box: Box }[];
  patches: { ref: { kind: 'node'; id: string } | { kind: 'part'; path: string }; patch: Patch }[];
}

/** A side as the document accepts it. */
const side = (v: number): number => Math.min(NODE_SIDE_MAX, Math.round(v));

function addSize({ nodes, shapes, patches }: Sizes, r: Resizable, box: Box, laid: Box | undefined): void {
  if (r.kind === 'node') nodes.push({ id: r.id, box });
  else if (r.kind === 'shape') shapes.push({ id: r.id, box });
  else if (r.kind === 'mind') patches.push({ ref: { kind: 'part', path: r.path }, patch: { w: side(box.w), h: side(box.h) } });
  else if (laid) patches.push({ ref: { kind: 'part', path: r.path }, patch: pieceLook(laid, box) });
}

function addReset({ shapes, patches }: Sizes, r: Resizable, doc: JsonObject): void {
  if (r.kind === 'node') patches.push({ ref: { kind: 'node', id: r.id }, patch: { w: undefined, h: undefined, width: undefined } });
  else if (r.kind === 'mind') patches.push({ ref: { kind: 'part', path: r.path }, patch: { w: undefined, h: undefined } });
  else if (r.kind === 'piece') patches.push({ ref: { kind: 'part', path: r.path }, patch: { scale: undefined } });
  else {
    const shape = findShape(doc, r.id);
    const kind = shape ? shapeKind(shape) : 'rect';
    const entry = shape ? catalogEntryOfShape(shape) : undefined;
    const size = entry && (entry.size.w > 0 || entry.size.h > 0) ? entry.size : shapeDefaultSize(kind);
    shapes.push({ id: r.id, box: { x: num(shape?.x) ?? 0, y: num(shape?.y) ?? 0, w: size.w, h: size.h } });
  }
}

const withSizes = (doc: JsonObject, { nodes, shapes, patches }: Sizes, boxes: Record<string, Box>): JsonObject => patchElements(reshapeAll(resizeNodes(doc, nodes, boxes), shapes), patches);

function selectionOfResized(list: readonly Resizable[]): Selection | undefined {
  const nodes = list.flatMap((r) => (r.kind === 'node' ? [r.id] : r.kind === 'shape' ? [] : [r.path]));
  if (nodes.length > 0) return { kind: 'node', ids: nodes };
  const shapes = list.flatMap((r) => (r.kind === 'shape' ? [r.id] : []));
  return shapes.length > 0 ? { kind: 'shape', ids: shapes } : undefined;
}

const isArrow = (doc: JsonObject, r: Resizable): boolean => {
  if (r.kind !== 'shape') return false;
  const shape = findShape(doc, r.id);
  return shape !== undefined && shapeKind(shape) === 'arrow';
};

const resizeCommand = defineCommand({
  name: 'resize',
  title: 'Redimensionar',
  description:
    'Cambia el tamaño de nodos, formas libres, nodos de mapa mental o piezas de los demás diagramas (estas crecen enteras, con su texto: es su scale). Con handle + x, y: arrastra esa asa hasta el punto (las esquinas mantienen la proporción salvo keepRatio: false; los lados estiran un solo eje). Con w y/o h: tamaño nuevo con la esquina superior izquierda fija. reset: true quita el tamaño manual. El texto nunca queda más chico que lo que necesita. Un solo paso deshacible.',
  args: z.object({
    ids: RefListSchema,
    handle: ResizeHandleSchema.optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    w: z.number().positive().max(NODE_SIDE_MAX).optional(),
    h: z.number().positive().max(NODE_SIDE_MAX).optional(),
    keepRatio: z.boolean().optional(),
    reset: z.boolean().optional(),
    start: StartBoxSchema.optional(),
  }),
  scope: 'diagram',
  needs: { boxes: true },
  run(doc, args, ctx) {
    const { ids, handle, x, y, w, h, keepRatio, reset, start } = args;
    const t = commandsTexts().resize;
    const resetMode = reset === true;
    if (resetMode) {
      if (handle !== undefined || x !== undefined || y !== undefined || w !== undefined || h !== undefined || start !== undefined) {
        return refuse(`resize: ${t.oneMode}`);
      }
    } else if (handle !== undefined) {
      if (w !== undefined || h !== undefined) return refuse(`resize: ${t.oneMode}`);
      if (x === undefined || y === undefined) return refuse(`resize: ${t.handleNeedsPoint}`);
      if (ids.length !== 1) return refuse(`resize: ${t.handleNeedsOneId}`);
    } else {
      if (x !== undefined || y !== undefined) return refuse(`resize: ${t.pointNeedsHandle}`);
      if (w === undefined && h === undefined) return refuse(`resize: ${t.oneMode}`);
      if (start !== undefined && ids.length !== 1) return refuse(`resize: ${t.startNeedsOneId}`);
    }

    const targets = resolveRefs(doc, ids);
    if (isRefusal(targets)) return refuse(`resize: ${targets.refused}`);
    const list = classify(doc, targets, ids);
    if (isRefusal(list)) return refuse(list.refused);

    let next = doc;
    let sizes: Sizes = { nodes: [], shapes: [], patches: [] };
    const waiting = new Set<string>();
    const touched: string[] = [];
    for (const r of list) {
      // The second size of an element starts from the first one.
      if (waiting.has(r.ref)) {
        next = withSizes(next, sizes, ctx.boxes);
        sizes = { nodes: [], shapes: [], patches: [] };
        waiting.clear();
      }
      waiting.add(r.ref);
      if (!resetMode && isArrow(doc, r)) {
        return refuse(`resize: ${t.arrow(r.ref)}`);
      }
      if (resetMode) {
        addReset(sizes, r, next);
        touched.push(r.ref);
        continue;
      }
      if (r.kind === 'piece' && !ctx.boxes[r.ref]) return refuse(`resize: ${t.missingBox(r.ref)}`);
      const opts = optionsFor(doc, r);
      const sized = r.kind === 'shape' || r.kind === 'piece' ? resizeBox : r.kind === 'node' ? nodeResizer(next, r.id, ctx.shared) : nodeResizer(next, r.path, ctx.shared);
      if (handle !== undefined) {
        const boxStart = start ?? (ctx.boxes[r.ref] && startBoxOf(next, r, ctx.boxes, undefined, ctx.shared));
        if (!boxStart) return refuse(`resize: ${t.missingBox(r.ref)}`);
        const box = sized(boxStart, handle, { x: x ?? 0, y: y ?? 0 }, { ...opts, keepRatio });
        addSize(sizes, r, box, ctx.boxes[r.ref]);
      } else {
        if (opts.fixedAspect === true && w !== undefined && h !== undefined) {
          return refuse(`resize: ${t.fixedRatio(r.ref)}`);
        }
        const startBox = startBoxOf(next, r, ctx.boxes, start, ctx.shared);
        const oneAxis = (w === undefined) !== (h === undefined);
        const lockRatio = (keepRatio === true || opts.fixedAspect === true) && oneAxis && startBox.w > 0 && startBox.h > 0;
        const wantW = w ?? (lockRatio && h !== undefined ? (h * startBox.w) / startBox.h : startBox.w);
        const wantH = h ?? (lockRatio && w !== undefined ? (w * startBox.h) / startBox.w : startBox.h);
        const box = sized(startBox, 'se', { x: startBox.x + wantW, y: startBox.y + wantH }, { ...opts, turn: 0, keepRatio: lockRatio });
        addSize(sizes, r, box, ctx.boxes[r.ref]);
      }
      touched.push(r.ref);
    }
    next = withSizes(next, sizes, ctx.boxes);
    const summary = t.resized(ids.join(', '));
    return edited(doc, next, touched, summary, selectionOfResized(list));
  },
});

export const RESIZE_COMMANDS = [resizeCommand];
