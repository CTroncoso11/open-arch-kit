import { boxOfRow } from 'oak-format/engine/model/data/endpoint-names.js';
import type { Size } from 'oak-format/engine/model/edit/placement.js';
import type { Point } from 'oak-format/engine/model/model.js';
import type { Side } from '../../../../src/model/edit/route.ts';
import { boxOf, groupOf, idOf } from './dom';
import { toPage, turnedOf } from './turn';
import { CLS } from './svg-names';

/* The ports of the elements, as they are drawn. A connection names one as `box.port`. */

export interface Port {
  /** `box.port`. */
  id: string;
  box: string;
  /** Its place on the box before it is turned. */
  side: Side;
  along: number;
  /** Where it is seen. */
  at: Point;
}

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

export function portsOn(g: Element): Port[] {
  const box = boxOf(g);
  const body = turnedOf(g);
  const id = idOf(g);
  return [...g.querySelectorAll(`.${CLS.port}[data-port]`)].flatMap((el) => {
    const dot = el.querySelector('circle');
    const side = SIDES.find((one) => one === el.getAttribute('data-side'));
    if (!dot || !side || box.w <= 0 || box.h <= 0) return [];
    const x = (Number(dot.getAttribute('cx')) - box.x) / box.w;
    const y = (Number(dot.getAttribute('cy')) - box.y) / box.h;
    return [{ id: `${id}.${el.getAttribute('data-port') ?? ''}`, box: id, side, along: side === 'left' || side === 'right' ? y : x, at: toPage({ x: body.x + x * body.w, y: body.y + y * body.h }, body) }];
  });
}

/** The port that the end of a connection names; the id of a box can have dots, so a box with that whole name wins. */
export function portOf(svg: SVGSVGElement, end: string): Port | undefined {
  if (groupOf(svg, CLS.node, end)) return undefined;
  const g = groupOf(svg, CLS.node, boxOfRow(end));
  return g ? portsOn(g).find(({ id }) => id === end) : undefined;
}

/** The box at the end of a connection, also when it ends at a port. */
export const boxAtEnd = (svg: SVGSVGElement, end: string): string => portOf(svg, end)?.box ?? end;

/** The least room, in screen px, that a box needs between its sides to be taken by its middle. */
const ROOM_PX = 28;
/** Of the size of a box at 100%: one that is small there has its ports there too. */
const SMALLER = 0.75;

/** Whether the zoom made a box so small that what starts a line from its sides covers it: then a drag moves the box, and a line starts from the "+" of the chosen one. */
export function isTooSmallToJoin({ w, h }: Size, unit: number): boolean {
  const least = Math.min(w, h);
  return least / unit < Math.min(ROOM_PX, least * SMALLER);
}

/** The port of a box that is the nearest to a point, no farther than `reach`. */
export function portNear(svg: SVGSVGElement, box: string, p: Point, reach: number): Port | undefined {
  const g = groupOf(svg, CLS.node, box);
  const gap = ({ at }: Port): number => Math.hypot(at.x - p.x, at.y - p.y);
  return (g ? portsOn(g) : []).filter((port) => gap(port) <= reach).sort((a, b) => gap(a) - gap(b))[0];
}
