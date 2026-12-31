import { overlaps, segmentHitsBox, type Segment, type Size } from 'oak-format/engine/model/edit/placement.js';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { pointAlong } from 'oak-format/engine/render/route-manual.js';
import { hasBBox, shape, svgUnit } from '../canvas/dom';
import { edgePoints, segmentsOf } from '../canvas/edge-geometry';
import { clearLayer } from '../canvas/overlay';
import { useOverDrawing } from '../canvas/over-drawing';
import { seenBox } from '../canvas/turn';
import { labelSelector, SEL } from '../canvas/svg-names';

/* The time of each call beside its arrow, in the layer of the editor over the drawing: never in the file nor in what is exported. */

export interface CallLabel {
  /** The place of the connection in the file. */
  edge: number;
  text: string;
  decides: boolean;
}

interface Line extends Size {
  points: readonly Point[];
}

/** Along the line, from its middle. */
const SHARES = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8] as const;
const GAP = 4;

const shared = (a: Box, b: Box): number => (overlaps(a, b) ? (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * (Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)) : 0);

/** The boxes for a label beside a line, the best ones first. */
function spotsOf({ points, w, h }: Line): Box[] {
  return SHARES.flatMap((share) => {
    const at = pointAlong(points, share);
    const [before, after] = [pointAlong(points, Math.max(0, share - 0.02)), pointAlong(points, Math.min(1, share + 0.02))];
    const long = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    const across = { x: (after.y - before.y) / long, y: (before.x - after.x) / long };
    const away = Math.abs(across.x) * (w / 2) + Math.abs(across.y) * (h / 2) + GAP;
    return [1, -1].map((side) => ({ x: at.x + across.x * away * side - w / 2, y: at.y + across.y * away * side - h / 2, w, h }));
  });
}

/** Where each label goes: off the boxes and the texts, off the other labels, and off the lines when there is room. */
export function placeLabels(lines: readonly Line[], taken: readonly Box[], strokes: readonly Segment[]): Box[] {
  const placed: Box[] = [];
  for (const line of lines) {
    const area = line.w * line.h;
    const costOf = (spot: Box): number => [...taken, ...placed].reduce((sum, box) => sum + shared(spot, box) / area, 0) * 100 + strokes.filter((stroke) => segmentHitsBox(stroke, spot)).length;
    const best = spotsOf(line).reduce<{ spot: Box; cost: number } | undefined>((so, spot) => {
      const cost = costOf(spot);
      return so && so.cost <= cost ? so : { spot, cost };
    }, undefined);
    if (best) placed.push(best.spot);
  }
  return placed;
}

const HEIGHT = 19;
const CHAR = 6.7;
const PAD = 7;
/** The drawing can be small on a phone, and its numbers are still read. */
const MOST = 1.7;

const TEXTS = `${SEL.zone} > text, ${SEL.lane} > text, ${SEL.card} text`;

/** The text of a line that says its time, as the drawing writes it. */
const TIMED = /^(.* · )?\S+ ms$/;

interface Written {
  box: Box;
  /** What goes before the time. */
  name: string;
}

/** The label that the drawing already gives to a line with its time: the new one goes over it, not beside it. */
function writtenOn(svg: SVGSVGElement, edge: number): Written | undefined {
  const label = svg.querySelector(`${labelSelector(edge)}[data-x]`);
  const texts = label ? [...label.querySelectorAll('text')] : [];
  const parts = texts.length === 1 ? TIMED.exec(texts[0]?.textContent ?? '') : null;
  return label && parts ? { box: seenBox(label), name: parts[1] ?? '' } : undefined;
}

function takenIn(svg: SVGSVGElement): Box[] {
  const boxes = [...svg.querySelectorAll(`${SEL.node}, ${SEL.label}[data-x]`)].map(seenBox);
  const texts = [...svg.querySelectorAll(TEXTS)].filter(hasBBox).map((el) => {
    const { x, y, width, height } = el.getBBox();
    return { x, y, w: width, h: height };
  });
  return [...boxes, ...texts];
}

const strokesIn = (svg: SVGSVGElement): Segment[] => [...svg.querySelectorAll(SEL.edge)].flatMap((g) => segmentsOf(edgePoints(svg, Number(g.getAttribute('data-index')))));

const LOOK = {
  decides: 'fill:color-mix(in srgb,var(--oak-brand) 20%,var(--oak-paper));stroke:var(--oak-brand)',
  other: 'fill:var(--oak-paper);stroke:var(--oak-steel)',
} as const;
const TEXT = 'font:700 11px "JetBrains Mono",Consolas,monospace;fill:var(--oak-navy);text-anchor:middle';

/** Centred over `box`, and never smaller than it. */
function over(box: Box, { w, h }: Size): Box {
  const size = { w: Math.max(w, box.w + 2), h: Math.max(h, box.h + 2) };
  return { x: box.x + (box.w - size.w) / 2, y: box.y + (box.h - size.h) / 2, ...size };
}

export function drawLabels(svg: SVGSVGElement, labels: readonly CallLabel[]): void {
  const layer = clearLayer(svg, 'times');
  const size = Math.min(MOST, Math.max(1, svgUnit(svg)));
  const sizeOf = (text: string): Size => ({ w: (text.length * CHAR + PAD * 2) * size, h: HEIGHT * size });
  const draw = ({ edge, text, decides }: CallLabel, box: Box): void => {
    const g = shape(layer, 'g', { 'data-time': edge, ...(decides ? { 'data-decides': '' } : {}), transform: `translate(${box.x} ${box.y}) scale(${size})` });
    shape(g, 'rect', { width: box.w / size, height: box.h / size, rx: 7, style: LOOK[decides ? 'decides' : 'other'] });
    shape(g, 'text', { x: box.w / size / 2, y: box.h / size / 2 + 3.9, style: TEXT }).textContent = text;
  };
  const taken = takenIn(svg);
  const loose: { label: CallLabel; line: Line }[] = [];
  for (const label of labels) {
    const points = edgePoints(svg, label.edge);
    if (points.length < 2) continue;
    const written = writtenOn(svg, label.edge);
    if (!written) {
      loose.push({ label, line: { points, ...sizeOf(label.text) } });
      continue;
    }
    const text = written.name + label.text;
    const box = over(written.box, sizeOf(text));
    taken.push(box);
    draw({ ...label, text }, box);
  }
  const spots = placeLabels(loose.map(({ line }) => line), taken, strokesIn(svg));
  loose.forEach(({ label }, i) => {
    const spot = spots[i];
    if (spot) draw(label, spot);
  });
}

/** Keeps the labels on the canvas while a trace is open. */
export const useCallLabels = (labels: readonly CallLabel[]): void => useOverDrawing('times', (svg) => drawLabels(svg, labels), JSON.stringify(labels));
