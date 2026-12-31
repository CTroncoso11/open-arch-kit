import { create } from 'zustand';
import type { Point } from 'oak-format/engine/model/model.js';
import { pickedWith } from 'oak-format/engine/model/shapes.js';
import { currentDoc, useDoc } from '../../store/doc';
import { countOf, holds, NO_SELECTION, type Selection, selectionParts, toggled } from '../../store/selected';
import { holdSelection, useSelection } from '../../store/selection';
import { closestIn, idOf, toSvgPoint, type PointerAt } from './dom';
import { traitsOf } from './kinds';
import { placeOf } from './drawn-edges';
import { anchorUnder } from './shape-gestures';
import { CLS, SEL } from './svg-names';

/** A menu opened by a right click (or a long press) on the canvas, in stage pixels. */
export interface ContextMenu {
  left: number;
  top: number;
  /** Diagram point under the click: where «Comentar» pins the comment. */
  at: Point;
  /** Spec id of the element under the click, for the comment. */
  on: string | undefined;
  /** What was selected before with what is under the click added, or what is selected now without it, as it is when it is asked for. */
  other: { change: 'add' | 'drop'; selection: () => Selection } | undefined;
  serial: number;
}

interface ContextMenuState {
  menu: ContextMenu | undefined;
}

export const useContextMenu = create<ContextMenuState>()(() => ({ menu: undefined }));

let serial = 0;

export function closeContextMenu(): void {
  if (useContextMenu.getState().menu) useContextMenu.setState({ menu: undefined });
}

/** The piece under the pointer; a lane is none. */
function pieceUnder(target: EventTarget | null): Selection | undefined {
  const edge = closestIn(target, `${SEL.edge}, ${SEL.label}`);
  const index = placeOf(edge);
  if (index !== undefined) return { kind: 'edge', index };
  const box = closestIn(target, `${SEL.node}, ${SEL.shape}`);
  if (box) return { kind: box.classList.contains(CLS.shape) ? 'shape' : 'node', ids: [idOf(box)] };
  const zone = closestIn(target, SEL.zone);
  return zone ? { kind: 'zone', id: idOf(zone) } : undefined;
}

/** True when the pressed element is already part of the selection, so a right click keeps a multiple selection. */
export function inSelection(target: EventTarget | null): boolean {
  const piece = pieceUnder(target);
  return piece !== undefined && holds(useSelection.getState().selection, piece);
}

/** Without a keyboard there is no Shift: the menu adds what is under the click to `before`, or takes it out. */
function otherSelection(svg: SVGSVGElement, target: EventTarget | null, before: Selection): ContextMenu['other'] {
  const piece = pieceUnder(target);
  if (!piece || countOf(before) === 0 || before.kind === 'lane') return undefined;
  const doc = currentDoc();
  const parts = selectionParts(piece);
  const [shape] = parts.shapes;
  if (!traitsOf(svg).hasLines && parts.edges.length + selectionParts(before).edges.length > 0) return undefined;
  const selection = toggled(before, { ...parts, shapes: doc && shape !== undefined ? pickedWith(doc, shape, selectionParts(before).shapes) : parts.shapes });
  if (!holds(before, piece)) return { change: 'add', selection: holdSelection(selection) };
  return selection.kind === 'none' ? undefined : { change: 'drop', selection: holdSelection(selection) };
}

/** Opens the menu at a click inside the canvas iframe (its client pixels are stage pixels). `before`: what was selected until that click. */
export function openContextMenu(svg: SVGSVGElement, e: PointerAt, before: Selection = NO_SELECTION): void {
  const at = toSvgPoint(svg, e.clientX, e.clientY);
  if (!at) return;
  useContextMenu.setState({ menu: { left: e.clientX, top: e.clientY, at, on: anchorUnder(svg, e.target, at), other: otherSelection(svg, e.target, before), serial: ++serial } });
}

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file || s.page !== prev.page) closeContextMenu();
});
