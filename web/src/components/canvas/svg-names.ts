/*
 * The classes of a drawing that the editor looks for. The engine writes them, and they are in the drawings that people
 * already saved and exported: they cannot change.
 */

/** What the engine draws. */
const DRAWN = {
  node: 'oak-node',
  edge: 'oak-edge',
  /** The label of a connection. */
  label: 'oak-elabel',
  /** The mark at one end of a connection, and the text there. */
  end: 'oak-eend',
  card: 'oak-ecard',
  /** The wide line that nobody sees, to press a connection. */
  hit: 'oak-hit',
  zone: 'oak-zone',
  lane: 'oak-lane',
  shape: 'oak-shape',
  shapes: 'oak-shapes',
  /** A message of a sequence. */
  message: 'oak-msg',
  /** A piece inside a box, and one with a place for connections. */
  part: 'oak-part',
  port: 'oak-port',
  sheet: 'oak-sheet',
  /** The copy of a box that is its shadow. */
  cast: 'oak-cast',
  castRoom: 'oak-cast-room',
  /** The layers of a box: turned, on the ground, and with its own look. */
  turned: 'oak-rot',
  ground: 'oak-ground',
  own: 'oak-own',
  bodyMark: 'oak-body-mark',
  /** What a drawing says of its lines, for who moves its boxes. */
  route: 'oak-route',
  arrows: 'oak-arrows',
} as const;

/** What the editor puts in the drawing on its canvas. */
const EDITED = {
  overlay: 'oak-ov',
  selected: 'oak-sel',
  moving: 'oak-moving',
  march: 'oak-march',
  paper: 'oak-paper',
  /** The body of the page: without a sheet, while something is dragged. */
  free: 'oak-free',
  dragging: 'oak-drag',
} as const;

export const CLS = { ...DRAWN, ...EDITED } as const;

/** The groups of a drawing, to look for them. */
export const SEL = {
  node: `g.${CLS.node}`,
  edge: `g.${CLS.edge}`,
  label: `g.${CLS.label}`,
  end: `g.${CLS.end}`,
  card: `g.${CLS.card}`,
  zone: `g.${CLS.zone}`,
  lane: `g.${CLS.lane}`,
  shape: `g.${CLS.shape}`,
  shapes: `g.${CLS.shapes}`,
  message: `g.${CLS.message}`,
  part: `g.${CLS.part}`,
  overlay: `g.${CLS.overlay}`,
} as const;

const ofEdge = (group: string) => (index: number | string): string => `${group}[data-index="${index}"]`;

/** One connection by its number, and what goes with it. */
export const edgeSelector = ofEdge(SEL.edge);
export const labelSelector = ofEdge(SEL.label);
