import { SVGNS } from './dom';
import type { Point, Box } from 'oak-format/engine/model/model.js';
import { CLS, SEL } from './svg-names';

export const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const MOVE_MS = 200;
const ENTER_MS = 150;
const EXIT_MS = 100;
const DRAW_MS = 180;
const FADE_MS = 120;
const REDUCED_MS = 120;
/** Past this many changes the redraw is a new drawing, not an edit: it jumps. */
const MAX_CHANGES = 160;
const SAME_PX = 0.5;
const GROUPS = `${SEL.node}, ${SEL.zone}, ${SEL.lane}`;

interface Keyed {
  el: SVGGElement;
  rect: Box;
}

/** The visible sheet just before a redraw: element boxes on screen (mid-animation included) and edge paths. */
interface SheetSnapshot {
  svg: SVGSVGElement;
  ctm: DOMMatrix;
  groups: Map<string, Keyed>;
  edges: Map<string, SVGGElement>;
  edgeCount: number;
  labels: Map<string, Keyed>;
  paper: { w: number; h: number; screen: Box } | undefined;
  /** The sheet's HTML parts around the drawing (page header, legend), by class. */
  parts: Map<string, Box>;
}

/** The panel's own choice (classes on the app's <html>) wins over the OS setting. */
export function reducedMotion(): boolean {
  const html = document.documentElement.classList;
  if (html.contains('motion-full')) return false;
  if (html.contains('motion-reduced')) return true;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

const canAnimate = (el: Element): boolean => typeof el.animate === 'function';

const sheetOf = (svg: SVGSVGElement): HTMLElement | null => svg.closest<HTMLElement>(`.${CLS.sheet}`);

const sheetParts = (sheet: HTMLElement): HTMLElement[] => [...sheet.children].filter((el): el is HTMLElement => 'offsetWidth' in el && typeof el.className === 'string' && el.className !== '');

const rectOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
};

const turnOn = (el: Element): string | null => el.getAttribute('data-rotate');

/** How far a kept node goes: by its middle when it was turned, since the room a turned one takes changes around it. */
function shiftOf(before: Keyed, now: Keyed): { dx: number; dy: number } {
  const half = turnOn(before.el) === turnOn(now.el) ? 0 : 0.5;
  const at = ({ rect }: Keyed): Point => ({ x: rect.x + rect.w * half, y: rect.y + rect.h * half });
  const from = at(before);
  const to = at(now);
  return { dx: from.x - to.x, dy: from.y - to.y };
}

const same = (a: Box, b: Box): boolean =>
  Math.abs(a.x - b.x) < SAME_PX && Math.abs(a.y - b.y) < SAME_PX && Math.abs(a.w - b.w) < SAME_PX && Math.abs(a.h - b.h) < SAME_PX;

const groupKey = (el: Element): string => `${el.getAttribute('class')?.split(' ').find((c) => c.startsWith('oak-')) ?? ''}:${el.getAttribute('data-path') ?? el.getAttribute('data-id') ?? ''}`;

const linePath = (g: Element): SVGPathElement | null => g.querySelector<SVGPathElement>(`path:not(.${CLS.hit}):not(.${CLS.march})`);

const edgeKey = (g: Element): string => linePath(g)?.getAttribute('d') ?? '';

/** Only the outermost keyed group moves: a chart series carries its own points. */
const outermost = (el: Element): boolean => !el.parentElement?.closest(GROUPS);

export function snapshotSheet(svg: SVGSVGElement | undefined): SheetSnapshot | undefined {
  const ctm = svg?.getScreenCTM();
  if (!svg || !ctm || !canAnimate(svg)) return undefined;
  const groups = new Map<string, Keyed>();
  for (const el of svg.querySelectorAll<SVGGElement>(GROUPS)) if (outermost(el)) groups.set(groupKey(el), { el, rect: rectOf(el) });
  const edges = new Map<string, SVGGElement>();
  const edgeEls = [...svg.querySelectorAll<SVGGElement>(SEL.edge)];
  for (const el of edgeEls) edges.set(edgeKey(el), el);
  const labels = new Map<string, Keyed>();
  for (const el of svg.querySelectorAll<SVGGElement>(SEL.label)) labels.set(`${el.getAttribute('data-index')}:${el.textContent}`, { el, rect: rectOf(el) });
  const sheet = sheetOf(svg);
  if (sheet) clearPaper(sheet);
  for (const old of svg.ownerDocument.querySelectorAll(`.${CLS.paper}`)) old.remove();
  const parts = new Map<string, Box>();
  if (sheet) for (const el of sheetParts(sheet)) parts.set(el.className, rectOf(el));
  return { svg, ctm, groups, edges, edgeCount: edgeEls.length, labels, paper: sheet ? { w: sheet.offsetWidth, h: sheet.offsetHeight, screen: rectOf(sheet) } : undefined, parts };
}

/** A copy of a removed element, stripped of every id so the editor never picks it, that fades out over the new sheet. */
function ghost(layer: SVGGElement, el: Element, ms: number, easing: string): Animation {
  const copy = el.cloneNode(true) as Element;
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    for (const attr of ['data-id', 'data-path', 'data-index', 'data-series']) node.removeAttribute(attr);
  }
  for (const hit of copy.querySelectorAll(`.${CLS.hit}, .${CLS.march}`)) hit.remove();
  layer.appendChild(copy);
  return copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing, fill: 'forwards' });
}

/** Gives the copies the icons, gradients and shadows that they use and only the old drawing had. */
function bringDefs(layer: SVGGElement, old: SVGSVGElement, svg: SVGSVGElement): void {
  const used = new Set([...layer.innerHTML.matchAll(/#([^"&)\s]+)/g)].map(([, id]) => id));
  const there = new Set([...svg.querySelectorAll('[id]')].map((el) => el.id));
  for (const def of old.querySelectorAll('defs > [id]')) if (used.has(def.id) && !there.has(def.id)) layer.prepend(def.cloneNode(true));
}

interface PaperRun {
  paper: HTMLElement;
  run: Animation;
  restore: () => void;
}

const paperRuns = new WeakMap<HTMLElement, PaperRun>();

function clearPaper(sheet: HTMLElement): void {
  const active = paperRuns.get(sheet);
  if (!active) return;
  paperRuns.delete(sheet);
  if (typeof active.run.cancel === 'function') active.run.cancel();
  active.paper.remove();
  active.restore();
}

/**
 * The paper resizes with the drawing instead of snapping: a stand-in behind the sheet moves and scales from the old
 * paper rectangle to the new one (a transform, so the layout and the view fit already see the final size).
 */
function resizePaper(sheet: HTMLElement, from: { w: number; h: number; screen: Box }): void {
  clearPaper(sheet);
  const w = sheet.offsetWidth;
  const h = sheet.offsetHeight;
  const now = rectOf(sheet);
  const scale = w > 0 ? now.w / w : 1;
  const dx = (from.screen.x - now.x) / scale;
  const dy = (from.screen.y - now.y) / scale;
  const resized = Math.abs(from.w - w) >= 1 || Math.abs(from.h - h) >= 1;
  if (w === 0 || h === 0 || (!resized && Math.abs(dx) < SAME_PX && Math.abs(dy) < SAME_PX)) return;
  const look = getComputedStyle(sheet);
  const paper = sheet.ownerDocument.createElement('div');
  paper.className = CLS.paper;
  paper.setAttribute('aria-hidden', 'true');
  Object.assign(paper.style, {
    position: 'absolute',
    left: `${sheet.offsetLeft}px`,
    top: `${sheet.offsetTop}px`,
    width: `${w}px`,
    height: `${h}px`,
    background: look.backgroundColor,
    boxShadow: look.boxShadow,
    transformOrigin: '0 0',
    pointerEvents: 'none',
  });
  const kept = { background: sheet.style.background, boxShadow: sheet.style.boxShadow, position: sheet.style.position };
  sheet.before(paper);
  Object.assign(sheet.style, { background: 'transparent', boxShadow: 'none', position: 'relative' });
  const run = paper.animate([{ transform: `translate(${dx}px,${dy}px) scale(${from.w / w},${from.h / h})` }, { transform: 'none' }], { duration: MOVE_MS, easing: EASE_OUT });
  const restore = (): void => {
    Object.assign(sheet.style, kept);
  };
  const done = (): void => {
    if (paperRuns.get(sheet)?.paper !== paper) return;
    paperRuns.delete(sheet);
    restore();
    paper.remove();
  };
  paperRuns.set(sheet, { paper, run, restore });
  run.onfinish = done;
  run.oncancel = done;
}

/**
 * The page header and the legend are HTML around the drawing: they glide with it, and a wider sheet uncovers them
 * from the old paper edge so the header rule never runs past the paper.
 */
function moveParts(sheet: HTMLElement, before: SheetSnapshot): void {
  const grow = before.paper ? Math.max(0, sheet.offsetWidth - before.paper.w) : 0;
  for (const el of sheetParts(sheet)) {
    const old = before.parts.get(el.className);
    if (!old) continue;
    const now = rectOf(el);
    const scale = el.offsetWidth > 0 ? now.w / el.offsetWidth : 1;
    const dx = (old.x - now.x) / scale;
    const dy = (old.y - now.y) / scale;
    const moved = Math.abs(dx) >= SAME_PX || Math.abs(dy) >= SAME_PX;
    if (!moved && grow === 0) continue;
    el.animate(
      [
        { transform: `translate(${dx}px,${dy}px)`, clipPath: `inset(0 ${grow}px 0 0)` },
        { transform: 'translate(0,0)', clipPath: 'inset(0 0 0 0)' },
      ],
      { duration: MOVE_MS, easing: EASE_OUT },
    );
  }
}

/** Slides the page paper and its HTML parts from the previous sheet size to the current one; reduced motion jumps. */
export function morphPage(before: SheetSnapshot | undefined, svg: SVGSVGElement | undefined): void {
  const ctm = svg?.getScreenCTM();
  if (!before || !svg || !ctm || reducedMotion()) return;
  const sheet = sheetOf(svg);
  if (!sheet) return;
  if (before.paper) resizePaper(sheet, before.paper);
  moveParts(sheet, before);
}

function drawIn(g: SVGGElement, ms: number, delay: number): void {
  const path = linePath(g);
  const dashed = path && getComputedStyle(path).strokeDasharray !== 'none';
  if (!path || dashed) {
    g.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, delay, easing: EASE_OUT, fill: 'backwards' });
    return;
  }
  path.setAttribute('pathLength', '1');
  const run = path.animate(
    [
      { strokeDasharray: '0 1', opacity: 0 },
      { strokeDasharray: '0.3 0.7', opacity: 1, offset: 0.3 },
      { strokeDasharray: '1 0', opacity: 1 },
    ],
    { duration: ms, delay, easing: EASE_OUT, fill: 'backwards' },
  );
  const done = (): void => path.removeAttribute('pathLength');
  run.onfinish = done;
  run.oncancel = done;
}

/**
 * Explains a redraw instead of jumping to it: kept nodes glide from where they were, new ones grow in, removed ones
 * fade out, new connections draw from their source. Reduced motion keeps only short fades.
 */
export function morphSheet(before: SheetSnapshot | undefined, svg: SVGSVGElement | undefined): void {
  const ctm = svg?.getScreenCTM();
  if (!before || !svg || !ctm || svg === before.svg) return;
  const reduced = reducedMotion();
  const unit = Math.hypot(ctm.a, ctm.b) || 1;

  const moves: { el: SVGGElement; dx: number; dy: number }[] = [];
  const enters: SVGGElement[] = [];
  const fades: SVGGElement[] = [];
  const exits: Element[] = [];
  const rerouted: Element[] = [];
  const seen = new Set<string>();
  const drawn: SVGGElement[] = [];
  /** The lists only grow: past the limit there is nothing more to measure. */
  const isNew = (): boolean => moves.length + enters.length + fades.length + exits.length + drawn.length > MAX_CHANGES;

  for (const el of svg.querySelectorAll<SVGGElement>(GROUPS)) {
    if (isNew()) return morphPage(before, svg);
    if (!outermost(el)) continue;
    const key = groupKey(el);
    seen.add(key);
    const old = before.groups.get(key);
    if (!old) {
      if (el.hasAttribute('transform')) fades.push(el);
      else enters.push(el);
      continue;
    }
    const now = rectOf(el);
    if (same(old.rect, now)) continue;
    if (el.classList.contains(CLS.node) && !el.hasAttribute('transform')) {
      const { dx, dy } = shiftOf(old, { el, rect: now });
      if (Math.abs(dx) >= SAME_PX || Math.abs(dy) >= SAME_PX) moves.push({ el, dx: dx / unit, dy: dy / unit });
    } else {
      fades.push(el);
      exits.push(old.el);
    }
  }
  for (const [key, old] of before.groups) if (!seen.has(key)) exits.push(old.el);

  const keptEdges = new Set<string>();
  for (const el of svg.querySelectorAll<SVGGElement>(SEL.edge)) {
    const key = edgeKey(el);
    if (before.edges.has(key)) {
      keptEdges.add(key);
      continue;
    }
    if (Number(el.getAttribute('data-index')) >= before.edgeCount) drawn.push(el);
    else fades.push(el);
  }
  for (const [key, old] of before.edges) if (!keptEdges.has(key)) rerouted.push(old);

  const keptLabels = new Set<string>();
  for (const el of svg.querySelectorAll<SVGGElement>(SEL.label)) {
    if (isNew()) return morphPage(before, svg);
    const key = `${el.getAttribute('data-index')}:${el.textContent}`;
    const old = before.labels.get(key);
    if (old && same(old.rect, rectOf(el))) keptLabels.add(key);
    else fades.push(el);
  }
  for (const [key, old] of before.labels) if (!keptLabels.has(key)) rerouted.push(old.el);
  // While nodes glide, an old line points at places the nodes already left: it goes at once and the new one fades in.
  if (moves.length === 0) exits.push(...rerouted);

  morphPage(before, svg);
  if (isNew()) return;

  if (exits.length > 0) {
    const layer = svg.ownerDocument.createElementNS(SVGNS, 'g');
    layer.setAttribute('class', 'oak-ghosts');
    layer.setAttribute('aria-hidden', 'true');
    const m = ctm.inverse().multiply(before.ctm);
    layer.setAttribute('transform', `matrix(${m.a},${m.b},${m.c},${m.d},${m.e},${m.f})`);
    svg.appendChild(layer);
    const fading = exits.map((el) => ghost(layer, el, reduced ? REDUCED_MS : EXIT_MS, 'ease-in'));
    bringDefs(layer, before.svg, svg);
    void Promise.allSettled(fading.map((a) => a.finished)).then(() => layer.remove());
  }

  if (reduced) {
    for (const el of [...enters, ...fades, ...drawn]) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: REDUCED_MS, easing: 'ease-out' });
    return;
  }

  for (const { el, dx, dy } of moves) {
    el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'translate(0,0)' }], { duration: MOVE_MS, easing: EASE_OUT });
  }
  for (const el of enters) {
    el.style.transformBox = 'fill-box';
    el.style.transformOrigin = 'center';
    el.animate([{ opacity: 0, transform: 'scale(.86)' }, { opacity: 1, transform: 'scale(1)' }], { duration: ENTER_MS, easing: EASE_OUT });
  }
  // While nodes glide, changed lines wait until the nodes are nearly there (the ease-out covers most of the way early).
  const frames: Keyframe[] = moves.length > 0 ? [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 1 }];
  for (const el of fades) el.animate(frames, { duration: moves.length > 0 ? MOVE_MS : FADE_MS, easing: 'ease-out' });
  for (const el of drawn) drawIn(el, DRAW_MS, enters.length > 0 ? ENTER_MS / 2 : 0);
}
