import type { Point } from 'oak-format/engine/model/model.js';
import type { MotionBox } from 'oak-format/engine/motion/types.js';
import { SVGNS, shape, svgUnit } from '../canvas/dom';
import { useOverDrawing } from '../canvas/over-drawing';
import { clearLayer } from '../canvas/overlay';
import type { Round } from '../canvas/player/round';
import { refElements } from '../canvas/presence-layer';
import { seenBox } from '../canvas/turn';

/* The data of the open case on their boxes while nothing plays, as the engine draws them: never in the file nor in what is exported. */

export interface DataTag {
  on: string;
  /** The box as it was when the tag was made. */
  box: MotionBox;
  svg: string;
}

/** What the tags say when a step ends; without one, as the case starts. */
export function tagsAfter({ tags = [], contents = [], pieces = [], steps }: Round, step?: number): DataTag[] {
  const last = step === undefined ? undefined : steps[step];
  const endMs = last ? last.startMs + last.holdMs : 0;
  return tags.flatMap(({ piece, slot, svg }) => {
    const own = pieces.find(({ index }) => index === piece);
    if (!own || own.ref.in === 'edge') return [];
    const said = contents.find((content) => content.piece === piece && content.slot === slot)?.frames.filter(({ atMs }) => atMs < endMs).at(-1)?.content;
    return [{ on: own.ref.id, box: own.box, svg: said && 'svg' in said ? said.svg : svg }];
  });
}

/** The drawing can be small on a phone, and its data are still read; when it is even smaller they would cover all of it. */
const MOST = 3.6;
const sizeOn = (svg: SVGSVGElement): number => Math.min(MOST, Math.max(1, svgUnit(svg)));

/** Makes something bigger around a point that stays where it is. */
const grow = (el: Element, size: number, { x, y }: Point): void => el.setAttribute('transform', `translate(${x} ${y}) scale(${size}) translate(${-x} ${-y})`);

/** The middle of the upper edge of some tags: they grow down from there, off the name of their box. */
function hungFrom(tags: Element): Point {
  const boxes = [...tags.querySelectorAll('rect')].map((rect) => ['x', 'y', 'width'].map((key) => Number(rect.getAttribute(key))));
  const [left, right] = [Math.min(...boxes.map(([x = 0]) => x)), Math.max(...boxes.map(([x = 0, , width = 0]) => x + width))];
  return { x: (left + right) / 2, y: Math.min(...boxes.map(([, y = 0]) => y)) };
}

/** The same size for the tags of the drawing that plays over this one, and for the labels of its packets, which are counted from the middle of each packet. */
function growPlayed(svg: SVGSVGElement): void {
  const played = svg.parentElement?.querySelector(':scope > .oak-scene')?.shadowRoot;
  if (!played) return;
  const size = sizeOn(svg);
  for (const tags of played.querySelectorAll('.oak-tags')) grow(tags, size, hungFrom(tags));
  for (const label of played.querySelectorAll('.oak-trip-tag > .oak-tag')) grow(label, size, { x: 0, y: 0 });
}

export function drawTags(svg: SVGSVGElement, tags: readonly DataTag[]): void {
  const layer = clearLayer(svg, 'data');
  growPlayed(svg);
  const onBox = new Map<string, SVGElement>();
  for (const { on, box, svg: markup } of tags) {
    const [piece] = refElements(svg, on);
    if (!piece) continue;
    const now = seenBox(piece);
    const [dx, dy] = [now.x + now.w / 2 - box.x - box.width / 2, now.y + now.h - box.y - box.height];
    const read = new DOMParser().parseFromString(`<svg xmlns="${SVGNS}">${markup}</svg>`, 'image/svg+xml').documentElement;
    const own = onBox.get(on) ?? shape(shape(layer, 'g', { transform: `translate(${dx} ${dy})` }), 'g', {});
    onBox.set(on, own);
    shape(own, 'g', { 'data-tag': on }).append(...[...read.children].map((el) => svg.ownerDocument.importNode(el, true)));
  }
  for (const own of onBox.values()) grow(own, sizeOn(svg), hungFrom(own));
}

const NO_TAGS: readonly DataTag[] = [];

export function useDataTags(round: Round | undefined, step: number | undefined): void {
  const tags = round ? tagsAfter(round, step) : NO_TAGS;
  useOverDrawing('data', (svg) => drawTags(svg, tags), JSON.stringify(tags));
}
