import type { PartKind } from 'oak-format/engine/model/model.js';
import { chartGesture } from './chart';
import { gitgraphGesture } from './gitgraph';
import { ganttGesture } from './gantt';
import { mindmapGesture } from './mindmap';
import { sequenceGesture } from './sequence';
import type { PartGesture } from './types';
import { wireframeGesture } from './wireframe';

/** Canvas drags of part drawings; types without an entry only select on click. */
export const PART_GESTURES: Partial<Record<PartKind, PartGesture>> = {
  sequence: sequenceGesture,
  mindmap: mindmapGesture,
  gantt: ganttGesture,
  wireframe: wireframeGesture,
  chart: chartGesture,
  gitgraph: gitgraphGesture,
};
