import { isGraphKind } from 'oak-format/engine/model/graph-keys.js';
import type { PartDiagramType, VisualKind } from 'oak-format/engine/model/model.js';
import { isPartKind } from '../../spec/parts';

/*
 * What the hand can do in each type of diagram. The canvas asks here for what it needs to know and never for the type itself, so that
 * something new works in all of them, or says here in which ones it does not.
 */

export type DrawnKind = VisualKind | PartDiagramType;

/** How a piece gets another size: its box, with the text inside as it was, or all of it, by its look. */
type Sizing = 'box' | 'scale';

interface KindTraits {
  /** What names a piece: an id, or its path in the file, where a piece can hold others. */
  key: 'data-id' | 'data-path';
  /** The pieces stay where the hand leaves them; the others go where their content says. */
  isPlaced: boolean;
  /** The lines are connections of the document: each one can be chosen, bent, tied to something else and followed. */
  hasLines: boolean;
  /** None: its size says something, such as a date or an amount. */
  sizing: Sizing | undefined;
  /** Some of its pieces go around others. */
  hasZones: boolean;
  /** Its lines take a style. */
  stylesLines: boolean;
  /** The text is edited over its letters: the box of the piece is a line, a bar, a dot or a frame around others. */
  hasLooseText: boolean;
}

const GRAPH: KindTraits = { key: 'data-id', isPlaced: true, hasLines: true, sizing: 'box', hasZones: true, stylesLines: true, hasLooseText: false };
const PART: KindTraits = { key: 'data-path', isPlaced: false, hasLines: false, sizing: 'scale', hasZones: false, stylesLines: false, hasLooseText: false };

export const KINDS: Readonly<Record<DrawnKind, KindTraits>> = {
  architecture: GRAPH,
  flow: GRAPH,
  er: { ...GRAPH, hasZones: false },
  class: GRAPH,
  state: GRAPH,
  sequence: { ...PART, hasZones: true, stylesLines: true },
  mindmap: { ...PART, sizing: 'box' },
  gantt: { ...PART, sizing: undefined, hasZones: true, hasLooseText: true },
  gitgraph: { ...PART, hasLooseText: true },
  chart: { ...PART, sizing: undefined },
  wireframe: { ...PART, hasZones: true },
  sankey: { ...PART, sizing: undefined, stylesLines: true, hasLooseText: true },
  topic: { ...PART, hasLooseText: true },
};

export const isDrawnKind = (kind: string | undefined): kind is DrawnKind => isGraphKind(kind) || isPartKind(kind);

const drawnKind = (svg: Element): DrawnKind | undefined => {
  const kind = svg.getAttribute('data-oak') ?? undefined;
  return isDrawnKind(kind) ? kind : undefined;
};

/** A drawing that says no type is taken as one of boxes and lines. */
export const traitsOf = (svg: Element): KindTraits => KINDS[drawnKind(svg) ?? 'architecture'];
