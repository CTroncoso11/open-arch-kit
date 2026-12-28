import { liveTexts, modelTexts } from 'oak-format/engine/i18n/model.js';
import { hasManualPath as hasManualPathOf, type Side } from 'oak-format/engine/render/route.js';
import type { Json, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { edgeAt, patchEdge } from 'oak-format/engine/model/ops.js';
import type { EdgeEnd } from './edges.js';

export type { Side };

export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
export const SIDE_LABEL: Record<Side, string> = liveTexts(() => modelTexts().route.sides);
export const END_LABEL: Record<EdgeEnd, string> = liveTexts(() => modelTexts().route.ends);

export const sideOf = (v: Json | undefined): Side | undefined => SIDES.find((s) => s === v);

/** Side set for one end of edge `index`; none means the router picks it. */
export function endSide(doc: JsonObject, index: number, end: EdgeEnd): Side | undefined {
  return sideOf(edgeAt(doc, index)?.[end === 'from' ? 'exit' : 'enter']);
}

const isPoint = (v: Json | undefined): v is { x: number; y: number } =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && typeof v.x === 'number' && typeof v.y === 'number';

export function edgeVia(doc: JsonObject, index: number): Point[] {
  const via = edgeAt(doc, index)?.via;
  if (!Array.isArray(via)) return [];
  return via.filter(isPoint).map((p) => ({ x: p.x, y: p.y }));
}

export function setVia(doc: JsonObject, index: number, via: readonly Point[]): JsonObject {
  return patchEdge(doc, index, { via: via.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })) });
}

export function setEndSide(doc: JsonObject, index: number, end: EdgeEnd, side: Side | undefined): JsonObject {
  return patchEdge(doc, index, { [end === 'from' ? 'exit' : 'enter']: side });
}

export function setLabelAt(doc: JsonObject, index: number, share: number): JsonObject {
  const clamped = Math.min(1, Math.max(0, share));
  return patchEdge(doc, index, { labelAt: Math.round(clamped * 100) / 100 });
}

export function resetPath(doc: JsonObject, index: number): JsonObject {
  return patchEdge(doc, index, { via: undefined, exit: undefined, enter: undefined, labelAt: undefined });
}

export function hasManualPath(doc: JsonObject, index: number): boolean {
  const e = edgeAt(doc, index);
  return e !== undefined && hasManualPathOf(e);
}
