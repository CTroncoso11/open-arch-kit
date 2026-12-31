import type { Side } from '../../../../src/model/edit/route.ts';
import { drawNodeAlone, drawShapeAlone, type Drawn } from '../../../../src/render/nodes/index.ts';
import { edgeObjects } from 'oak-format/engine/model/ops.js';
import { allDocIds, findShape, shapeIdBase, shapeKind } from 'oak-format/engine/model/shapes.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import { useCanvas } from '../../store/canvas';
import { currentDoc, currentResolved } from '../../store/doc';
import { SVGNS } from './dom';
import { placeEdges, placeOf } from './drawn-edges';
import { joinRoute } from './join-aim';
import { drawArrow, drawConnection, newLineLook } from './new-line';
import { boxAtEnd } from './ports';
import { activeCanvas } from './registry';
import { shapeEl } from './shape-dom';
import { CLS, labelSelector, SEL } from './svg-names';

/*
 * The drawing is made by the server, a round trip away. What an edit adds or takes out is drawn here at once, with the
 * same classes and geometry, as part of the sheet: the drawing that arrives replaces it in place, without a jump.
 */

/** A drawing older than the edit would take the echo out for a moment: it is skipped this long, no more. */
const HOLD_MS = 1500;
let since = -Infinity;

/** Whether something is drawn ahead of the server. */
export const echoing = (now = Date.now()): boolean => now - since < HOLD_MS;
export const echoDone = (): void => {
  since = -Infinity;
};

function group(svg: SVGSVGElement, attrs: Record<string, string | number>, markup: string): SVGGElement {
  const g = svg.ownerDocument.createElementNS(SVGNS, 'g');
  for (const [k, v] of Object.entries(attrs)) g.setAttribute(k, String(v));
  g.innerHTML = markup;
  since = Date.now();
  return g;
}

function place(svg: SVGSVGElement, g: SVGGElement, after: string, before: string): void {
  const last = [...svg.querySelectorAll(after)].pop();
  const next = svg.querySelector(before) ?? svg.querySelector(`:scope > ${SEL.overlay}`);
  if (last) last.after(g);
  else if (next) next.before(g);
  else svg.appendChild(g);
}

/** Draws the connection about to be made; the returned function takes it out if the edit is refused. */
export function echoJoin(svg: SVGSVGElement, from: string, to: string, side?: Side): (() => void) | undefined {
  const doc = currentDoc();
  const points = joinRoute(svg, from, to, side);
  if (!doc || !points || points.length < 2) return undefined;
  const free = shapeEl(svg, from) !== undefined || shapeEl(svg, to) !== undefined;
  const look = newLineLook(free);
  const a = points[0];
  const b = points[points.length - 1];
  let g: SVGGElement;
  if (free) {
    const id = takeId(shapeIdBase('arrow'), allDocIds(doc));
    const ends = `${a?.x},${a?.y},${b?.x},${b?.y}`;
    const { cls, style, markup } = drawArrow(points, look);
    g = group(
      svg,
      { class: cls, 'data-id': id, 'data-kind': 'arrow', 'data-from': from, 'data-to': to, 'data-ends': ends, 'data-x': Math.min(a?.x ?? 0, b?.x ?? 0), 'data-y': Math.min(a?.y ?? 0, b?.y ?? 0), 'data-w': 1, 'data-h': 1, ...(style ? { style } : {}) },
      markup,
    );
    place(svg, g, SEL.shape, SEL.shapes);
  } else {
    const [start, stop] = [boxAtEnd(svg, from), boxAtEnd(svg, to)];
    g = group(svg, { class: CLS.edge, 'data-index': edgeObjects(doc).length, 'data-from': start, 'data-to': stop, 'data-kind': 'flow' }, drawConnection(points, start, stop, look));
    place(svg, g, SEL.edge, SEL.node);
  }
  return () => {
    g.remove();
    echoDone();
  };
}

/** Draws an element the document has and the drawing does not yet, a node or a free shape, just as the server will. */
export function echoElement(id: string): void {
  const svg = activeCanvas()?.svg();
  const doc = currentResolved();
  if (!svg || !doc || svg.querySelector(`[data-id="${CSS.escape(id)}"]`)) return;
  const data = ({ box: b, rotate }: Drawn): Record<string, number> => ({ 'data-x': b.x, 'data-y': b.y, 'data-w': b.w, 'data-h': b.h, ...(rotate === undefined ? {} : { 'data-rotate': rotate }) });
  const free = findShape(doc, id);
  if (free) {
    const kind = shapeKind(free);
    if (kind === 'arrow' || kind === 'icon') return;
    const drawn = drawShapeAlone(doc, id);
    if (!drawn) return;
    const { cls, style } = drawn.look;
    place(svg, group(svg, { class: cls, 'data-id': id, 'data-kind': kind, ...data(drawn), ...(style ? { style } : {}) }, drawn.markup), SEL.shape, SEL.shapes);
    return;
  }
  const drawn = drawNodeAlone(doc, id);
  if (!drawn) return;
  place(svg, group(svg, { class: CLS.node, 'data-id': id, ...data(drawn) }, drawn.markup), SEL.node, SEL.label);
  const { nodeBoxes, groupBoxes, setBoxes } = useCanvas.getState();
  setBoxes({ ...nodeBoxes, [id]: drawn.box }, groupBoxes);
}

/**
 * Finds elements in the drawing, with the connections that touch them; the returned function takes them out, once the
 * edit is made: by then the connections that stay have other places.
 */
export function echoRemoval(ids: readonly string[], edges: readonly number[] = []): () => void {
  const svg = activeCanvas()?.svg();
  if (!svg) return () => undefined;
  placeEdges(svg);
  const gone = new Set(ids);
  const found: Element[] = [...svg.querySelectorAll(`${SEL.node}[data-id], ${SEL.shape}[data-id]`)].filter((g) => gone.has(g.getAttribute('data-id') ?? ''));
  for (const g of svg.querySelectorAll(`${SEL.edge}, ${SEL.shape}[data-from], ${SEL.shape}[data-to]`)) {
    const index = placeOf(g) ?? -1;
    if (!edges.includes(index) && ![g.getAttribute('data-from'), g.getAttribute('data-to')].some((id) => id !== null && gone.has(id))) continue;
    if (index >= 0) found.push(...svg.querySelectorAll(`${labelSelector(index)}, ${SEL.end}[data-index="${index}"], ${SEL.card}[data-index="${index}"]`));
    found.push(g);
  }
  return () => {
    since = Date.now();
    for (const el of found) el.remove();
  };
}
