import { isTag, type Element } from 'domhandler';
import { overlaps, unionBox } from 'oak-format/engine/model/edit/placement.js';
import type { Box } from 'oak-format/engine/render/boxes.js';

/**
 * What resvg paints on a layer of its own. It ends the whole process when a layer is not in the image nor in the place
 * around it, as large as the image on each side: when only a part of a drawing is shown, those that are far cannot stay.
 * A filter has to be near as a whole.
 */
const LAYERS = ['opacity', 'mask', 'clip-path', 'mix-blend-mode', 'isolation'];
/** These come with a clip of their own. */
const FRAMED = new Set(['use', 'svg']);

/** Where an element is when the image shows only a part of the drawing. */
export interface Place {
  view: Box;
  /** Known by the element itself, and not by the one it is in. */
  hasBox: boolean;
  isNear: boolean;
  /** Inside something that moves its coordinates, as the picture of an icon. */
  isMoved: boolean;
  /** Where a line starts and ends. */
  ends?: [Box, Box];
}

export const placeOfRoot = (view: Box): Place => ({ view, hasBox: false, isNear: false, isMoved: false });

const isNear = (box: Box, { x, y, w, h }: Box): boolean => box.x >= x - w && box.y >= y - h && box.x + box.w <= x + 2 * w && box.y + box.h <= y + 2 * h;

/** The points of a path, when all its commands give whole points. */
function pointsOf({ name, attribs: { d = '' } }: Element): Box[] {
  if (name !== 'path' || !/^[MLQCZ\d\s.,e+-]+$/.test(d)) return [];
  const numbers = (d.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/g) ?? []).map(Number);
  return Array.from({ length: Math.floor(numbers.length / 2) }, (_, i) => ({ x: numbers[2 * i] ?? 0, y: numbers[2 * i + 1] ?? 0, w: 0, h: 0 }));
}

function drawnBox({ attribs }: Element): Box | undefined {
  if (attribs['data-x'] === undefined) return undefined;
  const [x = 0, y = 0, w = 0, h = 0] = ['x', 'y', 'w', 'h'].map((key) => Number(attribs[`data-${key}`] ?? 0));
  return { x, y, w, h };
}

/** Where `element` is, inside `outer`; undefined when the image does not show it. */
export function placeIn(outer: Place, element: Element): Place | undefined {
  const { view } = outer;
  const points = outer.isMoved ? [] : pointsOf(element);
  const box = drawnBox(element) ?? unionBox(points);
  if (box && !overlaps(box, view, 1)) return undefined;
  const [start, end] = [points[0], points.at(-1)];
  return {
    view,
    // The whole drawing goes under the image, wherever that is.
    hasBox: box !== undefined || !(element.parent && isTag(element.parent)),
    isNear: box ? isNear(box, view) : outer.isNear,
    isMoved: outer.isMoved || element.attribs.transform !== undefined,
    ...(start && end && { ends: [start, end] }),
  };
}

/** Takes from an element what cannot be painted from its place; returns false when nothing of it is left to see. */
export function keepSafe(element: Element, values: Map<string, string>, place: Place): boolean {
  const canLayer = place.isNear || place.hasBox;
  if (!canLayer && (FRAMED.has(element.name) || Number(values.get('opacity') ?? element.attribs.opacity ?? 1) === 0)) return false;
  const [startsNear, endsNear] = place.ends?.map((point) => isNear(point, place.view)) ?? [place.isNear, place.isNear];
  const lost = [...(place.isNear ? [] : ['filter']), ...(canLayer ? [] : LAYERS), ...(startsNear ? [] : ['marker-start']), ...(place.isNear ? [] : ['marker', 'marker-mid']), ...(endsNear ? [] : ['marker-end'])];
  for (const name of lost) {
    values.delete(name);
    delete element.attribs[name];
  }
  return true;
}
