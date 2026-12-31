import { attachedOwner } from 'oak-format/engine/model/ops.js';
import { isPiece } from '../../../../src/model/pieces.ts';
import { currentDoc } from '../../store/doc';
import { groupOf, isInOnePlace, svgUnit } from './dom';
import { traitsOf } from './kinds';
import { portsOn } from './ports';
import { drawResizeGrips, isCanvasEditable } from './shape-dom';
import { turnedOf } from './turn';
import type { Selection } from '../../store/selected';
import { CLS } from './svg-names';

/** Resize grips of a single selected piece; none for containers, for what has a size that says something or read-only views. */
export function drawNodeResizeGrips(svg: SVGSVGElement, layer: Element, sel: Selection): void {
  if (sel.kind !== 'node' || sel.ids.length !== 1 || !isCanvasEditable()) return;
  const id = sel.ids[0];
  if (id === undefined || id === '') return;
  const { key: attr, sizing } = traitsOf(svg);
  const doc = currentDoc();
  if (!sizing || !doc || attachedOwner(doc, id) !== undefined || (sizing === 'scale' && !(isPiece(doc, id) && isInOnePlace(svg, id)))) return;
  const group = groupOf(svg, CLS.node, id);
  if (!group || group.getAttribute(attr) !== id) return;
  for (const hdl of svg.querySelectorAll('.hdl')) if (hdl.getAttribute('data-id') === id) hdl.remove();
  drawResizeGrips(layer, { attr, value: id }, turnedOf(group), svgUnit(svg), portsOn(group));
}
