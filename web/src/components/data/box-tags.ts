import { Children, Fragment, isValidElement, useMemo, type ReactNode } from 'react';
import type { Box } from 'oak-format/engine/model/model.js';
import { shape, svgUnit } from '../canvas/dom';
import { useOverDrawing } from '../canvas/over-drawing';
import { clearLayer } from '../canvas/overlay';
import { seenBox } from '../canvas/turn';
import { Glyph } from '../ui/Glyph';
import { KIND_LOOK } from './KindIcon';
import type { DataKind, DataRow } from './kinds';
import { SEL } from '../canvas/svg-names';

/* A tag on each box that has data while they are open, in the layer of the editor over the drawing: never in the file nor in what is exported. */

interface BoxTag {
  box: string;
  kind: DataKind;
  /** The first datum of the box, and how many more it has. */
  name: string;
  more: number;
}

export function tagsOf(rows: readonly DataRow[]): BoxTag[] {
  const tags = new Map<string, BoxTag>();
  for (const { key, name, boxes } of rows) {
    for (const box of boxes) {
      const tag = tags.get(box);
      if (tag) tag.more++;
      else tags.set(box, { box, kind: key.kind, name, more: 0 });
    }
  }
  return [...tags.values()];
}

const HEIGHT = 20;
const ICON = 13;
const PAD = 6;
const GAP = 4;
const CHAR = 6.7;
const NAME_MAX = 22;
/** The start of a name that is worth its place, also when the tag is then wider than a small box. */
const NAME_LEAST = 5;
/** How much of its box a tag covers, at the foot of it. */
const LAP = 7;
/** From the side of its box: off its corner, and off the middle, where a box that is selected has its grips and its lines leave. */
const INSET = 12;
/** The drawing can be small on a phone, and its tags are still read. */
const MOST = 3.6;
/** Between two boxes that touch each other. */
const LEAST = 0.8;

/** Where a tag goes, its size, and the part of its name that there is room for. */
interface TagSpot {
  x: number;
  y: number;
  size: number;
  width: number;
  name: string;
}

const isInside = (a: Box, b: Box): boolean => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

/** At the foot of its box, off the boxes that are under it and beside it: it gets smaller, and then its name does, which is not much wider than its box. */
export function spotOf({ name, more }: Pick<BoxTag, 'name' | 'more'>, box: Box, others: readonly Box[], unit: number): TagSpot {
  const foot = box.y + box.h;
  let below = Infinity;
  const apart = others.filter((other) => other !== box && !isInside(other, box) && !isInside(box, other));
  for (const other of apart) if (other.y >= foot && other.x < box.x + box.w && other.x + other.w > box.x) below = Math.min(below, other.y - foot);
  const wanted = Math.min(MOST, Math.max(1, unit));
  // Close to the box under it, it goes up over the foot of a tall box before it gets smaller than the others.
  const lap = Math.max(LAP, Math.min((HEIGHT * wanted) / 2, box.h / 4));
  const tall = Math.min(wanted, (below + lap - 1) / HEIGHT);

  const y = Math.min(foot - LAP, foot + below - 1 - HEIGHT * tall);
  let left = -Infinity;
  let right = Infinity;
  for (const other of apart) {
    if (other.y >= y + HEIGHT * tall || other.y + other.h + (HEIGHT - LAP) * tall <= y) continue;
    if (other.x >= box.x + box.w) right = Math.min(right, (box.x + box.w + other.x) / 2 - 1);
    else if (other.x + other.w <= box.x) left = Math.max(left, (box.x + other.x + other.w) / 2 + 1);
  }

  const rest = more > 0 ? `+${more}`.length * CHAR + GAP : 0;
  const fixed = PAD * 2 + ICON + rest;
  const size = Math.max(LEAST, Math.min(tall, (right - left) / fixed));
  const letters = (wide: number): number => Math.floor((wide / size - fixed - GAP) / CHAR);
  const most = Math.min(NAME_MAX, letters(right - left), Math.max(Math.min(NAME_LEAST, letters(right - box.x + INSET * size)), letters(box.w)));
  const said = name.length <= most ? name : most < 3 ? '' : `${name.slice(0, most - 1)}…`;
  const width = fixed + (said === '' ? 0 : GAP + said.length * CHAR);
  const inset = Math.max(-INSET * size, Math.min(INSET * size, (box.w - width * size) / 2));
  return { x: Math.max(left, Math.min(box.x + inset, right - width * size)), y, size, width, name: said };
}

type Attributes = Readonly<Record<string, string | number>>;

/** The lines of an icon of the editor, for a drawing that React does not draw. */
function linesOf(node: ReactNode): { tag: string; attributes: Attributes }[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return [];
    const { type, props } = child;
    if (typeof type !== 'string') return type === Fragment ? linesOf(props.children) : [];
    const written = Object.entries(props).flatMap(([key, value]) => (typeof value === 'string' || typeof value === 'number' ? [[key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`), value] as const] : []));
    return [{ tag: type, attributes: Object.fromEntries(written) }];
  });
}

const icons = new Map<DataKind, ReturnType<typeof linesOf>>();
function iconOf(kind: DataKind): ReturnType<typeof linesOf> {
  const known = icons.get(kind);
  if (known) return known;
  const drawn: ReactNode = Glyph({ name: KIND_LOOK[kind].glyph });
  const made = isValidElement<{ children?: ReactNode }>(drawn) ? linesOf(drawn.props.children) : [];
  icons.set(kind, made);
  return made;
}

/** The boxes and the free shapes of the drawing by their id. A sequence draws each participant twice: the first one counts. */
function drawnBoxes(svg: SVGSVGElement): Map<string, Box> {
  const found = new Map<string, Box>();
  for (const el of svg.querySelectorAll(`:is(${SEL.node}, ${SEL.shape}, ${SEL.zone})[data-id][data-x]`)) {
    const id = el.getAttribute('data-id') ?? '';
    if (!found.has(id)) found.set(id, seenBox(el));
  }
  return found;
}

export function drawBoxTags(svg: SVGSVGElement, tags: readonly BoxTag[]): void {
  const layer = clearLayer(svg, 'data');
  if (tags.length === 0) return;
  const boxes = drawnBoxes(svg);
  const all = [...boxes.values()];
  const unit = svgUnit(svg);
  for (const tag of tags) {
    const box = boxes.get(tag.box);
    if (!box) continue;
    const { x, y, size, width, name } = spotOf(tag, box, all, unit);
    const g = shape(layer, 'g', { class: `box-tag of-${tag.kind}`, 'data-tag': tag.box, transform: `translate(${x} ${y}) scale(${size})` });
    shape(g, 'rect', { width, height: HEIGHT, rx: 7 });
    const icon = shape(g, 'g', { transform: `translate(${PAD} ${(HEIGHT - ICON) / 2}) scale(${ICON / 20})` });
    for (const { tag: line, attributes } of iconOf(tag.kind)) shape(icon, line, attributes);
    if (name !== '') shape(g, 'text', { x: PAD + ICON + GAP, y: HEIGHT / 2 + 3.9 }).textContent = name;
    if (tag.more > 0) shape(g, 'text', { x: width - PAD, y: HEIGHT / 2 + 3.9, class: 'more' }).textContent = `+${tag.more}`;
  }
}

/** Keeps the tags of these data on the canvas. */
export function useBoxTags(rows: readonly DataRow[]): void {
  const tags = useMemo(() => tagsOf(rows), [rows]);
  const said = useMemo(() => JSON.stringify(tags), [tags]);
  useOverDrawing('data', (svg) => drawBoxTags(svg, tags), said);
}
