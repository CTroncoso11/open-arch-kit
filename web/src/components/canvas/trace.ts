import type { Box } from 'oak-format/engine/model/model.js';
import { boxOf, hasBBox, outline, SVGNS } from './dom';
import { dressOf, turnedLayer, turnedOf } from './turn';
import { CLS } from './svg-names';

const BODY_SELECTOR = 'rect,path,polygon,ellipse,circle';
const GEOMETRY = ['x', 'y', 'width', 'height', 'rx', 'ry', 'd', 'points', 'cx', 'cy', 'r'] as const;
const IGNORED = `defs,marker,clipPath,mask,pattern,symbol,.${CLS.cast},.${CLS.overlay},.${CLS.bodyMark}`;
const FALLBACK_RX = 3;

const attr = (el: Element, name: string): number => Number(el.getAttribute(name) ?? 0);

function localBox(el: Element): Box | undefined {
  switch (el.localName) {
    case 'rect':
      return { x: attr(el, 'x'), y: attr(el, 'y'), w: attr(el, 'width'), h: attr(el, 'height') };
    case 'ellipse':
      return { x: attr(el, 'cx') - attr(el, 'rx'), y: attr(el, 'cy') - attr(el, 'ry'), w: attr(el, 'rx') * 2, h: attr(el, 'ry') * 2 };
    case 'circle':
      return { x: attr(el, 'cx') - attr(el, 'r'), y: attr(el, 'cy') - attr(el, 'r'), w: attr(el, 'r') * 2, h: attr(el, 'r') * 2 };
  }
  if (!hasBBox(el)) return undefined;
  const b = el.getBBox();
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

const SHADOW_LAYER = ':scope > [class^="oak-shadow-"]';
/** The layer of a faded element, around its shadow and its turn. */
const FADED_LAYER = `:scope > .${CLS.own}`;

/**
 * What turns in a drawn group: its turned layer, or, when it is upright and has none, what lies inside its shadow
 * (which always falls the same way) or all of it. With a shadow, also the body that casts it, last.
 */
export function turnable(group: Element): Element[] {
  const root = dressOf(group) ?? group.querySelector(FADED_LAYER) ?? group;
  const cast = [...root.querySelectorAll(`${SHADOW_LAYER} > .${CLS.cast} > :not(.${CLS.castRoom})`)];
  const layer = root.querySelector(`:scope > .${CLS.turned}, ${SHADOW_LAYER} > .${CLS.turned}`);
  if (layer) return [layer, ...cast];
  const inside = [...root.querySelectorAll(`${SHADOW_LAYER} > :not(.${CLS.cast})`)];
  return inside.length > 0 ? [...inside, ...cast] : [root.classList.contains('oak-dress') ? root : group];
}

/** The layer where the body of a turned group has its upright box. */
function turnLayer(group: Element): SVGGraphicsElement | undefined {
  const [layer] = group.hasAttribute('data-rotate') ? turnable(group) : [];
  return layer && hasBBox(layer) ? layer : undefined;
}

function toRoot(base: SVGGraphicsElement, el: Element, b: Box): Box {
  const own = hasBBox(el) && typeof el.getScreenCTM === 'function' ? el.getScreenCTM() : null;
  const root = typeof base.getScreenCTM === 'function' ? base.getScreenCTM() : null;
  if (!own || !root) return b;
  const m = root.inverse().multiply(own);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]] as const) {
    xs.push(m.a * x + m.c * y + m.e);
    ys.push(m.b * x + m.d * y + m.f);
  }
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

const distance = (a: Box, b: Box): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h);

function transformChain(svg: SVGSVGElement, el: Element): string {
  const parts: string[] = [];
  for (let n: Element | null = el; n && n !== svg; n = n.parentElement) {
    const t = n.getAttribute('transform');
    if (t) parts.unshift(t);
  }
  return parts.join(' ');
}

interface Candidate {
  el: Element;
  box: Box;
}

function candidates(svg: SVGSVGElement, group: Element): Candidate[] {
  const base = turnLayer(group) ?? svg;
  return [...group.querySelectorAll(BODY_SELECTOR)].flatMap((el): Candidate[] => {
    if (el.closest(IGNORED)) return [];
    const local = localBox(el);
    return local && local.w > 0 && local.h > 0 ? [{ el, box: toRoot(base, el, local) }] : [];
  });
}

function markedBody(group: Element): Element | undefined {
  for (const el of group.querySelectorAll('[data-body]')) {
    if (!el.closest(IGNORED)) return el;
  }
  return undefined;
}

/** The box that its body has where the candidates are measured: inside the layer of its turn, or on the page. */
const bodyBox = (group: Element): Box => (turnLayer(group) ? boxOf(group) : turnedOf(group));

/** The element that paints the group's own border: its marked body, or the biggest shape whose box equals the data box. */
export function borderOf(svg: SVGSVGElement, group: Element): Element | undefined {
  const marked = markedBody(group);
  if (marked) return marked;
  const target = bodyBox(group);
  const tol = 1.5 + Math.min(target.w, target.h) * 0.01;
  let best: Element | undefined;
  let area = 0;
  for (const { el, box } of candidates(svg, group)) {
    if (distance(box, target) > tol * 4 || box.w * box.h <= area) continue;
    best = el;
    area = box.w * box.h;
  }
  return best;
}

function clone(parent: Element, svg: SVGSVGElement, body: Element, cls: string): SVGElement {
  const el = parent.ownerDocument.createElementNS(SVGNS, body.localName);
  for (const key of GEOMETRY) {
    const v = body.getAttribute(key);
    if (v !== null) el.setAttribute(key, v);
  }
  const t = transformChain(svg, body);
  if (t) el.setAttribute('transform', t);
  el.setAttribute('class', cls);
  parent.appendChild(el);
  return el;
}

function fallbackRx(svg: SVGSVGElement, group: Element): number {
  const target = bodyBox(group);
  let best: Candidate | undefined;
  for (const c of candidates(svg, group)) {
    if (c.el.localName === 'rect' && (!best || distance(c.box, target) < distance(best.box, target))) best = c;
  }
  return best ? Number(best.el.getAttribute('rx') ?? 0) : FALLBACK_RX;
}

/** Draws `cls` exactly over the border of `group`, turned with it: a clone of its body shape, or its exact box when it has none. */
export function traceOutline(parent: Element, svg: SVGSVGElement, group: Element, cls: string): SVGElement {
  const body = borderOf(svg, group);
  return body ? clone(parent, svg, body, cls) : outline(turnedLayer(parent, turnedOf(group)), turnedOf(group), 0, cls, fallbackRx(svg, group));
}
