import { create } from 'zustand';
import { diffDocs, isDiffable, withDefinitions, type DiffBoxes, type DiffItem, type DocDiff } from '../../../../src/model/diff.ts';
import { sameJson } from '../../../../src/model/list-pairs.ts';
import { isFree, overlaps, type Obstacles } from 'oak-format/engine/model/edit/placement.js';
import { resolveLook, resolvedView, type ResolvedDoc } from 'oak-format/engine/model/look/resolve.js';
import type { Box, JsonObject, Point } from 'oak-format/engine/model/model.js';
import { graphKind } from 'oak-format/engine/model/ops.js';
import { boxesFromSvg } from 'oak-format/engine/render/boxes.js';
import { DrawingError } from '../../drawing/client';
import { drawing } from '../../drawing/index';
import { currentFileDoc, currentResolved, setComparing, useDoc } from '../../store/doc';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { seenNodeBoxes } from './boxes';
import { boxOf, groupOf, groups, inBox, outline, readBoxes, shape, svgUnit, toSvgPoint } from './dom';
import { edgeSegments } from './edge-geometry';
import { clearLayer, layer } from './overlay';
import { activeCanvas } from './registry';
import { shapeEl, shapeGroups } from './shape-dom';
import { seen, seenBox, turnedLayer, turnedOf, type Turned } from './turn';

const EMPTY: DocDiff = { items: [], added: 0, removed: 0, changed: 0 };
const STATUS_CLASS = { added: 'df-add', removed: 'df-del', changed: 'df-chg' } as const;

export interface Comparison {
  name: string;
  /** The version's diagram for the page on screen, with the look it is drawn with. */
  before: ResolvedDoc;
  /** The whole version, as it is written; a change that nobody applied yet has none. */
  content?: JsonObject;
  /** The other side, when it is not the open diagram: a change that nobody applied yet. The canvas draws one side at a time. */
  after?: ResolvedDoc;
  /** Both sides are graph diagrams of the same kind: the differences are drawn on the canvas. */
  drawn: boolean;
  diff: DocDiff;
  /** What to say instead when the differences cannot be drawn. */
  fallback: string;
}

interface VersionDiffState {
  comparison: Comparison | undefined;
  focus: string | undefined;
}

export const useVersionDiff = create<VersionDiffState>()(() => ({ comparison: undefined, focus: undefined }));

/** The version rendered, where removed elements had their boxes and edges. */
let beforeSvg: SVGSVGElement | undefined;
let unwatch: (() => void) | undefined;
let ticket = 0;
/** The next time that everything is marked, the view takes in what goes away too. */
let isToFit = false;

const pageOf = (content: JsonObject): ResolvedDoc => resolvedView(content, useDoc.getState().page) ?? resolveLook(content);

const allBoxes = (svg: SVGSVGElement | undefined): Record<string, Box> => {
  const { nodes, groups } = readBoxes(svg);
  return { ...groups, ...nodes };
};

function containerGroup(svg: SVGSVGElement, id: string): SVGGElement | null {
  return groupOf(svg, 'oak-zone', id) ?? groupOf(svg, 'oak-lane', id);
}

function groupFor(svg: SVGSVGElement, { id, target }: DiffItem): SVGGElement | null | undefined {
  if (id === undefined) return undefined;
  if (target === 'shape') return shapeEl(svg, id);
  return target === 'node' ? groupOf(svg, 'oak-node', id) : containerGroup(svg, id);
}

function edgePath(svg: SVGSVGElement, index: number | undefined): string | undefined {
  if (index === undefined) return undefined;
  return svg.querySelector(`g.oak-edge[data-index="${index}"] path:not(.oak-hit)`)?.getAttribute('d') ?? undefined;
}

/** Room between a removed element's box and its name when the name goes outside it. */
const LABEL_GAP = 10;
/** Rough size of one letter and of the line of a removed element's name, at zoom 1. */
const CHAR_W = 7;
const LINE_H = 14;
/** Room the name keeps from the elements and lines on the canvas. */
const LABEL_CLEAR = 4;
/** How far the cut-out around an element on the canvas reaches past its box. */
const CUT_PAD = 2;
const FAR = 1e6;
let maskSeq = 0;

/**
 * The group removed elements are drawn in. Its mask cuts out every element now on the canvas, so a removed outline or
 * edge that crosses one shows behind it instead of over it.
 */
function behindCurrent(l: SVGGElement, current: readonly Turned[], u: number): SVGElement {
  const id = `df-mask-${++maskSeq}`;
  const region = { x: -FAR, y: -FAR, width: 2 * FAR, height: 2 * FAR };
  const mask = shape(l, 'mask', { id, maskUnits: 'userSpaceOnUse', ...region });
  shape(mask, 'rect', { ...region, fill: '#fff' });
  for (const b of current) outline(turnedLayer(mask, b), b, CUT_PAD * u, 'df-cut').setAttribute('fill', '#000');
  return shape(l, 'g', { class: 'df-ghosts', mask: `url(#${id})` });
}

/** Room between the removed elements and the legend moved below them, on screen. */
const LEGEND_GAP = 12;

/** The page header (title and its rule line) and the legend: HTML parts of the sheet around the drawing. */
interface SheetParts {
  sheet: HTMLElement;
  header: HTMLElement | null;
  legend: HTMLElement | null;
}

function sheetParts(svg: SVGSVGElement): SheetParts | undefined {
  const sheet = svg.closest<HTMLElement>('.oak-sheet');
  return sheet ? { sheet, header: sheet.querySelector(':scope > .page-header'), legend: sheet.querySelector(':scope > .legend') } : undefined;
}

/** Where an HTML element of the sheet is, in the drawing's units; undefined when it takes no room. */
function partBox(svg: SVGSVGElement, el: Element): Box | undefined {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return undefined;
  const a = toSvgPoint(svg, r.left, r.top);
  const b = toSvgPoint(svg, r.right, r.bottom);
  return a && b ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) } : undefined;
}

const defined = <T>(v: T | undefined): v is T => v !== undefined;

const legendChips = (svg: SVGSVGElement, legend: HTMLElement): Box[] => [...legend.children].map((c) => partBox(svg, c)).filter(defined);

function union(boxes: readonly Box[]): Box | undefined {
  if (boxes.length === 0) return undefined;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** The legend goes back to its place in the sheet. */
function resetLegend(svg: SVGSVGElement): void {
  sheetParts(svg)?.legend?.style.removeProperty('margin-top');
}

/** A legend on a removed element moves down, below every removed element in its way. */
function keepLegendOff(svg: SVGSVGElement, ghosts: readonly Box[], u: number): void {
  const parts = sheetParts(svg);
  const legend = parts?.legend;
  const chips = legend && union(legendChips(svg, legend));
  if (!parts || !legend || !chips || !ghosts.some((g) => overlaps(g, chips))) return;
  const below = ghosts.filter((g) => g.x < chips.x + chips.w && chips.x < g.x + g.w);
  const bottom = Math.max(...below.map((g) => g.y + g.h));
  const sheetWidth = parts.sheet.getBoundingClientRect().width;
  const zoom = parts.sheet.offsetWidth > 0 && sheetWidth > 0 ? sheetWidth / parts.sheet.offsetWidth : 1;
  const shift = ((bottom - chips.y) / u + LEGEND_GAP) / zoom;
  legend.style.marginTop = `${(parseFloat(getComputedStyle(legend).marginTop) || 0) + shift}px`;
}

/** What is on the canvas now that can be where a removed element was. */
interface Standing {
  nodes: readonly Box[];
  shapes: readonly Box[];
  containers: readonly Box[];
}

const standingOn = (svg: SVGSVGElement): Standing => ({
  nodes: Object.values(seenNodeBoxes(svg)),
  shapes: shapeGroups(svg).map(seenBox),
  containers: [...groups(svg, 'oak-zone'), ...groups(svg, 'oak-lane')].map(seenBox),
});

/** What is on the canvas now: its nodes, and everything a removed element's name must keep off. */
interface Scene {
  bodies: readonly Turned[];
  obstacles: Obstacles;
}

function sceneOf(svg: SVGSVGElement, { nodes }: Standing): Scene {
  const edgeLabels = [...svg.querySelectorAll('g.oak-elabel')].map(boxOf);
  const parts = sheetParts(svg);
  const header = parts?.header ? partBox(svg, parts.header) : undefined;
  const legend = parts?.legend ? legendChips(svg, parts.legend) : [];
  const around = [...(header ? [header] : []), ...legend];
  return { bodies: groups(svg, 'oak-node').map(turnedOf), obstacles: { boxes: [...nodes, ...edgeLabels, ...around], segments: edgeSegments(svg) } };
}

type Side = 'below' | 'above' | 'right' | 'left';
const LABEL_SIDES: readonly Side[] = ['below', 'above', 'right', 'left'];

/** Center of a name of `w`×`h` placed on `side` of `box` grown by `out`. */
function labelCenter(box: Box, out: number, w: number, h: number, side: Side): { x: number; y: number } {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  switch (side) {
    case 'below':
      return { x: cx, y: box.y + box.h + out + h / 2 };
    case 'above':
      return { x: cx, y: box.y - out - h / 2 };
    case 'right':
      return { x: box.x + box.w + out + w / 2, y: cy };
    case 'left':
      return { x: box.x - out - w / 2, y: cy };
  }
}

const nameSize = (label: string, u: number): { w: number; h: number } => ({ w: label.length * CHAR_W * u, h: LINE_H * u });

const nameFree = (c: Point, w: number, h: number, u: number, obstacles: Obstacles): boolean =>
  isFree({ x: c.x - w / 2, y: c.y - h / 2, w, h }, obstacles, LABEL_CLEAR * u);

/** Where the name of a removed element goes when its place is taken: the first side where it crosses no element and no line. */
function outsideLabel(box: Box, pad: number, label: string, u: number, obstacles: Obstacles): Point {
  const { w, h } = nameSize(label, u);
  const out = pad + LABEL_GAP * u;
  const spots = LABEL_SIDES.map((side) => labelCenter(box, out, w, h, side));
  return spots.find((c) => nameFree(c, w, h, u, obstacles)) ?? labelCenter(box, out, w, h, 'below');
}

/** The name stays in the middle of the removed element unless an element, a line or an edge label now crosses it there. */
function insideLabel(box: Box, label: string, u: number, obstacles: Obstacles): Point | undefined {
  const { w, h } = nameSize(label, u);
  const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  return nameFree(c, w, h, u, obstacles) ? c : undefined;
}

/** An outline around `box`, `pad` away from it. */
interface Outlined {
  box: Turned;
  pad: number;
}

/** The box of an element (not an edge) in the drawing it is marked on, and how far its outline reaches past it. */
function elementBox(from: SVGSVGElement, item: DiffItem, u: number): Outlined | undefined {
  const g = item.target === 'edge' ? undefined : groupFor(from, item);
  return g ? { box: turnedOf(g), pad: (item.target === 'zone' ? 3 : 5) * u } : undefined;
}

const grown = ({ box, pad }: Outlined): Box => seen({ ...box, x: box.x - pad, y: box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad });

/** How far an element of now hides the outline of a removed one: itself and its own mark. */
const HIDES_PAD = 8;
/** The outline of a removed element whose place is taken: outside the mark of what took it. */
const AROUND_PAD = 11;
/** From this share of its outline on, a removed element would not be seen where it was. */
const HIDDEN_SHARE = 0.4;
/** What is this many times bigger holds other things, and does not take the place of one. */
const HOLDS_TIMES = 4;
const SAMPLES_PER_SIDE = 10;

const outlinePoints = ({ x, y, w, h }: Box): Point[] =>
  Array.from({ length: SAMPLES_PER_SIDE }, (_, i) => (i + 0.5) / SAMPLES_PER_SIDE).flatMap((at) => [
    { x: x + w * at, y },
    { x: x + w * at, y: y + h },
    { x, y: y + h * at },
    { x: x + w, y: y + h * at },
  ]);

type Presence = 'free' | 'under' | 'taken';

/** Where a removed element is drawn, and what is there now. */
interface Ghost extends Outlined {
  presence: Presence;
}

/**
 * A removed element is drawn where it was, as a dashed outline behind what is on the canvas now, and fainter when an
 * element covers part of it. When others took its place it could not be seen: the outline goes around them.
 */
function ghostOf(was: Outlined, target: DiffItem['target'], { nodes, shapes, containers }: Standing, u: number): Ghost {
  const box = seen(was.box);
  const isOfItsSize = ({ w, h }: Box): boolean => w * h <= HOLDS_TIMES * box.w * box.h;
  const near = (target === 'zone' ? containers.filter(isOfItsSize) : [...nodes, ...shapes.filter(isOfItsSize)]).filter((b) => overlaps(b, box));
  const points = outlinePoints(grown(was));
  const hides = near.map((b) => grown({ box: b, pad: HIDES_PAD * u }));
  const hidden = points.filter((point) => hides.some((b) => inBox(point, b))).length / points.length;
  if (hidden >= HIDDEN_SHARE) return { box: union([box, ...near]) ?? box, pad: AROUND_PAD * u, presence: 'taken' };
  return { ...was, presence: near.length > 0 ? 'under' : 'free' };
}

/** The removed elements by the key of their difference. */
function ghostsOf(diff: DocDiff, standing: Standing, u: number): Map<string, Ghost> {
  const from = beforeSvg;
  const gone = from ? diff.items.filter((item) => item.status === 'removed') : [];
  return new Map(
    gone.flatMap((item) => {
      const was = from && elementBox(from, item, u);
      return was ? [[item.key, ghostOf(was, item.target, standing, u)] as const] : [];
    }),
  );
}

const outlineOf = (into: Element, { box, pad }: Outlined, cls: string, key: string): void => outline(turnedLayer(into, box), box, pad, cls).setAttribute('data-key', key);

/** When anything now crosses its name, the name goes outside it, where it crosses no element, no line and no edge label. */
function drawGhost(l: SVGGElement, behind: SVGElement, { key, label }: DiffItem, ghost: Ghost, u: number, { obstacles }: Scene): void {
  const cls = `df ${STATUS_CLASS.removed}`;
  outlineOf(behind, ghost, ghost.presence === 'under' ? `${cls} df-under` : cls, key);
  const box = seen(ghost.box);
  const inside = ghost.presence === 'free' ? insideLabel(box, label, u, obstacles) : undefined;
  const at = inside ?? outsideLabel(box, ghost.pad, label, u, obstacles);
  shape(l, 'text', { ...at, class: inside ? 'df-txt' : 'df-txt df-txt-out' }).textContent = label;
}

/** A line that goes away and is where a new one is now goes over it: its dashes let the two be seen. */
function markEdge(l: SVGGElement, behind: SVGElement, svg: SVGSVGElement, { status, key, before, after }: DiffItem): void {
  const isGone = status === 'removed';
  const from = isGone ? beforeSvg : svg;
  const d = from && edgePath(from, isGone ? before : after);
  if (!d) return;
  const isRepeated = [...l.querySelectorAll('path.df-e')].some((line) => line.getAttribute('d') === d);
  shape(isGone && !isRepeated ? behind : l, 'path', { d, class: `df ${STATUS_CLASS[status]} df-e`, 'data-key': key });
}

/** False while the canvas still has the drawing before the last one, as when another page loads. */
function isLastDrawing(svg: SVGSVGElement): boolean {
  const { html } = usePreview.getState();
  return html === undefined || sameJson(boxesFromSvg(html).nodes, readBoxes(svg).nodes);
}

/** While the view moves, the canvas measures where it is and not where it goes: a second move waits for the first one. */
async function fitWhenStill(svg: SVGSVGElement, box: Box): Promise<void> {
  // After the canvas ends with this render, which can move the view too.
  await Promise.resolve();
  const { body } = svg.ownerDocument;
  if (typeof body.getAnimations === 'function') await Promise.allSettled(body.getAnimations().map(({ finished }) => finished));
  if (useVersionDiff.getState().comparison?.after && usePreview.getState().isInstead) activeCanvas()?.fitBox?.(box);
}

/**
 * Recomputes the differences against the diagram on screen and draws them on the canvas: called after every render
 * while comparing, so remote edits show up too.
 */
export function paintVersionDiff(svg: SVGSVGElement): void {
  const l = clearLayer(svg, 'diff');
  resetLegend(svg);
  const { comparison, focus } = useVersionDiff.getState();
  const now = comparison?.after ?? currentResolved();
  if (!comparison?.drawn || !now) return;
  if (comparison.after && !usePreview.getState().isInstead) return;
  const diff = diffWithNow(comparison, now, { before: allBoxes(beforeSvg), after: allBoxes(svg) });
  if (JSON.stringify(diff) !== JSON.stringify(comparison.diff)) useVersionDiff.setState({ comparison: { ...comparison, diff } });
  const u = svgUnit(svg);
  const standing = standingOn(svg);
  const ghosts = ghostsOf(diff, standing, u);
  const gone = [...ghosts.values()].map(grown);
  keepLegendOff(svg, gone, u);
  const scene = sceneOf(svg, standing);
  if (isToFit && comparison.after && (beforeSvg || diff.removed === 0) && isLastDrawing(svg)) {
    isToFit = false;
    const all = union([...standing.nodes, ...standing.shapes, ...gone]);
    if (all) void fitWhenStill(svg, all);
  }
  const behind = diff.removed > 0 ? behindCurrent(l, scene.bodies, u) : l;
  for (const item of diff.items) {
    const ghost = ghosts.get(item.key);
    if (item.target === 'edge') markEdge(l, behind, svg, item);
    else if (ghost) drawGhost(l, behind, item, ghost, u, scene);
    else if (item.status !== 'removed') {
      const now = elementBox(svg, item, u);
      if (now) outlineOf(l, now, `df ${STATUS_CLASS[item.status]}`, item.key);
    }
  }
  if (focus) l.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.classList.add('df-focus');
}

function diffWithNow({ before, content }: Pick<Comparison, 'before' | 'content'>, now: ResolvedDoc, boxes?: DiffBoxes): DocDiff {
  const file = currentFileDoc();
  const diff = diffDocs(before, now, boxes);
  return file && content ? withDefinitions(diff, content, file) : diff;
}

function repaint(): void {
  const svg = activeCanvas()?.svg();
  if (svg) paintVersionDiff(svg);
}

/** Lets the canvas notice explain that the drawing worker must be reloaded or is not supported. */
function reportWorkerError(err: unknown): boolean {
  if (err instanceof DrawingError && (err.reason === 'missing' || err.reason === 'unsupported')) {
    usePreview.setState({ error: err.message, errorReason: err.reason, diagnostics: [] });
    return true;
  }
  return false;
}

/** Starts comparing the diagram on screen with a saved version: the diagram stays read-only until the comparison ends. */
export function startComparison(name: string, content: JsonObject, fallback: string): void {
  stopComparison();
  const before = pageOf(content);
  const now = currentResolved();
  const drawn = !!now && isDiffable(before) && isDiffable(now);
  const { file, page } = useDoc.getState();
  begin({ name, before, content, drawn, diff: now ? diffWithNow({ before, content }, now) : EMPTY, fallback });
  unwatch = useDoc.subscribe((s) => {
    if (s.file !== file || s.page !== page) stopComparison();
  });
}

/** The two sides of a change that nobody applied yet; without one of them, the page is new or goes away. */
export interface Sides {
  before: ResolvedDoc | undefined;
  after: ResolvedDoc | undefined;
}

const NO_PAGE = resolveLook({});

/**
 * Compares the open diagram with what a change would leave, which who calls draws on the canvas. Called again with other
 * sides, because someone changed the document, the comparison goes on with them. `isMoved`: the view has to go to them.
 */
export function compareSides(sides: Sides, isMoved = false): void {
  const { before = NO_PAGE, after = NO_PAGE } = sides;
  const old = useVersionDiff.getState().comparison;
  if (old && !old.after) stopComparison();
  const kind = graphKind(before);
  isToFit ||= isMoved;
  begin({ name: '', before, after, drawn: kind !== undefined && graphKind(after) === kind, diff: diffDocs(before, after), fallback: '' });
}

/** Shows a comparison, and draws the side of before apart: it says where the removed elements were. */
function begin(comparison: Comparison): void {
  const { before, drawn } = comparison;
  const old = useVersionDiff.getState().comparison;
  const isSameBefore = old?.drawn === true && JSON.stringify(old.before) === JSON.stringify(before);
  useSelection.getState().clear();
  setComparing(true);
  useVersionDiff.setState((s) => ({ comparison, focus: old && comparison.diff.items.some(({ key }) => key === s.focus) ? s.focus : undefined }));
  repaint();
  if (!drawn || isSameBefore) return;
  const mine = ++ticket;
  drawing.preview('version.json', JSON.stringify(before), undefined, undefined, 'thumbnail').then(
    (out) => {
      if (mine !== ticket) return;
      beforeSvg = new DOMParser().parseFromString(out.html, 'text/html').querySelector<SVGSVGElement>('svg[data-oak]') ?? undefined;
      repaint();
    },
    (err: unknown) => {
      if (mine !== ticket) return;
      if (reportWorkerError(err)) return;
      const comparison = useVersionDiff.getState().comparison;
      if (!comparison) return;
      useVersionDiff.setState({ comparison: { ...comparison, drawn: false } });
      repaint();
    },
  );
}

/** Ends the comparison: the diagram gets back the access the session has now. */
export function stopComparison(): void {
  ticket++;
  unwatch?.();
  unwatch = undefined;
  beforeSvg = undefined;
  isToFit = false;
  if (!useVersionDiff.getState().comparison) return;
  useVersionDiff.setState({ comparison: undefined, focus: undefined });
  setComparing(false);
  const svg = activeCanvas()?.svg();
  if (!svg) return;
  clearLayer(svg, 'diff');
  resetLegend(svg);
}

/** Brings one difference into view and highlights it. */
export function focusDifference(key: string): void {
  useVersionDiff.setState({ focus: key });
  const canvas = activeCanvas();
  const svg = canvas?.svg();
  if (!canvas || !svg) return;
  paintVersionDiff(svg);
  const el = layer(svg, 'diff').querySelector<SVGGraphicsElement>(`[data-key="${CSS.escape(key)}"]`);
  if (!el) return;
  const { x, y, width, height } = el.getBBox();
  canvas.reveal({ x, y, w: width, h: height });
}
