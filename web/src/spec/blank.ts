import type { Json, JsonObject } from 'oak-format/engine/model/model.js';

const isEmptyList = (v: Json | undefined): boolean => v === undefined || (Array.isArray(v) && v.length === 0);

const CONTENT_KEYS: Readonly<Record<string, readonly string[]>> = {
  flow: ['nodes'],
  architecture: ['nodes', 'zones'],
  gantt: ['sections'],
  sequence: ['participants'],
  er: ['entities'],
  class: ['classes'],
  state: ['states'],
  gitgraph: ['actions'],
  wireframe: ['screens'],
  sankey: ['nodes', 'links'],
};

/** True when the diagram has nothing to draw yet (no elements, no data and no free shapes): the canvas shows a hint instead. */
export function isBlankDiagram(doc: JsonObject): boolean {
  if (!isEmptyList(doc.shapes) || doc.data !== undefined) return false;
  if (doc.type === 'chart') return isEmptyList(doc.points) && doc.matrix === undefined && (isEmptyList(doc.categories) || isEmptyList(doc.series));
  const keys = typeof doc.type === 'string' ? CONTENT_KEYS[doc.type] : undefined;
  return keys !== undefined && keys.every((k) => isEmptyList(doc[k]));
}
