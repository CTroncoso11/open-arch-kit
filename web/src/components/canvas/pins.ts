import type { CommentView } from 'oak-format/engine/model/comments.js';
import type { Point } from 'oak-format/engine/model/model.js';
import { SVGNS } from './dom';
import { toPage, turnedOf, type Turned } from './turn';
import { clearLayer } from './overlay';
import { CLS } from './svg-names';

interface PinFilter {
  unresolvedOnly: boolean;
  focus: string | undefined;
}

const anchorEl = (svg: SVGSVGElement, id: string): Element | undefined =>
  [...svg.querySelectorAll(`[data-id="${CSS.escape(id)}"][data-x]`)].find((el) => !el.closest(`.${CLS.overlay}`));

/** The top-right corner of an element, where its small marks sit. */
export const cornerOf = (b: Turned): Point => toPage({ x: b.x + b.w, y: b.y }, b);

/** Where a pin sits: the top-right corner of the element it points at, turned with it, else its own x, y (file coordinates). */
export function anchorOf(svg: SVGSVGElement, c: Pick<CommentView, 'x' | 'y' | 'on'>): Point {
  const el = c.on === undefined ? undefined : anchorEl(svg, c.on);
  return el ? cornerOf(turnedOf(el)) : { x: c.x, y: c.y };
}

export const pinsOn = (svg: SVGSVGElement, ids: readonly string[]): SVGGElement[] =>
  [...svg.querySelectorAll<SVGGElement>('.ov-pins g.pin[data-on]')].filter((g) => ids.includes(g.getAttribute('data-on') ?? ''));

/** Numbered comment bubbles in the canvas overlay (never in the diagram itself); resolved ones only when the filter shows them. */
export function drawPins(svg: SVGSVGElement, comments: readonly CommentView[], filter: PinFilter): void {
  const l = clearLayer(svg, 'pins');
  const doc = svg.ownerDocument;
  for (const c of comments) {
    if (filter.unresolvedOnly && c.resolved && c.id !== filter.focus) continue;
    const at = anchorOf(svg, c);
    const g = doc.createElementNS(SVGNS, 'g');
    g.setAttribute('class', ['pin', c.resolved ? 'done' : '', c.id === filter.focus ? 'focus' : ''].filter(Boolean).join(' '));
    g.setAttribute('data-comment', c.id);
    if (c.on !== undefined) g.setAttribute('data-on', c.on);
    g.setAttribute('transform', `translate(${at.x} ${at.y})`);
    const title = doc.createElementNS(SVGNS, 'title');
    title.textContent = `${c.by ? `${c.by}: ` : ''}${c.text}`;
    const bubble = doc.createElementNS(SVGNS, 'circle');
    bubble.setAttribute('class', 'pin-b');
    const label = doc.createElementNS(SVGNS, 'text');
    label.setAttribute('class', 'pin-n');
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('dominant-baseline', 'central');
    label.textContent = String(c.n);
    g.append(title, bubble, label);
    l.appendChild(g);
  }
}
