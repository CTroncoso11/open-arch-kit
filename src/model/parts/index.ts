import type { JsonObject, PartDiagramType } from 'oak-format/engine/model/model.js';
import { objectAt } from 'oak-format/engine/model/path.js';
import { chart } from 'oak-format/engine/model/parts/chart.js';
import { gantt } from './gantt.js';
import { gitgraph } from './gitgraph.js';
import { mindmap } from './mindmap.js';
import { sankey } from 'oak-format/engine/model/parts/sankey.js';
import { sequence } from './sequence.js';
import { topic } from './topic.js';
import type { PartDescriptor } from 'oak-format/engine/model/parts/types.js';
import { wireframe } from './wireframe.js';

export const PARTS: Record<PartDiagramType, PartDescriptor> = { sequence, mindmap, gantt, gitgraph, chart, wireframe, sankey, topic };

export const isPartKind = (kind: string | undefined): kind is PartDiagramType => kind !== undefined && Object.hasOwn(PARTS, kind);

export function partKind(doc: JsonObject): PartDiagramType | undefined {
  const t = doc.type;
  return typeof t === 'string' && isPartKind(t) ? t : undefined;
}

export const partsOf = (doc: JsonObject): PartDescriptor | undefined => {
  const kind = partKind(doc);
  return kind && PARTS[kind];
};

/** Reference of a selected part for outside tools: its spec `id` when it has one, else its JSON path. */
export function partRef(doc: JsonObject, path: string): string {
  const id = objectAt(doc, path)?.id;
  return typeof id === 'string' && id !== '' ? id : path;
}
