import type { PartDiagramType } from 'oak-format/engine/model/model.js';
import { partSvgKind } from '../dom';
import { chartGesture } from './chart';
import { gitgraphGesture } from './gitgraph';
import { ganttGesture } from './gantt';
import { mindmapGesture } from './mindmap';
import { sequenceGesture } from './sequence';
import type { PartGesture } from './types';
import { wireframeGesture } from './wireframe';

/** What is special to the canvas of each part drawing; a type with nothing here only has what `KINDS` says. */
const GESTURES: Readonly<Record<PartDiagramType, PartGesture | undefined>> = {
  sequence: sequenceGesture,
  mindmap: mindmapGesture,
  gantt: ganttGesture,
  wireframe: wireframeGesture,
  chart: chartGesture,
  gitgraph: gitgraphGesture,
  // The place and the size of what they show come from their data.
  sankey: undefined,
  topic: undefined,
};

export const gestureOf = (svg: SVGSVGElement): PartGesture | undefined => {
  const kind = partSvgKind(svg);
  return kind && GESTURES[kind];
};
