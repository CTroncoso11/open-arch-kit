import { NO_SELECTION, selectionOfParts as withoutEdges, selectionParts as boxesOf, type Selection as OneKind, type SelectionParts } from 'oak-format/engine/model/model.js';

export { NO_SELECTION };

/** Everything that a selection holds. The connections go by their place in the list of the diagram. */
export interface SelectedParts extends SelectionParts {
  edges: number[];
}

/** What is selected in the editor: that of the format, or several connections, alone or with anything else. */
export type Selection = OneKind | ({ kind: 'several' } & SelectedParts);

export function selectionParts(sel: Selection): SelectedParts {
  if (sel.kind === 'several') {
    const { nodes, shapes, zones, edges } = sel;
    return { nodes, shapes, zones, edges };
  }
  return { ...boxesOf(sel), edges: sel.kind === 'edge' ? [sel.index] : [] };
}

/** The simplest selection that holds them: `several` only when a connection goes with something else. */
export function selectionOfParts({ nodes = [], shapes = [], zones = [], edges = [] }: Partial<SelectedParts>): Selection {
  const [only, ...others] = edges;
  if (only === undefined) return withoutEdges({ nodes, shapes, zones });
  if (others.length + nodes.length + shapes.length + zones.length === 0) return { kind: 'edge', index: only };
  return { kind: 'several', nodes, shapes, zones, edges };
}

const toggledIn = <T>(list: readonly T[], items: readonly T[]): T[] =>
  items.every((item) => list.includes(item)) ? list.filter((item) => !items.includes(item)) : [...new Set([...list, ...items])];

/** Adds the parts to a selection; those of a kind that are all in it already go out. */
export function toggled(sel: Selection, { nodes = [], shapes = [], zones = [], edges = [] }: Partial<SelectedParts>): Selection {
  const now = selectionParts(sel);
  return selectionOfParts({
    nodes: toggledIn(now.nodes, nodes),
    shapes: toggledIn(now.shapes, shapes),
    zones: toggledIn(now.zones, zones),
    edges: toggledIn(now.edges, edges),
  });
}

/** The boxes of a selection that has no shapes nor zones: they can go to another zone, or have the same space between them. */
export function nodesOnly(sel: Selection): string[] {
  const { nodes, shapes, zones } = selectionParts(sel);
  return shapes.length + zones.length === 0 ? nodes : [];
}

/** Whether `sel` holds all of `piece`, which is not a lane. */
export function holds(sel: Selection, piece: Selection): boolean {
  const all = selectionParts(sel);
  const { nodes, shapes, zones, edges } = selectionParts(piece);
  return nodes.every((id) => all.nodes.includes(id)) && shapes.every((id) => all.shapes.includes(id)) && zones.every((id) => all.zones.includes(id)) && edges.every((index) => all.edges.includes(index));
}

export const countOf = (sel: Selection): number => {
  const { nodes, shapes, zones, edges } = selectionParts(sel);
  return sel.kind === 'lane' ? 1 : nodes.length + shapes.length + zones.length + edges.length;
};
