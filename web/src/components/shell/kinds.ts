import type { DiagramType, FileKind, PreviewMeta, SourceFormat } from '../../api/schemas';
import { isGraphKind } from 'oak-format/engine/model/graph.js';
import type { VisualKind } from 'oak-format/engine/model/model.js';
import { shellTexts } from '../../../../src/i18n/shell.ts';

export const KIND_LABEL: Record<FileKind, string> = shellTexts().kinds;

type Counted = (n: number) => string;

const COUNTED = shellTexts().counts;

/** What the preview counts as "nodes" and "edges" for each type; types without edges only show the first count. */
const COUNTS: Record<DiagramType, { nodes: Counted; edges?: Counted }> = {
  flow: { nodes: COUNTED.nodes, edges: COUNTED.links },
  architecture: { nodes: COUNTED.nodes, edges: COUNTED.links },
  gantt: { nodes: COUNTED.tasks, edges: COUNTED.dependencies },
  sequence: { nodes: COUNTED.participants, edges: COUNTED.messages },
  er: { nodes: COUNTED.entities, edges: COUNTED.relations },
  class: { nodes: COUNTED.classes, edges: COUNTED.relations },
  state: { nodes: COUNTED.states, edges: COUNTED.transitions },
  mindmap: { nodes: COUNTED.ideas },
  gitgraph: { nodes: COUNTED.commits },
  chart: { nodes: COUNTED.categories, edges: COUNTED.series },
  wireframe: { nodes: COUNTED.screens },
  sankey: { nodes: COUNTED.nodes, edges: COUNTED.flows },
  topic: { nodes: COUNTED.events, edges: COUNTED.groups },
};

const MARKS: Record<NonNullable<PreviewMeta['marks']>, { nodes: Counted; edges?: Counted }> = {
  points: { nodes: COUNTED.points, edges: COUNTED.groups },
  cells: { nodes: COUNTED.columns, edges: COUNTED.rows },
};

export function describeMeta(meta: PreviewMeta): string {
  const { nodes, edges } = meta.marks ? MARKS[meta.marks] : COUNTS[meta.kind];
  return [nodes(meta.nodes), edges ? edges(meta.edges) : '', `${meta.width}×${meta.height} px`].filter(Boolean).join(' · ');
}

const TAG = shellTexts().elementTags;

/** Inspector tags for a node and an edge of each visually editable type. */
export const ELEMENT_TAG: Record<VisualKind, { node: string; zone: string; edge: string }> = {
  flow: { node: TAG.node, zone: TAG.zone, edge: TAG.link },
  architecture: { node: TAG.node, zone: TAG.zone, edge: TAG.link },
  er: { node: TAG.entity, zone: TAG.zone, edge: TAG.relation },
  class: { node: TAG.class, zone: TAG.namespace, edge: TAG.relation },
  state: { node: TAG.state, zone: TAG.composite, edge: TAG.transition },
};

export const isVisualKind = (kind: FileKind | undefined): kind is VisualKind => isGraphKind(kind);

export const FORMAT_BADGE: Record<SourceFormat, string> = { json: 'JSON', oak: 'OAK', mermaid: 'MMD', d2: 'D2', structurizr: 'DSL', excalidraw: 'EXC' };

export const FORMAT_NAME: Record<SourceFormat, string> = { json: 'JSON', oak: '.oak', mermaid: 'Mermaid', d2: 'D2', structurizr: 'Structurizr', excalidraw: 'Excalidraw' };

export const ACCEPTED_EXTENSIONS = '.json,.oak,.mmd,.mermaid,.d2,.dsl,.excalidraw';
