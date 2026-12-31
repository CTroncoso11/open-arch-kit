import { useDoc, diagramLocked } from '../../store/doc';
import { type Selection, selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { zOf, type StackCommand, type StackEntry } from 'oak-format/engine/stacking.js';
import { runUi } from '../../commands/run';
import { activeCanvas } from './registry';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { CLS, SEL } from './svg-names';

interface StackAction {
  command: StackCommand;
  label: string;
  keys: string;
}

/** The four order commands: the one module keys, menu, inspector and floating bar share. */
export const STACK_ACTIONS: readonly StackAction[] = [
  { command: 'front', label: canvasTexts().order.front, keys: 'Ctrl Shift F' },
  { command: 'forward', label: canvasTexts().order.forward, keys: 'Ctrl Alt Shift F' },
  { command: 'backward', label: canvasTexts().order.backward, keys: 'Ctrl Alt Shift B' },
  { command: 'back', label: canvasTexts().order.back, keys: 'Ctrl Shift B' },
];

export const stackTitle = (a: StackAction): string => `${a.label} (${a.keys})`;

/** Ctrl or Cmd with Shift on F or B, plus Alt for one step; read from the physical key so Alt layouts do not matter. */
export function stackKey(e: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'code'>): StackCommand | undefined {
  if (!(e.ctrlKey || e.metaKey) || !e.shiftKey) return undefined;
  if (e.code === 'KeyF') return e.altKey ? 'forward' : 'front';
  if (e.code === 'KeyB') return e.altKey ? 'backward' : 'back';
  return undefined;
}

/** Nodes and shapes of the drawing from the back to the front, as painted. */
export function stackEntries(svg: SVGSVGElement, doc: JsonObject): StackEntry[] {
  const out: StackEntry[] = [];
  for (const el of svg.querySelectorAll(`${SEL.node}, ${SEL.shape}`)) {
    const id = el.getAttribute('data-id');
    if (id === null) continue;
    const obj = el.classList.contains(CLS.shape) ? findShape(doc, id) : findNode(doc, id);
    if (obj) out.push({ id, z: zOf(obj) });
  }
  return out;
}

/** The selected elements that are stacked: nodes and free shapes, not the zones under them. */
export function stackIds(sel: Selection): string[] {
  const { nodes, shapes } = selectionParts(sel);
  return [...nodes, ...shapes];
}

/** Whether the command applies to a selection: any node or shape, and for one step only a single one. */
export function stackEnabled(command: StackCommand, sel: Selection, editable: boolean): boolean {
  const count = stackIds(sel).length;
  if (!editable || count === 0) return false;
  return count === 1 || (command !== 'forward' && command !== 'backward');
}

/** Runs the command on the selection as one undo step (no step when nothing moves); false when it does not apply. */
export function stackSelection(command: StackCommand): boolean {
  const sel = useSelection.getState().selection;
  if (!activeCanvas()?.svg() || !stackEnabled(command, sel, !diagramLocked(useDoc.getState()))) return false;
  runUi('order', { ids: stackIds(sel), to: command }, { keepSelection: true });
  return true;
}
