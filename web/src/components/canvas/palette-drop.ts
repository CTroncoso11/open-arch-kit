import { PALETTE_MIME, type Box, type Point } from 'oak-format/engine/model/model.js';
import { freeSize } from '../../../../src/model/edit/quick-add.ts';
import type { Size } from 'oak-format/engine/model/edit/placement.js';
import { itemSize } from '../../../../src/size/index.ts';
import { useCanvas } from '../../store/canvas';
import { currentDefinitions, currentDoc } from '../../store/doc';
import { docWithSet } from '../elements/element-actions';
import { addFreeEntry, addItemAt, freeShapeItem, parsePaletteItem } from './actions';
import { containerAt, groupClassFor, toSvgPoint } from './dom';
import { draggedItem, setDraggedItem } from './dragged-item';
import { clearLayer, drawDrop, drawGhost } from './overlay';

function draggedSize(): Size | undefined {
  const item = draggedItem();
  const now = currentDoc();
  const doc = now && docWithSet(now, item);
  const shared = currentDefinitions();
  return doc && item && (freeSize(doc, item, shared) ?? itemSize(doc, item, shared));
}

/** The box of what is dragged, centred on the point (addItem's convention); one that has no size yet, a zone, shows as a typical node. */
function ghostBox(p: Point): Box | undefined {
  const own = draggedSize();
  if (own) return { x: p.x - own.w / 2, y: p.y - own.h / 2, ...own };
  const boxes = Object.values(useCanvas.getState().nodeBoxes);
  const median = (vals: number[]): number | undefined => vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)];
  const w = median(boxes.map((b) => b.w));
  const h = median(boxes.map((b) => b.h));
  return w === undefined || h === undefined ? undefined : { x: p.x - w / 2, y: p.y - h / 2, w, h };
}

/** Draws where a palette item would land; false when the drag carries no palette item. */
export function paletteDragOver(svg: SVGSVGElement, e: DragEvent): boolean {
  if (!e.dataTransfer?.types.includes(PALETTE_MIME)) return false;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
  const p = toSvgPoint(svg, e.clientX, e.clientY);
  drawDrop(svg, p, groupClassFor(svg));
  drawGhost(svg, p && ghostBox(p));
  return true;
}

export function paletteDrop(svg: SVGSVGElement, e: DragEvent): void {
  const raw = e.dataTransfer?.getData(PALETTE_MIME);
  if (!raw) return;
  e.preventDefault();
  clearLayer(svg, 'drop');
  setDraggedItem(undefined);
  const item = parsePaletteItem(raw);
  const p = toSvgPoint(svg, e.clientX, e.clientY);
  if (!item || !p) return;
  const free = freeShapeItem(item);
  if (free !== undefined) addFreeEntry(free, p);
  else addItemAt(item, p, containerAt(svg, p, true));
}
