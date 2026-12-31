import { placeEdges, placeOf } from './drawn-edges';
import type { Motion } from '../../store/ui';
import { SVGNS } from './dom';
import { traitsOf } from './kinds';
import { NO_SELECTION, type Selection } from '../../store/selected';
import { CLS, SEL } from './svg-names';

type Focus = { kind: 'node'; ids: readonly string[] } | { kind: 'edge'; index: number } | { kind: 'several'; ids: readonly string[]; edges: readonly number[] };

const ON = 'oak-on';
const BOTH = 'oak-both';
const FOCUS = 'oak-focus';
const MARCH = CLS.march;
export const VISIBLE_PATH = `:scope > path:not(.${CLS.hit}):not(.${MARCH})`;

export function focusOf(sel: Selection): Focus | undefined {
  if (sel.kind === 'node' && sel.ids.length > 0) return { kind: 'node', ids: sel.ids };
  if (sel.kind === 'edge') return { kind: 'edge', index: sel.index };
  if (sel.kind === 'several' && sel.shapes.length + sel.zones.length === 0) return { kind: 'several', ids: sel.nodes, edges: sel.edges };
  return undefined;
}

const isMarching = (svg: SVGSVGElement): boolean => svg.classList.contains(FOCUS);

function nodeEl(svg: SVGSVGElement, id: string): Element | undefined {
  return [...svg.querySelectorAll(SEL.node)].find((el) => (el.getAttribute('data-id') ?? el.getAttribute('data-path')) === id);
}

function mark(el: Element | null | undefined): void {
  el?.classList.add(ON);
}

/** Dashes over the line, unless it has a movement of its own to show. */
function march(edge: Element): void {
  if (edge.hasAttribute('data-motion')) return;
  const line = edge.querySelector(VISIBLE_PATH);
  const d = line?.getAttribute('d');
  if (!d) return;
  const overlay = edge.ownerDocument.createElementNS(SVGNS, 'path');
  overlay.setAttribute('class', MARCH);
  overlay.setAttribute('d', d);
  edge.appendChild(overlay);
}

function focusEdge(svg: SVGSVGElement, edge: Element): void {
  mark(edge);
  if (edge.getAttribute('data-kind') === 'both') edge.classList.add(BOTH);
  march(edge);
  const index = placeOf(edge);
  if (index !== undefined) for (const label of svg.querySelectorAll(SEL.label)) if (placeOf(label) === index) mark(label);
  for (const id of [edge.getAttribute('data-from'), edge.getAttribute('data-to')]) if (id) mark(nodeEl(svg, id));
}

export function clearFocus(svg: SVGSVGElement): void {
  for (const el of svg.querySelectorAll(`.${MARCH}`)) el.remove();
  for (const el of svg.querySelectorAll(`.${ON}, .${BOTH}`)) el.classList.remove(ON, BOTH);
  svg.classList.remove(FOCUS);
}

/** Dims everything but the focused nodes, their edges and labels, and adds a marching overlay to each focused edge. */
export function applyFocus(svg: SVGSVGElement, focus: Focus | undefined): void {
  clearFocus(svg);
  if (!focus || !traitsOf(svg).hasLines) return;
  const { ids, edges } = focus.kind === 'edge' ? { ids: [], edges: [focus.index] } : { edges: [], ...focus };
  const nodes = new Set(ids);
  placeEdges(svg);
  const chosen = new Set(edges);
  const drawn = [...svg.querySelectorAll(SEL.edge)];
  const isChosen = (edge: Element): boolean => chosen.has(placeOf(edge) ?? -1);
  const found = ids.map((id) => nodeEl(svg, id)).filter((el): el is Element => el !== undefined);
  if (found.length === 0 && !drawn.some(isChosen)) return;
  for (const el of found) mark(el);
  for (const edge of drawn) {
    const from = edge.getAttribute('data-from');
    const to = edge.getAttribute('data-to');
    if (isChosen(edge) || (from && nodes.has(from)) || (to && nodes.has(to))) focusEdge(svg, edge);
  }
  svg.classList.add(FOCUS);
}

/** Puts the focus of the drawing on screen on the one that takes its place, before it is shown: dimmed there, the others would flash. */
export function carryFocus(from: SVGSVGElement | undefined, to: SVGSVGElement | undefined, sel: Selection): void {
  if (from && to && isMarching(from)) applyFocusFor(to, sel);
}

export const applyFocusFor = (svg: SVGSVGElement, sel: Selection = NO_SELECTION): void => applyFocus(svg, focusOf(sel));

/** The frame's root follows the panel's motion choice; `system` leaves it to the OS setting. */
export function syncMotionClass(doc: Document, motion: Motion): void {
  const root = doc.documentElement.classList;
  root.toggle('motion-full', motion === 'full');
  root.toggle('motion-reduced', motion === 'reduced');
}
