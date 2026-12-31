import { unionBox } from 'oak-format/engine/model/edit/placement.js';
import type { Box, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { isPiece } from '../../../../src/model/pieces.ts';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { runUi, textAfter } from '../../commands/run';
import { currentDoc } from '../../store/doc';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { boxOf, closestIn, groupOf, groups, idOf, isInOnePlace, outline, svgUnit } from './dom';
import { traitsOf } from './kinds';
import { LiveDrawing } from './live-drawing';
import { clearLayer, layer } from './overlay';
import type { PartDrag } from './parts/types';
import { ALONE_PX, GROUP_PX, drawKnob } from './rotate-handle';
import { isCanvasEditable } from './shape-dom';
import { snapMove } from './snap';
import { seen, seenBox, toPage, turnedOf } from './turn';
import { CLS } from './svg-names';

/*
 * The pieces of the drawings that are laid out from their content go anywhere by their look (`shiftX`, `shiftY`), and their lines
 * follow them. The usual drag still changes what they say: their order, their dates or their parent.
 */

const MOVE = '.mvh';
/** Beside the handle that turns. */
const ASIDE_PX = 26;
/** A cross of four arrows. */
const ICON = 'M0 -5V5M-5 0H5M-1.6 -3.6L0 -5.2L1.6 -3.6M-1.6 3.6L0 5.2L1.6 3.6M-3.6 -1.6L-5.2 0L-3.6 1.6M3.6 -1.6L5.2 0L3.6 1.6';

const canShift = (svg: SVGSVGElement, doc: JsonObject, id: string): boolean => isPiece(doc, id) && isInOnePlace(svg, id);

/** The selected pieces that go anywhere by their look. */
export function shiftable(svg: SVGSVGElement, sel: Selection): string[] {
  const doc = currentDoc();
  return !doc || sel.kind !== 'node' || traitsOf(svg).isPlaced || !isCanvasEditable() ? [] : sel.ids.filter((id) => canShift(svg, doc, id));
}

const elementsOf = (svg: SVGSVGElement, ids: readonly string[]): SVGGElement[] => ids.flatMap((id) => groupOf(svg, CLS.node, id) ?? []);

/** The round handle that takes the selected pieces anywhere. */
export function drawMoveHandle(svg: SVGSVGElement, l: SVGGElement, sel: Selection): void {
  const els = elementsOf(svg, shiftable(svg, sel));
  const [only] = els;
  if (!only) return;
  const box = els.length === 1 ? turnedOf(only) : unionBox(els.map(seenBox));
  if (!box) return;
  const u = svgUnit(svg);
  const over = els.length === 1 ? ALONE_PX : GROUP_PX;
  drawKnob(l, toPage({ x: box.x + box.w / 2 + ASIDE_PX * u, y: box.y - over * u }, box), { name: 'trn mvh', icon: ICON, texts: canvasTexts().shift });
}

/** Double click on the handle: the selected pieces go back to where their content puts them. */
export function moveDoubleClick(svg: SVGSVGElement, target: EventTarget | null): boolean {
  if (!closestIn(target, MOVE)) return false;
  runUi('style', { ids: shiftable(svg, useSelection.getState().selection), shiftX: null, shiftY: null }, { keepSelection: true });
  return true;
}

function shiftDrag(svg: SVGSVGElement, p0: Point, repaint: (svg: SVGSVGElement, sel: Selection) => void): PartDrag | undefined {
  const ids = shiftable(svg, useSelection.getState().selection);
  const els = elementsOf(svg, ids);
  const start = els.map((el) => seen(turnedOf(el)));
  const box = unionBox(start);
  if (!box) return undefined;
  const moved = new Set(ids);
  // Its own place is one more thing to align with, so it goes back easily.
  const others: Box[] = [...groups(svg, CLS.node).filter((el) => !moved.has(idOf(el))).map(seenBox), ...els.map(boxOf)];
  const sel = layer(svg, 'sel');
  let d: Point = { x: 0, y: 0 };
  const args = () => ({ ids, dx: d.x, dy: d.y });
  const showDrawn = (): void => {
    sel.style.visibility = '';
    clearLayer(svg, 'drop');
    repaint(svg, useSelection.getState().selection);
  };
  /** Only when the drawing cannot follow the hand: the outline of where they will stay. */
  const showGhost = (): void => {
    sel.style.visibility = 'hidden';
    const drop = clearLayer(svg, 'drop');
    for (const b of start) outline(drop, { ...b, x: b.x + d.x, y: b.y + d.y }, 0, 'ghost');
  };
  const live = new LiveDrawing(svg, showDrawn, showGhost);
  return {
    move(p, free) {
      // The grid counts from where they are now.
      d = snapMove(svg, box, others, p.x - p0.x, p.y - p0.y, free, { ...box, x: 0, y: 0 });
      const now = args();
      live.show(() => textAfter('nudge', now));
    },
    finish() {
      live.stop();
      sel.style.visibility = '';
      const changed = (d.x !== 0 || d.y !== 0) && runUi('nudge', args(), { keepSelection: true }).changed;
      clearLayer(svg, 'drop');
      if (!changed) {
        live.restore();
        showDrawn();
      }
      return changed;
    },
    restore() {
      live.restore();
      showDrawn();
    },
  };
}

/** What a press on the handle starts. `repaint` draws the selection again around the moved pieces. */
export function movePlan(target: EventTarget | null, p0: Point, repaint: (svg: SVGSVGElement, sel: Selection) => void): ((svg: SVGSVGElement) => PartDrag | undefined) | undefined {
  return closestIn(target, MOVE) ? (svg) => shiftDrag(svg, p0, repaint) : undefined;
}
