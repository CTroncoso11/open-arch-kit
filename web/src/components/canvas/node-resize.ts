import { isGraphKind } from 'oak-format/engine/model/graph.js';
import { groupOf, svgUnit } from './dom';
import { drawResizeGrips, isCanvasEditable, type GripKey } from './shape-dom';
import { turnedOf } from './turn';
import type { Selection } from '../../store/selected';

const NOTE_SUFFIX = '__note';

/** Resize grips of a single selected graph node (data-id) or mind map node (data-path); none for containers or read-only views. */
export function drawNodeResizeGrips(svg: SVGSVGElement, layer: Element, sel: Selection): void {
  if (sel.kind !== 'node' || sel.ids.length !== 1 || !isCanvasEditable()) return;
  const id = sel.ids[0];
  if (id === undefined || id === '' || id.endsWith(NOTE_SUFFIX)) return;
  const drawing = svg.getAttribute('data-oak') ?? undefined;
  let attr: GripKey['attr'];
  if (drawing === 'mindmap') attr = 'data-path';
  else if (isGraphKind(drawing)) attr = 'data-id';
  else return;
  const group = groupOf(svg, 'oak-node', id);
  if (!group || group.getAttribute(attr) !== id) return;
  for (const hdl of svg.querySelectorAll('.hdl')) if (hdl.getAttribute('data-id') === id) hdl.remove();
  drawResizeGrips(layer, { attr, value: id }, turnedOf(group), svgUnit(svg));
}
