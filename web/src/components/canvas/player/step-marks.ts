import { useCallback } from 'react';
import { overlaps, type Size } from 'oak-format/engine/model/edit/placement.js';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import type { PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { groups, shape, svgUnit } from '../dom';
import { clearLayer } from '../overlay';
import { nameTag, refElements } from '../presence-layer';
import { traceOutline } from '../trace';
import { seenBox } from '../turn';
import { useMarks } from './pick-hooks';
import { CLS } from '../svg-names';

/* The boxes that can be pressed, each one with the numbers of the steps where it is. */

type Steps = readonly Pick<AnimateStep, 'ids'>[];

const HEIGHT = 18;
const GAP = 2;

/** Where the numbers of a box go, out of it so that its name is seen at any size: where they cover no other box and no other number. */
export function markSpot({ x, y, w, h }: Box, mark: Size, taken: readonly Box[]): Point {
  const over = y - mark.h - GAP;
  const spots: readonly Point[] = [
    { x, y: over },
    { x: x + w - mark.w, y: over },
    { x: x - mark.w - GAP, y: over },
    { x: x + w + GAP, y: over },
    { x, y: y + h + GAP },
  ];
  return spots.find((spot) => !taken.some((box) => overlaps({ ...spot, ...mark }, box))) ?? { x, y: over };
}

/** The dashed line of a box that can be pressed. */
function dashBox(layer: SVGGElement, svg: SVGSVGElement, el: Element): void {
  traceOutline(layer, svg, el, 'tgt').style.strokeDasharray = 'calc(var(--u)*5px) calc(var(--u)*4px)';
}

export function drawStepMarks(svg: SVGSVGElement, steps: Steps, index: PieceIndex): void {
  const layer = clearLayer(svg, 'drop');
  const unit = svgUnit(svg);
  const onScreen = ({ x, y, w, h }: Box): Box => ({ x: x / unit, y: y / unit, w: w / unit, h: h / unit });
  const taken = groups(svg, CLS.node).map((el) => onScreen(seenBox(el)));
  for (const id of index.ids) {
    const [el] = index.piece(id)?.role === 'node' ? refElements(svg, id) : [];
    if (!el) continue;
    dashBox(layer, svg, el);
    const numbers = steps.flatMap(({ ids = [] }, i) => (ids.includes(id) ? [i + 1] : []));
    if (numbers.length === 0) continue;
    const seen = seenBox(el);
    const box = onScreen(seen);
    const scaled = shape(shape(layer, 'g', { transform: `translate(${seen.x} ${seen.y})`, 'data-mark': id }), 'g', { class: 'peer-k' });
    scaled.style.setProperty('--c', 'var(--oak-navy)');
    const tag = nameTag(scaled, '', numbers.join(', '));
    const size = { w: Number(tag.querySelector('rect')?.getAttribute('width')), h: HEIGHT };
    const spot = markSpot(box, size, taken);
    taken.push({ ...spot, ...size });
    tag.setAttribute('transform', `translate(${spot.x - box.x} ${spot.y - box.y})`);
  }
}

export function useStepMarks(steps: Steps, index: PieceIndex): void {
  useMarks(
    useCallback((svg) => drawStepMarks(svg, steps, index), [steps, index]),
    (svg) => clearLayer(svg, 'drop'),
  );
}

/** The same line around some pieces, while something waits for a press on one of them. */
export function useBoxMarks(ids: readonly string[] | undefined): void {
  const draw = useCallback(
    (svg: SVGSVGElement) => {
      const layer = clearLayer(svg, 'drop');
      for (const el of (ids ?? []).flatMap((id) => refElements(svg, id).slice(0, 1))) dashBox(layer, svg, el);
    },
    [ids],
  );
  useMarks(ids && draw, (svg) => clearLayer(svg, 'drop'));
}
