import { liveTexts, modelTexts } from 'oak-format/engine/i18n/model.js';
import { keyRelationOf } from 'oak-format/engine/model/er/keys.js';
import type { JsonObject, VisualKind } from 'oak-format/engine/model/model.js';
import { edgeAt, edgeEnds, findEdge, graphKind, patchEdge } from 'oak-format/engine/model/ops.js';

const SELF_LOOPS: Record<VisualKind, boolean> = { architecture: false, flow: false, er: true, class: true, state: true };

/** State transitions, ER and class relations may point back at their own node; flow and architecture may not. */
export function allowsSelfLoop(doc: JsonObject): boolean {
  const kind = graphKind(doc);
  return kind !== undefined && SELF_LOOPS[kind];
}

export type EdgeEnd = 'from' | 'to';
export type EdgeRefusal = 'self' | 'duplicate' | 'missing';

export const REFUSAL_TEXT: Record<EdgeRefusal, string> = liveTexts(() => modelTexts().edges);

const kindOf = (e: JsonObject): string | undefined => (typeof e.kind === 'string' ? e.kind : undefined);

/**
 * Moves one end of edge `index` onto `node`; refuses self-loops where the type forbids them and duplicate edges. The bends
 * and the label spot were laid for the old end, so they go; the sides chosen for the ends stay.
 */
export function reconnectEdge(doc: JsonObject, index: number, end: EdgeEnd, node: string): { doc: JsonObject } | { refused: EdgeRefusal } {
  const e = edgeAt(doc, index);
  if (!e || !edgeEnds(doc).includes(node)) return { refused: 'missing' };
  if (e[end] === node) return { doc };
  const from = end === 'from' ? node : e.from;
  const to = end === 'to' ? node : e.to;
  if (typeof from !== 'string' || typeof to !== 'string') return { refused: 'missing' };
  if (from === to && !allowsSelfLoop(doc)) return { refused: 'self' };
  if (findEdge(doc, from, to, kindOf(e), keyRelationOf(e)) >= 0) return { refused: 'duplicate' };
  return { doc: patchEdge(doc, index, { [end]: node, via: undefined, labelAt: undefined }) };
}
