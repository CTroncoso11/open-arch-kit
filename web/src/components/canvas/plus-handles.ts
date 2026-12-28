import type { Side } from 'oak-format/engine/model/edit/placement.js';
import { attachedOwner } from 'oak-format/engine/model/ops.js';
import { currentDoc } from '../../store/doc';
import { isCoarse } from '../../store/ui';
import { seenNodeBoxes } from './boxes';
import { closestIn, inBox, shape, svgUnit } from './dom';
import { bodyOf } from './drawn-turn';
import { joinGroup, joinsFrom } from './shape-dom';
import { sidePoints } from './turn';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import type { Selection } from '../../store/selected';

const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];
const OFFSET_PX = 24;
const AWAY: Record<Side, readonly [number, number]> = { top: [0, -OFFSET_PX], right: [OFFSET_PX, 0], bottom: [0, OFFSET_PX], left: [-OFFSET_PX, 0] };
const HINT = canvasTexts().plus.hint;
const SIDE_NAME: Record<Side, string> = canvasTexts().plus.sides;

const isSide = (v: string | null): v is Side => SIDES.some((s) => s === v);

/**
 * "+" buttons around the only selected element, a node or a free shape; their distance and size stay constant on screen
 * at any zoom, so they are there for the smallest one too. They fade where they sit over another node; for a finger they are not there, because it wants that node.
 */
export function drawPlusHandles(svg: SVGSVGElement, layer: SVGGElement, sel: Selection): void {
  const [id] = (sel.kind === 'node' || sel.kind === 'shape') && sel.ids.length === 1 ? sel.ids : [];
  const doc = currentDoc();
  if (id === undefined || !doc || !joinsFrom(svg, id) || (sel.kind === 'node' && attachedOwner(doc, id) !== undefined)) return;
  const g = joinGroup(svg, id);
  if (!g) return;
  const at = sidePoints(bodyOf(g));
  const u = svgUnit(svg);
  const others = Object.entries(seenNodeBoxes(svg)).flatMap(([k, box]) => (k === id ? [] : [box]));
  for (const side of SIDES) {
    const { x, y } = at[side];
    const [dx, dy] = AWAY[side];
    const over = others.some((o) => inBox({ x: x + dx * u, y: y + dy * u }, o));
    if (over && isCoarse()) continue;
    const button = shape(layer, 'g', {
      class: 'qadd',
      role: 'button',
      'aria-label': canvasTexts().plus.addNext(SIDE_NAME[side]),
      'data-id': id,
      'data-side': side,
      transform: `translate(${x} ${y})`,
      ...(over ? { opacity: '0.45' } : {}),
    });
    const inner = shape(shape(button, 'g', { class: 'qadd-k' }), 'g', { transform: `translate(${dx} ${dy})` });
    shape(inner, 'title', {}).textContent = HINT;
    shape(inner, 'circle', { class: 'qadd-hit', r: 12 });
    shape(inner, 'circle', { class: 'qadd-dot', r: 9 });
    shape(inner, 'path', { d: 'M-4.5 0H4.5M0 -4.5V4.5' });
  }
}

/** The "+" button under the pointer: the node it belongs to and its side. */
export function plusAt(target: EventTarget | null): { id: string; side: Side } | undefined {
  const el = closestIn(target, '.qadd');
  const id = el?.getAttribute('data-id');
  const side = el?.getAttribute('data-side') ?? null;
  return id && isSide(side) ? { id, side } : undefined;
}
