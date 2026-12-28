import type { JsonObject } from 'oak-format/engine/model/model.js';
import { partsOf } from '../../spec/parts';
import type { PartDescriptor, PartEdit, PartKey } from '../../spec/parts/types';
import { runUi } from '../../commands/run';
import { currentDoc, useDoc } from '../../store/doc';
import type { Selection } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

/** In part drawings a node selection holds JSON paths. */
export const selectedPaths = (sel: Selection = useSelection.getState().selection): string[] => (sel.kind === 'node' ? sel.ids : []);

export function currentParts(): PartDescriptor | undefined {
  const doc = currentDoc();
  return doc && partsOf(doc);
}

/** Runs one undoable edit with the open document's descriptor and selects the paths it reports. */
export function editParts(fn: (doc: JsonObject, parts: PartDescriptor) => PartEdit | undefined): boolean {
  const out: { made?: PartEdit } = {};
  const changed = useDoc.getState().edit((doc) => {
    const parts = partsOf(doc);
    const made = parts && fn(doc, parts);
    out.made = made;
    return made && made.doc !== doc ? made.doc : undefined;
  });
  const paths = out.made?.paths ?? [];
  if (changed) useSelection.getState().select(paths.length > 0 ? { kind: 'node', ids: paths } : { kind: 'none' });
  return changed;
}

/** Adds a palette entry next to the selection; `place` may then move it (to where it was dropped). */
export function addPart(key: string, place?: (made: PartEdit) => PartEdit | undefined): void {
  const selected = selectedPaths().filter((p) => p !== '');
  if (!place) {
    runUi('part_add', { item: key, ...(selected.length > 0 ? { near: selected } : {}) });
    return;
  }
  const parts = currentParts();
  const entry = parts?.palette.find((p) => p.key === key);
  if (!parts || !entry) return;
  const added = editParts((doc, p) => {
    const made = p.add(doc, key, selected);
    return made && (place(made) ?? made);
  });
  if (!added) useUi.getState().notify(canvasTexts().parts.cannotAdd(entry.label));
}

export function deleteParts(): boolean {
  const paths = selectedPaths();
  if (paths.length === 0) return false;
  const { changed } = runUi('part_delete', { ids: paths });
  if (changed) useSelection.getState().clear();
  return true;
}

export function duplicateParts(): boolean {
  const paths = selectedPaths();
  if (paths.length === 0) return false;
  runUi('part_duplicate', { ids: paths });
  return true;
}

export function partKey(key: PartKey): boolean {
  const paths = selectedPaths();
  const parts = currentParts();
  if (paths.length === 0 || !parts?.key) return false;
  runUi('part_key', { ids: paths, key });
  return true;
}

/** Keeps only selected paths that still point at a selectable element. */
export function prunePaths(doc: JsonObject, parts: PartDescriptor): void {
  const { selection: sel, select, clear } = useSelection.getState();
  if (sel.kind !== 'node') {
    if (sel.kind !== 'none') clear();
    return;
  }
  const ids = sel.ids.filter((p) => p !== '' && parts.role(doc, p) !== undefined);
  if (ids.length === 0) clear();
  else if (ids.length !== sel.ids.length) select({ kind: 'node', ids });
}
