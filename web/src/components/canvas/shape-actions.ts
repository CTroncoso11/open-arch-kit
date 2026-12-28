import type { JsonObject, Point, ShapeKind } from 'oak-format/engine/model/model.js';
import { addShape, duplicateShapes, moveShapes, patchShape, removeShapes, reshape, withGroups } from 'oak-format/engine/model/shapes.js';
import { runUi } from '../../commands/run';
import { currentDoc, useDoc } from '../../store/doc';
import { selectionParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { echoElement } from './echo';

export const selectedShapes = (): string[] => selectionParts(useSelection.getState().selection).shapes;

/** One undoable edit that may also report a value (new ids); undefined when the document did not change. */
function editShapes<T>(fn: (doc: JsonObject) => { doc: JsonObject; result: T }): T | undefined {
  const out: { value?: T } = {};
  const changed = useDoc.getState().edit((doc) => {
    const r = fn(doc);
    out.value = r.result;
    return r.doc === doc ? undefined : r.doc;
  });
  return changed ? out.value : undefined;
}

export function createShape(kind: ShapeKind, from: Point, to?: Point, fields?: JsonObject): string | undefined {
  const id = editShapes((doc) => {
    const r = addShape(doc, { kind, from, ...(to ? { to } : {}), ...(fields ? { fields } : {}) });
    return { doc: r.doc, result: r.id };
  });
  useTools.getState().setTool('select');
  if (id !== undefined) echoElement(id);
  if (id !== undefined) useSelection.getState().select({ kind: 'shape', ids: [id] });
  return id;
}

/** A click on a shape selects its whole group; Shift adds or removes it. */
export function pickShape(id: string, add: boolean): void {
  const doc = currentDoc();
  const ids = doc ? withGroups(doc, [id]) : [id];
  if (add) useSelection.getState().toggleShapes(ids);
  else useSelection.getState().select({ kind: 'shape', ids });
}

export const moveShapesBy = (ids: readonly string[], delta: Point, mode: 'push' | 'coalesce' = 'push'): boolean =>
  useDoc.getState().edit((doc) => {
    const next = moveShapes(doc, ids, delta);
    return next === doc ? undefined : next;
  }, mode);

/** New ends of an arrow: each one tied to the element under it, or loose at its point. */
export const reachArrow = (id: string, a: Point, b: Point, ends: { from: string | undefined; to: string | undefined }): boolean =>
  useDoc.getState().edit((doc) => {
    const next = patchShape(reshape(doc, id, { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }), id, ends);
    return next === doc ? undefined : next;
  });

export const setShapeText = (id: string, text: string): boolean => useDoc.getState().edit((doc) => patchShape(doc, id, { text: text === '' ? undefined : text }));

export function deleteShapes(): boolean {
  const ids = selectedShapes();
  if (ids.length === 0) return false;
  if (useDoc.getState().edit((doc) => removeShapes(doc, ids))) useSelection.getState().clear();
  return true;
}

export function duplicateSelectedShapes(): boolean {
  const ids = selectedShapes();
  if (ids.length === 0) return false;
  const copies = editShapes((doc) => {
    const r = duplicateShapes(doc, ids);
    return { doc: r.doc, result: r.ids };
  });
  if (copies && copies.length > 0) useSelection.getState().select({ kind: 'shape', ids: copies });
  return true;
}

export function nudgeShapes(delta: Point): boolean {
  const ids = selectedShapes();
  if (ids.length === 0) return false;
  moveShapesBy(ids, delta, 'coalesce');
  return true;
}

/** Ctrl+G groups the selected shapes, Ctrl+Shift+G ungroups them; true when a shape selection took the key. */
export function groupSelection(ungroup: boolean): boolean {
  const ids = selectedShapes();
  if (ids.length === 0) return false;
  runUi('group', { ids, mode: ungroup ? 'ungroup' : 'group' });
  return true;
}
