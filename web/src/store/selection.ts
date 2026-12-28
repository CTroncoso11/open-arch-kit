import { create } from 'zustand';
import { useDoc } from './doc';
import { type EdgeId, edgeIds, edgePlace, edgePlaces, onEdgesMoved } from './edge-trail';
import { NO_SELECTION, selectionOfParts, selectionParts, toggled, type Selection } from './selected';

interface SelectionState {
  selection: Selection;
  select: (sel: Selection) => void;
  toggleNode: (id: string) => void;
  toggleZone: (id: string) => void;
  /** Adds the shapes (a whole group) to the selection, or takes them out when they are all in it already. */
  toggleShapes: (ids: string[]) => void;
  /** `index`: the place of the connection in the list of the diagram. */
  toggleEdge: (index: number) => void;
  clear: () => void;
}

export { followRenamedEdges } from './edge-trail';

export const useSelection = create<SelectionState>()((set, get) => ({
  selection: NO_SELECTION,
  select: (selection) => set({ selection }),
  toggleNode: (id) => set({ selection: toggled(get().selection, { nodes: [id] }) }),
  toggleZone: (id) => set({ selection: toggled(get().selection, { zones: [id] }) }),
  toggleShapes: (shapes) => set({ selection: toggled(get().selection, { shapes }) }),
  toggleEdge: (index) => set({ selection: toggled(get().selection, { edges: [index] }) }),
  clear: () => set({ selection: NO_SELECTION }),
}));

/** The connections of the selection, which go with it wherever they are. */
let held: { selection: Selection; edges: readonly EdgeId[] } = { selection: NO_SELECTION, edges: [] };

const samePlaces = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((index, i) => index === b[i]);

/** Keeps a selection while the diagram may change: gives it back with its connections where they are then, without those that are gone. */
export function holdSelection(selection: Selection): () => Selection {
  const parts = selectionParts(selection);
  if (parts.edges.length === 0) return () => selection;
  const edges = edgeIds(parts.edges);
  return () => selectionOfParts({ ...parts, edges: edgePlaces(edges) });
}

function followEdges(): void {
  const { selection, select } = useSelection.getState();
  if (selection !== held.selection) return;
  const parts = selectionParts(selection);
  const edges = edgePlaces(held.edges);
  if (samePlaces(edges, parts.edges)) return;
  const next = selectionOfParts({ ...parts, edges });
  held = { selection: next, edges: held.edges };
  select(next);
  // Those that are gone stay until the change is all shown: a merge may still say that it gave other names to their boxes.
  queueMicrotask(() => {
    held = { ...held, edges: held.edges.filter((id) => edgePlace(id) !== undefined) };
  });
}

useSelection.subscribe(({ selection }) => {
  if (selection === held.selection) return;
  const { edges } = selectionParts(selection);
  held = { selection, edges: samePlaces(edges, edgePlaces(held.edges)) ? held.edges : edgeIds(edges) };
});

onEdgesMoved(followEdges);

useDoc.subscribe((s, prev) => {
  if (s.file !== prev.file || s.page !== prev.page) useSelection.getState().clear();
});
