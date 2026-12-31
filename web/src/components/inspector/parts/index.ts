import type { PartDiagramType } from 'oak-format/engine/model/model.js';
import { chartViews } from './chart';
import { sankeyViews, topicViews } from './flows';
import { ganttViews } from './gantt';
import { gitgraphViews } from './gitgraph';
import { mindmapViews } from './mindmap';
import { sequenceViews } from './sequence';
import type { PartViews } from './types';
import { wireframeViews } from './wireframe';

export const PART_VIEWS: Record<PartDiagramType, PartViews> = {
  sequence: sequenceViews,
  mindmap: mindmapViews,
  gantt: ganttViews,
  gitgraph: gitgraphViews,
  chart: chartViews,
  wireframe: wireframeViews,
  sankey: sankeyViews,
  topic: topicViews,
};
