import { catalogEntryOf } from 'oak-format/engine/model/catalog.js';
import type { JsonObject, VisualKind } from 'oak-format/engine/model/model.js';
import { edgeAt, findLane, findNode, findZone } from 'oak-format/engine/model/ops.js';
import { recipeOf } from 'oak-format/engine/render/shape-geometry.js';
import { useDoc } from '../../store/doc';
import type { FieldDef } from './fields';
import type { Selection } from '../../store/selected';

export type Target = { kind: 'root' } | { kind: 'node'; id: string } | { kind: 'zone'; id: string } | { kind: 'lane'; id: string } | { kind: 'edge'; index: number };

export function targetOf(sel: Selection): Target | undefined {
  switch (sel.kind) {
    case 'none':
      return { kind: 'root' };
    case 'node':
      return sel.ids.length === 1 && sel.ids[0] !== undefined ? { kind: 'node', id: sel.ids[0] } : undefined;
    case 'zone':
    case 'lane':
      return { kind: sel.kind, id: sel.id };
    case 'edge':
      return { kind: 'edge', index: sel.index };
  }
}

export function readTarget(doc: JsonObject, t: Target): JsonObject | undefined {
  switch (t.kind) {
    case 'root':
      return doc;
    case 'node':
      return findNode(doc, t.id);
    case 'zone':
      return findZone(doc, t.id);
    case 'lane':
      return findLane(doc, t.id);
    case 'edge':
      return edgeAt(doc, t.index);
  }
}

/** Only the outline of a rectangle has corners to round; what is written already can be taken out. */
function hasCorners(kind: VisualKind, node: JsonObject): boolean {
  const geometry = catalogEntryOf(kind, node)?.geometry;
  return node.radius !== undefined || geometry === undefined || recipeOf(geometry).corners === true;
}

export const fieldsForNodes = (defs: readonly FieldDef[], kind: VisualKind, nodes: readonly JsonObject[]): readonly FieldDef[] =>
  nodes.some((node) => hasCorners(kind, node)) ? defs : defs.filter(({ k }) => k !== 'radius');

/** Typing coalesces into one undo step per burst; discrete edits (selects, checks, buttons) push their own step. */
export function applyEdit(fn: (doc: JsonObject) => JsonObject | undefined, typing = false): boolean {
  return useDoc.getState().edit(fn, typing ? 'coalesce' : 'push');
}
