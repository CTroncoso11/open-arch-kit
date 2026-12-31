import { GRAPHS, isGraphKind } from 'oak-format/engine/model/graph.js';
import type { Box, Container, PartDiagramType, Point, VisualKind } from 'oak-format/engine/model/model.js';
import { isPartKind } from '../../spec/parts';
import { isDrawnKind } from './kinds';
import { groupSelector, ROW_CLASS, type BoxGroupClass } from 'oak-format/engine/render/boxes.js';
import { screenToDiagram } from './coords';
import { CLS } from './svg-names';

export const SVGNS = 'http://www.w3.org/2000/svg';

export type GroupClass = BoxGroupClass;

/** Where a press, a click or a double click lands, in client pixels of the canvas. */
export interface PointerAt {
  target: EventTarget | null;
  clientX: number;
  clientY: number;
}

export const isElement = (t: EventTarget | null): t is Element => t !== null && (t as Node).nodeType === 1;

/** Not everything in a drawing can be measured, and a drawing that is not on the screen cannot at all. */
export const hasBBox = (el: Element): el is SVGGraphicsElement => typeof (el as Partial<SVGGraphicsElement>).getBBox === 'function';

/** The first thing of a kind around the pointer; a row of a box counts as its box. */
export function closestIn(t: EventTarget | null, selector: string): Element | null {
  const found = isElement(t) ? t.closest(selector) : null;
  return found?.classList.contains(ROW_CLASS) ? closestIn(found.parentElement, selector) : found;
}

/** Part drawings (sequence, mind map, …) key their groups by JSON path; graph drawings by id. */
export const idOf = (el: Element): string => el.getAttribute('data-path') ?? el.getAttribute('data-id') ?? '';

const num = (el: Element, key: string): number => Number(el.getAttribute(`data-${key}`));

export const boxOf = (el: Element): Box => ({ x: num(el, 'x'), y: num(el, 'y'), w: num(el, 'w'), h: num(el, 'h') });

export const inBox = (p: Point, b: Box): boolean => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

export const groups = (svg: SVGSVGElement, cls: GroupClass): SVGGElement[] => [...svg.querySelectorAll<SVGGElement>(groupSelector(cls))];

export const groupOf = (svg: SVGSVGElement, cls: GroupClass, id: string): SVGGElement | null => {
  const key = CSS.escape(id);
  return svg.querySelector<SVGGElement>(`g.${cls}[data-path="${key}"]`) ?? svg.querySelector<SVGGElement>(`g.${cls}[data-id="${key}"]:not([data-path])`);
};

/** Whether a piece is seen in one place. One that is in many, such as a group of readers with a mark in each partition, has no shape for the hand to change. */
export function isInOnePlace(svg: SVGSVGElement, id: string): boolean {
  const places = new Set(groups(svg, CLS.node).filter((g) => idOf(g) === id).map((g) => Object.values(boxOf(g)).join(' ')));
  return places.size === 1;
}

export function visualSvg(doc: ParentNode | null | undefined): SVGSVGElement | undefined {
  const svg = doc?.querySelector<SVGSVGElement>('svg[data-oak]');
  const kind = svg?.getAttribute('data-oak') ?? undefined;
  return svg && isDrawnKind(kind) ? svg : undefined;
}

export function partSvgKind(svg: SVGSVGElement): PartDiagramType | undefined {
  const kind = svg.getAttribute('data-oak') ?? undefined;
  return isPartKind(kind) ? kind : undefined;
}

export function svgKind(svg: SVGSVGElement): VisualKind {
  const kind = svg.getAttribute('data-oak') ?? undefined;
  return isGraphKind(kind) ? kind : 'architecture';
}

const CONTAINER_CLASS = { zone: CLS.zone, lane: CLS.lane, group: CLS.zone, none: undefined } as const satisfies Record<string, GroupClass | undefined>;

/** The group a node can be dropped into in this drawing (lanes, zones / composite states), if any. */
export const groupClassFor = (svg: SVGSVGElement): GroupClass | undefined => CONTAINER_CLASS[GRAPHS[svgKind(svg)].container];

/** The smallest group under a point: what is inside another one is over it. `box` says where each one is. */
export function smallestAt(all: readonly SVGGElement[], p: Point, accept: (g: SVGGElement) => boolean, box: (g: SVGGElement) => Box = boxOf): SVGGElement | undefined {
  let best: SVGGElement | undefined;
  let area = Infinity;
  for (const g of all) {
    const b = box(g);
    if (inBox(p, b) && b.w * b.h < area && accept(g)) {
      best = g;
      area = b.w * b.h;
    }
  }
  return best;
}

/** The smallest box of a kind under a point, apart from those of `skip`. */
export function boxAt(svg: SVGSVGElement, cls: GroupClass, p: Point, skip?: ReadonlySet<string>): string | undefined {
  const found = smallestAt(groups(svg, cls), p, (g) => !skip?.has(idOf(g)));
  return found && idOf(found);
}

function nearest(svg: SVGSVGElement, cls: GroupClass, p: Point): string | undefined {
  let best: string | undefined;
  let dist = Infinity;
  for (const g of groups(svg, cls)) {
    const b = boxOf(g);
    const d = Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.w), Math.max(b.y - p.y, 0, p.y - b.y - b.h));
    if (d < dist) {
      best = idOf(g);
      dist = d;
    }
  }
  return best;
}

/**
 * Architecture / state / class: innermost zone (composite, namespace) under the point, or root. Flow: lane under the
 * point, else the nearest lane when `nearestLane`, else root. ER: always root. `skip`: zones that do not
 * count, because they are what is dragged.
 */
export function containerAt(svg: SVGSVGElement, p: Point, nearestLane: boolean, skip?: ReadonlySet<string>): Container {
  switch (GRAPHS[svgKind(svg)].container) {
    case 'none':
      return { kind: 'root' };
    case 'zone':
    case 'group': {
      const zone = boxAt(svg, CLS.zone, p, skip);
      return zone ? { kind: 'zone', id: zone } : { kind: 'root' };
    }
    case 'lane': {
      const lane = boxAt(svg, CLS.lane, p) ?? (nearestLane ? nearest(svg, CLS.lane, p) : undefined);
      return lane ? { kind: 'lane', id: lane } : { kind: 'root' };
    }
  }
}

export const sameContainer = (a: Container, b: Container): boolean =>
  a.kind === b.kind && (a.kind === 'root' || (b.kind !== 'root' && a.id === b.id));

/** Converts iframe client coordinates to SVG user units (equal to file coordinates). */
export function toSvgPoint(svg: SVGSVGElement, cx: number, cy: number): Point | undefined {
  const m = svg.getScreenCTM();
  return m ? screenToDiagram(m, cx, cy) : undefined;
}

/** SVG user units per screen pixel at the current zoom. */
export function svgUnit(svg: SVGSVGElement): number {
  const m = svg.getScreenCTM();
  const k = m ? Math.hypot(m.a, m.b) : 1;
  return k > 0 ? 1 / k : 1;
}

export function readBoxes(svg: SVGSVGElement | undefined): { nodes: Record<string, Box>; groups: Record<string, Box> } {
  const nodes: Record<string, Box> = {};
  const outer: Record<string, Box> = {};
  if (!svg) return { nodes, groups: outer };
  for (const g of groups(svg, CLS.node)) nodes[idOf(g)] = boxOf(g);
  for (const g of [...groups(svg, CLS.zone), ...groups(svg, CLS.lane)]) outer[idOf(g)] = boxOf(g);
  return { nodes, groups: outer };
}

export function shape(parent: Element, tag: string, attrs: Record<string, string | number>): SVGElement {
  const el = parent.ownerDocument.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent.appendChild(el);
  return el;
}

export const outline = (parent: Element, b: Box, pad: number, cls: string, rx = 6): SVGElement =>
  shape(parent, 'rect', { x: b.x - pad, y: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, rx, class: cls });
