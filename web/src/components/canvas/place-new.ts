import { docWithSet } from '../elements/element-actions';
import { freeSpot, nearSpot, sidesFor, unionBox, type Obstacles, type Size } from 'oak-format/engine/model/edit/placement.js';
import { TYPICAL_SIZE, itemSize } from '../../../../src/size/index.ts';
import { createsContainer } from 'oak-format/engine/model/catalog.js';
import type { Box, Container, PaletteItem, Point } from 'oak-format/engine/model/model.js';
import { containerOf } from 'oak-format/engine/model/ops.js';
import { useCanvas } from '../../store/canvas';
import { currentDefinitions, currentDoc } from '../../store/doc';
import { nodesOnly } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { seenNodeBoxes } from './boxes';
import { inBox, svgKind } from './dom';
import { isArrow, shapeGroups } from './shape-dom';
import { edgeSegments } from './edge-geometry';
import { seenBox } from './turn';

/** Containers (zones, composite states) and part items keep the plain drop-at-centre behaviour. */
export const placesFreely = (item: PaletteItem): boolean =>
  item.type !== 'part' && !createsContainer(item) && !(item.type === 'state' && item.shape === 'composite');

const median = (vals: number[]): number => [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)] ?? 0;

/** Size of the node this item creates here. */
export function newNodeSize(svg: SVGSVGElement, item: PaletteItem | undefined): Size {
  const doc = currentDoc();
  return (doc && item && itemSize(docWithSet(doc, item), item, currentDefinitions())) ?? TYPICAL_SIZE[svgKind(svg)];
}

/** Room to look for around a new node of this size: that of the typical node of the drawing, or its own when it is bigger. */
export function roomFor(size: Size): Size {
  const boxes = Object.values(useCanvas.getState().nodeBoxes);
  return { w: Math.max(size.w, median(boxes.map((b) => b.w))), h: Math.max(size.h, median(boxes.map((b) => b.h))) };
}

/** Nodes, connections and free shapes; a shape drawn around others only marks them, so there is room inside it. */
export function obstaclesOf(svg: SVGSVGElement): Obstacles {
  const nodes = Object.values(seenNodeBoxes(svg));
  const free = shapeGroups(svg).filter((g) => !isArrow(g)).map(seenBox);
  const all = [...nodes, ...free];
  const around = (b: Box): boolean => all.some((o) => o !== b && inBox({ x: o.x + o.w / 2, y: o.y + o.h / 2 }, b) && o.w * o.h < b.w * b.h);
  return { boxes: [...nodes, ...free.filter((b) => !around(b))], segments: edgeSegments(svg) };
}

/** Centre of a free room beside the selected nodes (reading direction first), or of the free room nearest to `centre`. */
export function newNodeSpot(svg: SVGSVGElement, centre: Point, item: PaletteItem): { centre: Point; container: Container | undefined } {
  const size = roomFor(newNodeSize(svg, item));
  const nodeBoxes = seenNodeBoxes(svg);
  const ids = nodesOnly(useSelection.getState().selection).filter((id) => nodeBoxes[id]);
  const anchor = unionBox(ids.flatMap((id) => nodeBoxes[id] ?? []));
  const doc = currentDoc();
  const obstacles = obstaclesOf(svg);
  const corner = anchor
    ? nearSpot(anchor, size, sidesFor(doc?.direction), obstacles)
    : freeSpot({ x: centre.x - size.w / 2, y: centre.y - size.h / 2, ...size }, obstacles);
  const [only] = ids;
  return { centre: { x: corner.x + size.w / 2, y: corner.y + size.h / 2 }, container: doc && ids.length === 1 && only !== undefined ? containerOf(doc, only) : undefined };
}
