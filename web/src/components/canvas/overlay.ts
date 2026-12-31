import type { Box, Point, SelectionParts } from 'oak-format/engine/model/model.js';
import { boxAt, groupOf, outline, shape, SVGNS, svgUnit, type GroupClass } from './dom';
import { traitsOf } from './kinds';
import { placeEdges } from './drawn-edges';
import { edgeLine } from './edge-geometry';
import { drawShapeSelection, hasResizeGrip, joinGroup, joinsFrom, shapeGroups } from './shape-dom';
import { isTooSmallToJoin } from './ports';
import { traceOutline } from './trace';
import { bodyOf } from './drawn-turn';
import { sidePoints } from './turn';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';
import { useCanvas } from '../../store/canvas';
import type { Selection } from '../../store/selected';
import { CLS, edgeSelector, labelSelector, SEL } from './svg-names';

export type LayerName = 'diff' | 'drop' | 'peers' | 'gestures' | 'guides' | 'locks' | 'times' | 'sel' | 'data' | 'review' | 'handles' | 'wire' | 'pins' | 'cursors';

const LAYERS: LayerName[] = ['diff', 'drop', 'peers', 'gestures', 'guides', 'locks', 'times', 'sel', 'data', 'review', 'handles', 'wire', 'pins', 'cursors'];

function root(svg: SVGSVGElement): SVGGElement {
  let ov = svg.querySelector<SVGGElement>(`:scope > ${SEL.overlay}`);
  if (!ov) {
    ov = svg.ownerDocument.createElementNS(SVGNS, 'g');
    ov.setAttribute('class', CLS.overlay);
    for (const name of LAYERS) {
      const g = svg.ownerDocument.createElementNS(SVGNS, 'g');
      g.setAttribute('class', `ov-${name}`);
      ov.appendChild(g);
    }
  }
  if (ov !== svg.lastElementChild) svg.appendChild(ov);
  return ov;
}

export function layer(svg: SVGSVGElement, name: LayerName): SVGGElement {
  const found = root(svg).querySelector<SVGGElement>(`:scope > .ov-${name}`);
  if (!found) throw new Error(canvasTexts().panel.missingLayer(name));
  return found;
}

export function clearLayer(svg: SVGSVGElement, name: LayerName): SVGGElement {
  const l = layer(svg, name);
  l.replaceChildren();
  return l;
}

export function rescaleOverlay(svg: SVGSVGElement): void {
  root(svg).style.setProperty('--u', String(svgUnit(svg)));
}

function traceAll(svg: SVGSVGElement, l: SVGGElement, cls: GroupClass, ids: readonly string[], look: string): void {
  for (const id of ids) {
    const g = groupOf(svg, cls, id);
    if (g) traceOutline(l, svg, g, look);
  }
}

function drawBoxes(svg: SVGSVGElement, l: SVGGElement, { nodes, shapes, zones }: SelectionParts): void {
  traceAll(svg, l, CLS.zone, zones, 'sel box');
  traceAll(svg, l, CLS.node, nodes, 'sel');
  for (const g of shapeGroups(svg)) if (shapes.includes(g.getAttribute('data-id') ?? '')) traceOutline(l, svg, g, 'sel');
}

export function drawSelection(svg: SVGSVGElement, sel: Selection): void {
  placeEdges(svg);
  const l = clearLayer(svg, 'sel');
  l.removeAttribute('transform');
  for (const g of svg.querySelectorAll(`.${CLS.selected}`)) g.classList.remove(CLS.selected);
  rescaleOverlay(svg);
  const u = svgUnit(svg);
  switch (sel.kind) {
    case 'none':
      return;
    case 'edge':
      for (const g of svg.querySelectorAll(`${edgeSelector(sel.index)}, ${labelSelector(sel.index)}`)) g.classList.add(CLS.selected);
      return;
    case 'node':
      return traceAll(svg, l, CLS.node, sel.ids, 'sel');
    case 'mixed':
      return drawBoxes(svg, l, sel);
    case 'several':
      for (const index of sel.edges) {
        const d = edgeLine(svg, index)?.getAttribute('d');
        if (d) shape(l, 'path', { d, class: 'sel-line' });
      }
      return drawBoxes(svg, l, sel);
    case 'shape':
      return drawShapeSelection(svg, l, sel.ids, u);
    case 'zone':
    case 'lane': {
      const g = groupOf(svg, sel.kind === 'zone' ? CLS.zone : CLS.lane, sel.id);
      if (g) traceOutline(l, svg, g, 'sel box');
    }
  }
}

export function drawHandles(svg: SVGSVGElement, id: string | undefined): void {
  const l = clearLayer(svg, 'handles');
  if (id === undefined || !joinsFrom(svg, id) || hasResizeGrip(svg, id)) return;
  const g = joinGroup(svg, id);
  const body = g && bodyOf(g);
  if (!body || isTooSmallToJoin(body, svgUnit(svg))) return;
  for (const { x, y } of Object.values(sidePoints(body))) shape(l, 'circle', { cx: x, cy: y, class: 'hdl', 'data-id': id });
}

/** What `drawDrop` left in its layer, for a move that stays over the same place: tracing measures the drawing. */
const dropped = new WeakMap<SVGGElement, { g: Element | null; zoom: number | undefined; marks: readonly Element[] }>();

export function drawDrop(svg: SVGSVGElement, p: Point | undefined, cls: GroupClass | undefined, skip?: ReadonlySet<string>): void {
  const id = p && cls ? boxAt(svg, cls, p, skip) : undefined;
  const g = id === undefined || !cls ? null : groupOf(svg, cls, id);
  const { zoom } = useCanvas.getState();
  const l = layer(svg, 'drop');
  const shown = dropped.get(l);
  if (shown?.g === g && shown.zoom === zoom && l.childElementCount === shown.marks.length && shown.marks.every((mark, i) => l.children[i] === mark)) return;
  l.replaceChildren();
  if (g) traceOutline(l, svg, g, 'drop');
  dropped.set(l, { g, zoom, marks: [...l.children] });
}

/** Where a new element would stay; none when it goes where its content says. */
export function drawGhost(svg: SVGSVGElement, b: Box | undefined): void {
  const l = layer(svg, 'drop');
  if (b && traitsOf(svg).isPlaced) outline(l, b, 0, 'ghost');
}

export function drawTarget(svg: SVGSVGElement, id: string | undefined): void {
  const l = clearLayer(svg, 'drop');
  const g = id === undefined ? undefined : (joinGroup(svg, id) ?? groupOf(svg, CLS.node, id));
  if (g) traceOutline(l, svg, g, 'tgt');
}

const INSERT_STYLE = 'stroke:var(--oak-brand);stroke-width:calc(var(--u)*3px);stroke-linecap:round';

/** Insertion marker of reorder gestures: where the dragged element would land. */
export function drawInsert(svg: SVGSVGElement, at: { x1: number; y1: number; x2: number; y2: number } | undefined): void {
  const l = clearLayer(svg, 'guides');
  if (at) shape(l, 'line', { ...at, style: INSERT_STYLE });
}

export function drawWire(svg: SVGSVGElement, from: Point, to: Point): void {
  shape(clearLayer(svg, 'wire'), 'path', { d: `M${from.x} ${from.y}L${to.x} ${to.y}`, class: 'wire' });
}

export function clearTransient(svg: SVGSVGElement): void {
  for (const name of ['guides', 'wire', 'drop'] as const) clearLayer(svg, name);
}
