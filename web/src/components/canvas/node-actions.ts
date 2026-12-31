import { besideSpot, landOn, onAxis, sideOrigin, type Obstacles, type Side } from 'oak-format/engine/model/edit/placement.js';
import { itemLike, quickAddAny, shapeLikeSize } from '../../../../src/model/edit/quick-add.ts';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import type { EdgeEnd } from '../../../../src/model/edit/edges.ts';
import type { Side as EndSide } from '../../../../src/model/edit/route.ts';
import { containerOf, findEdge, nudge, patchEdge } from 'oak-format/engine/model/ops.js';
import { tieBetween } from 'oak-format/engine/model/ties.js';
import { isObject, type Box, type Container, type JsonObject, type PaletteItem, type Point } from 'oak-format/engine/model/model.js';
import { useCanvas } from '../../store/canvas';
import { currentDefinitions, currentDoc } from '../../store/doc';
import { nodesOnly } from '../../store/selected';
import { edgeIds, keepingEdges, placeToEdit } from '../../store/edge-trail';
import { useSelection } from '../../store/selection';
import { editWith } from './actions';
import { allBoxes, elementBox } from './boxes';
import { trackAlign } from './align-next';
import { markFresh, openLabelEditor } from './label-edit';
import { GRAPHS } from 'oak-format/engine/model/graph.js';
import { containerAt, svgKind } from './dom';
import { echoElement, echoJoin } from './echo';
import { nodeSize } from '../../../../src/size/index.ts';
import { newNodeSize, obstaclesOf, roomFor } from './place-new';
import { joinGroup } from './shape-dom';
import { activeCanvas } from './registry';
import { editShapeText } from './shape-text';
import { edgeRef, runUi } from '../../commands/run';
import { SEL } from './svg-names';

interface NextChoice {
  /** What to create; none: a node like the one it comes from. */
  item?: PaletteItem;
  /** The port that its line comes from, as `box.port`. */
  port?: string | undefined;
  /** Its name; none opens the rename field on it. */
  label?: string;
  /** Centre of the new node; none: a free spot on `side`. */
  at?: Point;
}

/**
 * Where the node a "+" creates goes, at the size it is created with: centred in a free spot on `side` of `id` (a room as big
 * as this drawing's typical node, on its source's axis unless it had to slide), or centred on `at`. Its ghost shows this
 * box, and the node lands on it. Next to a free shape the room is that of the shape.
 */
export function nextSpot(id: string, side: Side, at?: Point): Box | undefined {
  const svg = activeCanvas()?.svg();
  const anchor = elementBox(id);
  if (!svg || !anchor) return undefined;
  const doc = currentDoc();
  const free = doc && findShape(doc, id);
  const size = free ? (shapeLikeSize(doc, free, currentDefinitions()) ?? { w: anchor.w, h: anchor.h }) : newNodeSize(svg, doc && itemLike(doc, id));
  const room = free ? size : roomFor(size);
  const corner = besideSpot(anchor, room, side, nextObstacles(svg, id))?.at ?? sideOrigin(anchor, room, side);
  const centre = at ?? onAxis(anchor, { x: corner.x + room.w / 2, y: corner.y + room.h / 2 }, side);
  const { w, h } = size;
  return { x: Math.round(centre.x - w / 2), y: Math.round(centre.y - h / 2), w, h };
}

/** `doc` with its new node moved from the grid onto its spot. */
function landed(doc: JsonObject, id: string, spot: Box, side: Side): JsonObject {
  const size = nodeSize(resolveLook(doc, currentDefinitions()), id);
  const at = isObject(doc.positions) ? doc.positions[id] : undefined;
  if (!size || !isObject(at) || typeof at.x !== 'number' || typeof at.y !== 'number') return doc;
  return nudge(doc, [id], landOn(spot, { x: at.x, y: at.y, ...size }, side), {});
}

/** "+" handle: a new element on `side` of `id`, connected from it and selected, as one undo step. */
export function quickAddFrom(id: string, side: Side, choice: NextChoice = {}): boolean {
  const canvas = activeCanvas();
  const spot = nextSpot(id, side, choice.at);
  if (!canvas || !spot) return false;
  const centre = { x: spot.x + spot.w / 2, y: spot.y + spot.h / 2 };
  const into = laneUnder(canvas.svg(), centre);
  const r = editWith((doc) => {
    const added = quickAddAny(doc, id, centre, allBoxes(), choice.item, choice.label, into, currentDefinitions());
    if (!added || added.made !== 'node') return { doc: added?.doc, result: added };
    const index = choice.port === undefined ? -1 : findEdge(added.doc, id, added.id);
    const joined = index < 0 ? added.doc : patchEdge(added.doc, index, { from: choice.port });
    return { doc: landed(joined, added.id, spot, side), result: added };
  });
  const added = r?.changed ? r.result : undefined;
  if (added === undefined) return false;
  const made = added.id;
  echoElement(made);
  const drawn = canvas.svg();
  if (drawn) echoLast(drawn, id, made, choice.port);
  if (added.made === 'shape') {
    useSelection.getState().select({ kind: 'shape', ids: [made] });
    canvas.follow?.([made], (s) => {
      const box = elementBox(made);
      if (box && !choice.label?.trim()) editShapeText(s, made, box);
    });
    return true;
  }
  trackAlign(made, spot, side, !choice.label?.trim());
  useSelection.getState().select({ kind: 'node', ids: [made] });
  if (choice.label?.trim()) {
    canvas.follow?.([made]);
    return true;
  }
  markFresh([made]);
  canvas.follow?.([made], (s) => openLabelEditor(s, { kind: 'node', id: made }));
  return true;
}

/** The connection of a new element is in the document already: its echo takes the index, or the id, it has there. */
function echoLast(svg: SVGSVGElement, from: string, to: string, port: string = from): void {
  const doc = currentDoc();
  if (!doc || !joinGroup(svg, to)) return;
  echoJoin(svg, port, to);
  const g = [...svg.querySelectorAll(`${SEL.edge}, ${SEL.shape}`)].filter((e) => e.getAttribute('data-from') === from && e.getAttribute('data-to') === to).pop();
  const tied = tieBetween(doc, from, to)?.id;
  if (g?.hasAttribute('data-index')) g.setAttribute('data-index', String(findEdge(doc, port, to)));
  else if (typeof tied === 'string') g?.setAttribute('data-id', tied);
}

/** Lanes are stacked bands: a step drawn in another lane's band belongs to that lane, as when a node is dropped there. */
function laneUnder(svg: SVGSVGElement | undefined, p: Point): Container | undefined {
  if (!svg || GRAPHS[svgKind(svg)].container !== 'lane') return undefined;
  const at = containerAt(svg, p, true);
  return at.kind === 'lane' ? at : undefined;
}

const FAR = 1e5;
/** The placement search keeps this margin from obstacles: the title block ends that far above the drawing. */
const HEADER_GAP = 16;

/**
 * What the next node must not land on: nodes and edges, the title block above the drawing, and the other lanes (a step
 * stays in its source's lane).
 */
function nextObstacles(svg: SVGSVGElement, id: string): Obstacles {
  const base = obstaclesOf(svg);
  const top = svg.viewBox.baseVal;
  const header: Box = { x: -FAR, y: (top?.y ?? 0) - FAR - HEADER_GAP, w: 2 * FAR, h: FAR };
  const doc = currentDoc();
  const home = doc ? containerOf(doc, id) : undefined;
  const { groupBoxes: groups } = useCanvas.getState();
  const lanes = home?.kind === 'lane' ? laneIds(doc).flatMap((lane) => (lane !== home.id && groups[lane] ? [groups[lane]] : [])) : [];
  return { ...base, boxes: [...base.boxes, header, ...lanes] };
}

function laneIds(doc: JsonObject | undefined): string[] {
  return (Array.isArray(doc?.lanes) ? doc.lanes : []).flatMap((l) => (isObject(l) && typeof l.id === 'string' ? [l.id] : []));
}

/**
 * Moves one end of an edge onto `node` and sets the side it uses there (none: automatic), as one undo step;
 * a refused move (self-loop, duplicate) explains why in a toast.
 */
export function reconnectEnd(drawn: number, end: EdgeEnd, node: string, side?: EndSide): boolean {
  const index = placeToEdit(edgeIds([drawn])[0]);
  if (index === undefined) return false;
  const { changed, refused } = keepingEdges(() => runUi('reconnect_edge', { id: edgeRef(index), end, node, ...(side ? { side } : {}) }));
  if (refused === undefined) useSelection.getState().select({ kind: 'edge', index });
  return changed;
}

/** Alt+Shift+H / Alt+Shift+V: equal gaps between three or more selected nodes. */
export function distributeSelection(axis: 'h' | 'v'): boolean {
  const sel = useSelection.getState().selection;
  const ids = nodesOnly(sel);
  if (ids.length === 0) return false;
  runUi('distribute', { ids, axis }, { keepSelection: sel.kind === 'several' });
  return true;
}

/** "Auto-ordenar": drops manual positions (locked ones stay) and fits the new layout in view. */
export function autoArrange(): boolean {
  const { changed } = runUi('auto_arrange', {});
  if (changed) activeCanvas()?.fitAfterRender?.();
  return changed;
}
