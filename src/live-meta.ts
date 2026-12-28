import type { LookIssue } from 'oak-format/engine/read-diagram.js';
import { resolveChart, type Datasets } from 'oak-format/engine/render/chart-data.js';
import { heatMatrix } from 'oak-format/engine/render/chart-heatmap.js';
import { sankeyContent } from 'oak-format/engine/render/sankey.js';
import type { ArchZone, ChartSpec, DiagramSpec, MindNode, RenderedDiagram, SankeySpec, SeqStep, StateNode } from 'oak-format/engine/types.js';

/** What the panel shows about a preview: the size of a diagram, how it was drawn, and what the drawing left out of the file (`notices`). `marks`: a chart of points or of cells counts those. */
export type PreviewMeta = { kind: DiagramSpec['type']; nodes: number; edges: number; marks?: 'points' | 'cells'; width: number; height: number; warnings?: string[]; notices?: LookIssue[] };

function countZones(zones: ArchZone[]): number {
  return zones.reduce((n, z) => n + z.nodes.length + countZones(z.zones), 0);
}

function countMessages(steps: SeqStep[]): number {
  return steps.reduce((n, s) => n + ('from' in s ? 1 : 'block' in s ? countMessages(s.steps) + s.else.reduce((m, e) => m + countMessages(e.steps), 0) : 0), 0);
}

function countStates(states: StateNode[]): number {
  return states.reduce((n, s) => n + 1 + countStates(s.states), 0);
}

function countMind(node: MindNode): number {
  return 1 + node.children.reduce((n, c) => n + countMind(c), 0);
}

type Counts = Pick<PreviewMeta, 'nodes' | 'edges' | 'marks'>;

/** Of the chart that is drawn: what it reads from a table counts too. */
function chartCounts(written: ChartSpec & { datasets?: Datasets }): Counts {
  const { spec } = resolveChart(written, written.datasets);
  if (spec.kind === 'scatter') return { nodes: spec.points?.length ?? 0, edges: new Set((spec.points ?? []).map(({ group }) => group)).size, marks: 'points' };
  if (spec.kind !== 'heatmap') return { nodes: spec.categories.length, edges: spec.series.length };
  const { x, y } = heatMatrix(spec);
  return { nodes: x.length, edges: y.length, marks: 'cells' };
}

function sankeyCounts(spec: SankeySpec & { datasets?: Datasets }): Counts {
  const { nodes, links } = sankeyContent(spec, spec.datasets);
  return { nodes: new Set([...nodes.map(({ id }) => id), ...links.flatMap(({ from, to }) => [from, to])]).size, edges: links.length };
}

function counts(spec: DiagramSpec): Counts {
  switch (spec.type) {
    case 'flow':
      return { nodes: spec.nodes.length, edges: spec.edges.length };
    case 'architecture':
      return { nodes: spec.nodes.length + countZones(spec.zones), edges: spec.edges.length };
    case 'gantt': {
      const tasks = spec.sections.flatMap((s) => s.tasks);
      return { nodes: tasks.length, edges: tasks.reduce((n, t) => n + (t.after === undefined ? 0 : Array.isArray(t.after) ? t.after.length : 1), 0) };
    }
    case 'sequence':
      return { nodes: spec.participants.length, edges: countMessages(spec.steps) };
    case 'er':
      return { nodes: spec.entities.length, edges: spec.relations.length };
    case 'class':
      return { nodes: spec.classes.length, edges: spec.relations.length };
    case 'state':
      return { nodes: countStates(spec.states), edges: spec.transitions.length };
    case 'mindmap':
      return { nodes: countMind(spec.root), edges: countMind(spec.root) - 1 };
    case 'gitgraph':
      return { nodes: spec.actions.filter((a) => a.do === 'commit' || a.do === 'merge').length, edges: 0 };
    case 'chart':
      return chartCounts(spec);
    case 'wireframe':
      return { nodes: spec.screens.length, edges: 0 };
    case 'sankey':
      return sankeyCounts(spec);
    case 'topic':
      return { nodes: spec.events.length, edges: spec.groups.length };
  }
}

export function diagramMeta(spec: DiagramSpec, r: RenderedDiagram, notices: LookIssue[] = []): PreviewMeta {
  return {
    kind: spec.type,
    ...counts(spec),
    width: Math.round(r.width),
    height: Math.round(r.height),
    ...(r.warnings && r.warnings.length > 0 && { warnings: r.warnings }),
    ...(notices.length > 0 && { notices }),
  };
}
