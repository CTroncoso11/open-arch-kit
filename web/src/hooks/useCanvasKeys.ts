import { useEffect } from 'react';
import { deleteSelection, duplicateSelection, nudgeSelection, selectAllNodes } from '../components/canvas/actions';
import { partKey } from '../components/canvas/part-actions';
import { activeCanvas } from '../components/canvas/registry';
import { TURN_STEP, turnSelection } from '../components/canvas/rotate-handle';
import { groupSelection } from '../components/canvas/shape-actions';
import { toRealSize } from '../components/canvas/seen-zoom';
import { stackKey, stackSelection } from '../components/canvas/stack-actions';
import { isTyping } from '../components/canvas/focus';
import { openSelectedLabel } from '../components/canvas/label-edit';
import { distributeSelection } from '../components/canvas/node-actions';
import { useDoc } from '../store/doc';
import { useUi } from '../store/ui';
import { toolAllowed, useTools, type Tool } from '../store/tools';
import { useCanvas } from '../store/canvas';
import { useSelection } from '../store/selection';
import { closeNextMenu, openNextFromSelection } from '../components/canvas/next-menu';
import type { Side } from 'oak-format/engine/model/edit/placement.js';
import { inspectorTexts } from '../../../src/i18n/inspector.ts';
import type { Point } from 'oak-format/engine/model/model.js';

const GRID = 8;
const ZOOM_STEP = 1.25;
/** Alt+arrow on one selected node: "what comes next" on that side. */
const NEXT_SIDE: Readonly<Record<string, Side>> = { ArrowUp: 'top', ArrowRight: 'right', ArrowDown: 'bottom', ArrowLeft: 'left' };

/** Drawing tools: V select, R rectangle, O ellipse, D diamond, T text, A arrow, C comment. */
export const TOOL_KEYS: Readonly<Record<string, Tool>> = { v: 'select', r: 'rect', o: 'ellipse', d: 'diamond', t: 'text', a: 'arrow', c: 'comment' };

const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Tab / Enter create elements only while focus is on the canvas (or nowhere), never on a button or link. */
const onCanvas = (t: EventTarget | null): boolean => !(t instanceof Element) || t === document.body || t.tagName === 'IFRAME';

/** Fallback of F2 when the selection has no label to edit in place: the inspector's first text field. */
function focusInspector(): boolean {
  if (useSelection.getState().selection.kind === 'none') return false;
  const field = document.querySelector<HTMLElement>(`aside[aria-label="${inspectorTexts().shell.properties}"] :is(input[type="text"], textarea)`);
  field?.focus();
  return !!field;
}

function zoomKey(key: string): boolean {
  const canvas = useCanvas.getState();
  switch (key) {
    case 'f':
    case 'F':
    case '0':
      canvas.requestFit();
      return true;
    case '+':
    case '=':
      canvas.requestZoom(ZOOM_STEP);
      return true;
    case '-':
    case '_':
      canvas.requestZoom(1 / ZOOM_STEP);
      return true;
    case '1':
      toRealSize();
      return true;
    default:
      return false;
  }
}

/** Alt+Shift+H / Alt+Shift+V (by physical key, so layouts that remap Alt+Shift letters still work). */
function distributeKey(code: string): boolean {
  if (code === 'KeyH') return distributeSelection('h');
  if (code === 'KeyV') return distributeSelection('v');
  return false;
}

/** Returns true when the key was consumed. Ctrl+Z/Y/S belong to the shell and are left alone. */
export function handleCanvasKey(e: KeyboardEvent): boolean {
  if (isTyping(e.target)) return false;
  const canvas = activeCanvas();
  if (!canvas) return false;
  const editable = canvas.svg() !== undefined;
  const tools = useTools.getState();
  if (e.ctrlKey || e.metaKey) {
    const order = editable ? stackKey(e) : undefined;
    if (order && stackSelection(order)) return true;
    if (e.altKey || !editable) return false;
    const key = e.key.toLowerCase();
    if (key === 'f') {
      tools.setFindOpen(true);
      return true;
    }
    if (key === 'g') return groupSelection(e.shiftKey);
    if (key === 'd') return duplicateSelection();
    if (key === 'a') return selectAllNodes();
    return false;
  }
  if (e.altKey && !e.shiftKey && editable && NEXT_SIDE[e.key]) return openNextFromSelection(NEXT_SIDE[e.key]);
  if (e.altKey) return e.shiftKey && editable ? distributeKey(e.code) : false;
  if (e.key === 'Escape') {
    const { edgePreset, setEdgePreset } = useUi.getState();
    if (edgePreset !== undefined) {
      setEdgePreset(undefined);
      return true;
    }
    if (canvas.cancelGesture() || closeNextMenu()) return true;
    if (tools.tool !== 'select') {
      tools.setTool('select');
      return true;
    }
    const sel = useSelection.getState();
    if (sel.selection.kind === 'none') return false;
    sel.clear();
    return true;
  }
  if (zoomKey(e.key)) return true;
  if (!editable) return false;
  const tool = e.shiftKey ? undefined : TOOL_KEYS[e.key.toLowerCase()];
  if (tool && toolAllowed(tool, useDoc.getState().access)) {
    tools.setTool(tool);
    return true;
  }
  if (e.key.toLowerCase() === 'g') return turnSelection(e.shiftKey ? -TURN_STEP : TURN_STEP);
  if (e.key === 'Delete' || e.key === 'Backspace') return deleteSelection();
  if (e.key === 'F2') return openSelectedLabel() || focusInspector();
  if ((e.key === 'Tab' || e.key === 'Enter') && !e.shiftKey && onCanvas(e.target)) return partKey(e.key) || (e.key === 'Enter' && openSelectedLabel());
  const dir = ARROWS[e.key];
  if (!dir) return false;
  const step = e.shiftKey ? 1 : GRID;
  return nudgeSelection({ x: dir.x * step, y: dir.y * step });
}

export function useCanvasKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!e.defaultPrevented && handleCanvasKey(e)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
