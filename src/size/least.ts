import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { Size } from 'oak-format/engine/model/edit/placement.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import { isObject, type Box, type JsonObject, type Point } from 'oak-format/engine/model/model.js';
import { findNode, graphKind, patchNode } from 'oak-format/engine/model/ops.js';
import { objectAt } from 'oak-format/engine/model/path.js';
import { layoutMindmap } from 'oak-format/engine/render/mindmap-layout.js';
import { nodeSize } from 'oak-format/engine/size/node.js';
import { StatusSchema } from 'oak-format/engine/specs/style.js';
import type { MindNode } from 'oak-format/engine/specs/mindmap.js';
import { MIN_NODE_SIDE, resizeBox, type ResizeHandle, type ResizeOptions } from '../model/edit/resize.js';

const words = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** An idea alone at its depth: its size does not depend on the others. The schema cannot be loaded in the browser. */
function ideaAt(doc: JsonObject, path: string, asked: Size): Size | undefined {
  const own = objectAt(doc, path);
  if (!own) return undefined;
  const [note, icon] = [words(own.note), words(own.icon)];
  const status = StatusSchema.safeParse(own.status).data;
  let root: MindNode = { label: words(own.label) ?? '', ...asked, ...(note ? { note } : {}), ...(icon ? { icon } : {}), ...(status ? { status } : {}), children: [] };
  for (const _ of path.matchAll(/\.children/g)) root = { label: '', children: [root] };
  const box = layoutMindmap({ root, layout: 'right' }).boxes.reduce((deep, b) => (b.depth > deep.depth ? b : deep));
  return { w: Math.round(box.width), h: Math.round(box.height) };
}

/** The document with only one of its boxes, which is enough to measure it: each measure copies and dresses all that the document has. */
function alone(doc: JsonObject, id: string): JsonObject {
  const kind = graphKind(doc);
  const node = kind && findNode(doc, id);
  if (!node) return doc;
  const { nodes, zones, edges, members } = GRAPHS[kind];
  const { [edges]: links, positions: _positions, shapes: _shapes, comments: _comments, ...rest } = doc;
  if (zones !== undefined) delete rest[zones];
  if (members) delete rest[members.key];
  // A bar of a state is as long as its connections need.
  const own = Array.isArray(links) ? links.filter((link) => isObject(link) && (link.from === id || link.to === id)) : [];
  return { ...rest, [nodes]: [node], [edges]: own };
}

/** The size that a node is drawn at when it asks for this one: never less than its text needs. `key`: its id, or its path in a mind map. */
function drawnAt(doc: JsonObject, key: string, asked: Size, shared?: Definitions): Size | undefined {
  if (doc.type === 'mindmap') return ideaAt(resolveLook(doc, shared), key, asked);
  return findNode(doc, key) && nodeSize(resolveLook(patchNode(doc, key, { ...asked, width: undefined }), shared), key);
}

/**
 * How a node is resized by a handle: it stops where its text would not fit, as the drawing does, so that what is seen
 * during the drag is what stays. A document that cannot be measured keeps only the least of every node.
 */
export function nodeResizer(doc: JsonObject, key: string, shared?: Definitions): (start: Box, handle: ResizeHandle, pointer: Point, opts: ResizeOptions) => Box {
  const known = new Map<number, Size | undefined>();
  const small = alone(doc, key);
  const at = (w: number): Size | undefined => {
    if (!known.has(w)) {
      try {
        known.set(w, drawnAt(small, key, { w, h: MIN_NODE_SIDE }, shared));
      } catch {
        known.set(w, undefined);
      }
    }
    return known.get(w);
  };
  return (start, handle, pointer, opts) => {
    const plain = { w: MIN_NODE_SIDE, h: MIN_NODE_SIDE };
    const narrow = at(MIN_NODE_SIDE);
    if (!narrow) return resizeBox(start, handle, pointer, { ...opts, min: plain });
    // What is already smaller stays so: a drag never makes a box grow by itself.
    const w = Math.max(plain.w, Math.min(narrow.w, start.w));
    const first = resizeBox(start, handle, pointer, { ...opts, min: { w, h: plain.h } });
    const needed = at(first.w)?.h ?? plain.h;
    const h = Math.max(plain.h, first.w >= start.w ? Math.min(needed, start.h) : needed);
    return first.h >= h ? first : resizeBox(start, handle, pointer, { ...opts, min: { w, h }, growsDown: true });
  };
}
