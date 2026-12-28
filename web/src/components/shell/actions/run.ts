import { useCanvas } from '../../../store/canvas';
import { startComment } from '../../../store/comments';
import { currentDoc } from '../../../store/doc';
import { type Selection, selectionParts } from '../../../store/selected';
import { useSelection } from '../../../store/selection';
import type { Point } from 'oak-format/engine/model/model.js';
import { elementBox } from '../../canvas/boxes';
import { lineMiddle } from '../../canvas/order-bar';
import { activeCanvas } from '../../canvas/registry';
import { anchorUnder } from '../../canvas/shape-gestures';

/** Where a comment on the selection is pinned: the corner of its last piece, or the middle of its last connection when it has nothing else. */
function pinOf(svg: SVGSVGElement, sel: Selection): { at: Point; el: Element | null } | undefined {
  const { nodes, shapes, zones, edges } = selectionParts(sel);
  const id = [...nodes, ...shapes, ...zones].at(-1) ?? (sel.kind === 'lane' ? sel.id : undefined);
  if (id === undefined) {
    const middle = edges.length > 0 ? lineMiddle(svg, edges.at(-1) ?? 0) : undefined;
    return middle && { at: middle.at, el: middle.path };
  }
  const box = elementBox(id) ?? useCanvas.getState().groupBoxes[id];
  return box && { at: { x: box.x + box.w, y: box.y }, el: svg.querySelector(`[data-id="${CSS.escape(id)}"]`) };
}

export function commentOnSelection(): void {
  const svg = activeCanvas()?.svg();
  const pin = svg && pinOf(svg, useSelection.getState().selection);
  if (!svg || !pin) return;
  const on = anchorUnder(svg, pin.el, pin.at);
  startComment({ at: { x: pin.at.x, y: pin.at.y }, ...(on ? { on } : {}) });
}

/** The step editor loads when it is asked for. */
export async function addSelectionAsStep(): Promise<void> {
  const [{ elementsOf }, { editAnimation }, { useAnimationPanel }] = await Promise.all([import('../../canvas/player/step-elements'), import('../../canvas/player/edit-action'), import('../../canvas/player/store')]);
  const doc = currentDoc();
  const elements = doc && elementsOf(doc, useSelection.getState().selection);
  if (elements && editAnimation({ action: 'add_step', ...elements })) useAnimationPanel.getState().show('steps');
}
