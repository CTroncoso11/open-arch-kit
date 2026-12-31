import { isPiece } from '../../../../src/model/pieces.ts';
import { currentDoc } from '../../store/doc';
import { groupOf, isInOnePlace, svgUnit } from './dom';
import { traitsOf } from './kinds';
import { portsOn } from './ports';
import { drawResizeGrips, isCanvasEditable } from './shape-dom';
import { turnedOf } from './turn';
import type { Selection } from '../../store/selected';

const NOTE_SUFFIX = '__note';

/** Resize grips of a single selected piece; none for containers, for what has a size that says something or read-only views. */
export function drawNodeResizeGrips(svg: SVGSVGElement, layer: Element, sel: Selection): void {
  if (sel.kind !== 'node' || sel.ids.length !== 1 || !isCanvasEditable()) return;
  const id = sel.ids[0];
  if (id === undefined || id === '' || id.endsWith(NOTE_SUFFIX)) return;
  const { key: attr, sizing } = traitsOf(svg);
  const doc = currentDoc();
  if (!sizing || !doc || (sizing === 'scale' && !(isPiece(doc, id) && isInOnePlace(svg, id)))) return;
  const group = groupOf(svg, 'oak-node', id);
  if (!group || group.getAttribute(attr) !== id) return;
  for (const hdl of svg.querySelectorAll('.hdl')) if (hdl.getAttribute('data-id') === id) hdl.remove();
  drawResizeGrips(layer, { attr, value: id }, turnedOf(group), svgUnit(svg), portsOn(group));
}
