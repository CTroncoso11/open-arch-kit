import { type EdgeId, edgePlace, edgesIn, edgesNow } from '../../store/edge-trail';
import { traitsOf } from './kinds';
import { SEL } from './svg-names';

/*
 * A drawing names its connections by their place in the list of the text it was made from, and the diagram may have
 * changed since. The places written in it are brought to those of now, so what looks for a line finds the right one.
 */

const PIECES = `${SEL.edge}, ${SEL.label}, ${SEL.end}, ${SEL.card}`;
const PLACE = 'data-index';

interface Drawing {
  /** The connections by the place they were drawn with, and by the one that is written in the drawing now. */
  first: readonly EdgeId[];
  now: readonly EdgeId[];
}

/** Drawings of another text, such as a proposal: their places are of it, and not of the diagram. */
const foreign = new WeakSet<SVGSVGElement>();
const drawings = new WeakMap<SVGSVGElement, Drawing>();
const drawnIds = new WeakMap<Element, EdgeId>();

/** The place of the connection that a line or a label is of; undefined when it is no longer in the diagram. */
export function placeOf(piece: Element | null | undefined): number | undefined {
  const place = piece?.getAttribute(PLACE);
  return place === null || place === undefined ? undefined : Number(place);
}

/** Writes in each piece the place its connection has now. `idAt`: which one it is, by the place that is written in it. */
function writePlaces(svg: SVGSVGElement, idAt: (place: number) => EdgeId | undefined): void {
  for (const piece of svg.querySelectorAll(PIECES)) {
    const written = placeOf(piece);
    const id = drawnIds.get(piece) ?? (written === undefined ? undefined : idAt(written));
    if (id !== undefined) drawnIds.set(piece, id);
    const place = id === undefined ? undefined : edgePlace(id);
    if (place === undefined) piece.removeAttribute(PLACE);
    else if (place !== written) piece.setAttribute(PLACE, String(place));
  }
}

/** Brings the places in the drawing to those of the diagram as it is now. */
export function placeEdges(svg: SVGSVGElement): void {
  const now = !traitsOf(svg).hasLines || foreign.has(svg) ? undefined : edgesNow();
  const drawing = drawings.get(svg);
  if (!now || drawing?.now === now) return;
  drawings.set(svg, { first: drawing?.first ?? now, now });
  // A line drawn ahead of the server has the place that its connection has just got.
  if (drawing) writePlaces(svg, (place) => drawing.now[place] ?? now[place]);
}

/** Says from which text a drawing that has just arrived was made (undefined: from the one of now), or that it is not of the diagram. */
export function drawnFrom(svg: SVGSVGElement, source: string | undefined, isInstead: boolean): void {
  if (isInstead) return void foreign.add(svg);
  const now = traitsOf(svg).hasLines ? edgesNow() : undefined;
  if (!now) return;
  const first = source === undefined ? now : (edgesIn(source) ?? []);
  drawings.set(svg, { first, now });
  if (first !== now) writePlaces(svg, (place) => first[place]);
}

/** Where the connection that the drawing was made with in `place` is now. */
export function placeDrawnAt(svg: SVGSVGElement, place: number): number | undefined {
  placeEdges(svg);
  const drawing = drawings.get(svg);
  const id = drawing?.first[place];
  return drawing ? (id === undefined ? undefined : edgePlace(id)) : place;
}
