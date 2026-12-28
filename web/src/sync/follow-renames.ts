import type { LabelTarget } from '../../../src/model/edit/labels.ts';
import { namedAlign } from '../components/canvas/align-next';
import { useLabelEdit } from '../components/canvas/label-edit';
import type { Selection } from '../store/selected';
import { followRenamedEdges, useSelection } from '../store/selection';
import { useTools } from '../store/tools';

/** Old id → new id of the items of this tab a merge renamed. */
export type Renames = ReadonlyMap<string, string>;

const renamedIds = (ids: readonly string[], renames: Renames): string[] | undefined =>
  ids.some((id) => renames.has(id)) ? ids.map((id) => renames.get(id) ?? id) : undefined;

/** The selection with the renamed ids; undefined when it names none of them. */
function selectionAfter(sel: Selection, renames: Renames): Selection | undefined {
  switch (sel.kind) {
    case 'node':
    case 'shape': {
      const ids = renamedIds(sel.ids, renames);
      return ids && { kind: sel.kind, ids };
    }
    case 'mixed':
    case 'several': {
      if (!renamedIds([...sel.nodes, ...sel.shapes, ...sel.zones], renames)) return undefined;
      const after = (ids: string[]): string[] => renamedIds(ids, renames) ?? ids;
      return { ...sel, nodes: after(sel.nodes), shapes: after(sel.shapes), zones: after(sel.zones) };
    }
    case 'zone':
    case 'lane': {
      const id = renames.get(sel.id);
      return id === undefined ? undefined : { kind: sel.kind, id };
    }
    default:
      return undefined;
  }
}

/** The label editor's target with its renamed id; undefined when it was not renamed. */
function targetAfter(target: LabelTarget, renames: Renames): LabelTarget | undefined {
  if (target.kind !== 'node' && target.kind !== 'zone' && target.kind !== 'lane') return undefined;
  const id = renames.get(target.id);
  return id === undefined ? undefined : { kind: target.kind, id };
}

/**
 * A merge gave this tab's new items other ids (someone else picked the same ones): the selection, the open text
 * editors and the lining up of a node made by a "+" keep pointing at them, not at the other person's items that kept
 * the ids. Call it once the store shows the renamed ids, or the selection of an id it lacks is dropped.
 */
export function followRenames(renames: Renames): void {
  if (renames.size === 0) return;
  for (const [from, to] of renames) namedAlign(from, to);
  const selection = selectionAfter(useSelection.getState().selection, renames);
  if (selection) useSelection.getState().select(selection);
  followRenamedEdges(renames);

  const { edit, set } = useLabelEdit.getState();
  const target = edit && targetAfter(edit.target, renames);
  if (edit && target) set({ ...edit, target });

  const { textEdit, setTextEdit } = useTools.getState();
  const textId = textEdit && renames.get(textEdit.id);
  if (textEdit && textId !== undefined) setTextEdit({ ...textEdit, id: textId });
}
