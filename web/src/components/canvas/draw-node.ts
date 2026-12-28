import { catalogEntry } from 'oak-format/engine/model/catalog.js';
import { TYPICAL_SIZE } from '../../../../src/size/index.ts';
import type { FreeShapeKind } from 'oak-format/engine/model/kinds.js';
import type { Box, PaletteItem, Point, VisualKind } from 'oak-format/engine/model/model.js';
import { addItem, graphKind, pinAll } from 'oak-format/engine/model/ops.js';
import { resizeNode } from '../../../../src/model/edit/resize.ts';
import { useCanvas } from '../../store/canvas';
import { currentDefinitions, currentDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { addItemAt, editWith } from './actions';
import { allBoxes } from './boxes';
import { containerAt, inBox } from './dom';
import { echoElement } from './echo';
import { markFresh } from './label-edit';

/** The element of each diagram that looks like what a drawing tool draws. */
const TWIN: Record<VisualKind, Partial<Record<FreeShapeKind, string>>> = {
  flow: { rect: 'flow-process', diamond: 'flow-decision' },
  architecture: { rect: 'arch-box' },
  er: { rect: 'er-entity', ellipse: 'er-attribute', diamond: 'er-relationship' },
  class: { rect: 'uml-class', ellipse: 'uml-use-case' },
  state: { rect: 'state-state', diamond: 'state-choice' },
};

/** What a drawing tool makes in this diagram, when it has an element with that look. */
export function twinItem(kind: VisualKind | undefined, tool: FreeShapeKind): PaletteItem | undefined {
  const id = kind && TWIN[kind][tool];
  return id === undefined ? undefined : catalogEntry(id)?.item;
}

/** A drag shorter than this was a click. */
const MIN_DRAG = 16;

/**
 * Draws a real element of the diagram, at the size of the drag (a click: its usual size), so it has its fields, joins
 * the automatic layout and travels in every export. False when the diagram has none with that look, or when the box is
 * drawn around other elements to mark them: that stays a free shape.
 */
export function drawnNode(svg: SVGSVGElement, tool: FreeShapeKind, from: Point, to?: Point): boolean {
  const doc = currentDoc();
  const kind = doc && graphKind(doc);
  const item = twinItem(kind, tool);
  if (!kind || !item) return false;
  const box: Box | undefined = to && { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(to.x - from.x), h: Math.abs(to.y - from.y) };
  if (!box || (box.w < MIN_DRAG && box.h < MIN_DRAG)) {
    useTools.getState().setTool('select');
    addItemAt(item, from, containerAt(svg, from, true));
    return true;
  }
  const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  const marks = Object.values(useCanvas.getState().nodeBoxes).some((b) => inBox({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, box));
  if (marks) return false;
  const least = TYPICAL_SIZE[kind].h / 2;
  const size = { ...box, w: Math.max(box.w, least), h: Math.max(box.h, least) };
  const r = editWith((d) => {
    const boxes = allBoxes();
    const made = addItem(pinAll(d, boxes), item, centre, containerAt(svg, centre, true), currentDefinitions());
    const id = made.selection.kind === 'node' ? made.selection.ids[0] : undefined;
    return { doc: id === undefined ? undefined : resizeNode(made.doc, id, size, boxes), result: id };
  });
  if (!r?.changed || r.result === undefined) return false;
  useTools.getState().setTool('select');
  markFresh([r.result]);
  echoElement(r.result);
  useSelection.getState().select({ kind: 'node', ids: [r.result] });
  return true;
}
