import { AGENT_CLIENT_ID } from '../../api/identity';
import type { PresencePeer } from '../../api/schemas';
import { GRAPHS, isGraphKind } from 'oak-format/engine/model/graph.js';
import type { Box, Point } from 'oak-format/engine/model/model.js';
import { hasBBox, outline, shape, toSvgPoint } from './dom';
import { clearLayer, layer, rescaleOverlay } from './overlay';
import { reducedMotion } from './morph';
import { traceOutline } from './trace';
import { seenBox } from './turn';
import { cursorTrack, dropCursor, followCursor } from '../../store/cursors';
import type { Size } from 'oak-format/engine/model/edit/placement.js';
import { middle } from 'oak-format/engine/model/edit/placement.js';
import { CLS, edgeSelector } from './svg-names';

/** How long a new agent edit waits for its render before looking for the touched elements in what is shown. */
export const AGENT_WAIT_MS = 1500;
export const AGENT_FLASH_MS = 2600;
export const AGENT_IDLE_MS = 8000;
export const CURSOR_FADE_MS = 500;
/** Where the agent's cursor enters from, as a fraction of the stage (top right). */
const AGENT_ENTRY = { x: 0.9, y: 0.12 };
const ARROW = 'M0 0V16.5L4.4 12.6L7.3 19.1L10.1 17.9L7.3 11.6H13Z';
const TAG_PAD = 6;
const CHAR_W = 6.4;
const EDGE_REF = /^([A-Za-z]+)\.(\d+)$/;

const drawn = (el: Element): boolean => el.closest(`.${CLS.overlay}`) === null;

/** Canvas groups an element reference points at: data-path, then data-id, then "edges.N" as the N-th edge. */
export function refElements(svg: SVGSVGElement, ref: string): Element[] {
  const key = CSS.escape(ref);
  const byPath = [...svg.querySelectorAll(`[data-path="${key}"]`)].filter(drawn);
  if (byPath.length > 0) return byPath;
  const byId = [...svg.querySelectorAll(`[data-id="${key}"]`)].filter(drawn);
  if (byId.length > 0) return byId;
  const edge = EDGE_REF.exec(ref);
  const kind = svg.getAttribute('data-oak') ?? undefined;
  if (!edge || !isGraphKind(kind) || GRAPHS[kind].edges !== edge[1]) return [];
  return [...svg.querySelectorAll(edgeSelector(edge[2] ?? ''))].filter(drawn);
}

function elementBox(el: Element): Box | undefined {
  if (el.hasAttribute('data-x')) return seenBox(el);
  if (!hasBBox(el)) return undefined;
  const b = el.getBBox();
  return b.width > 0 || b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : undefined;
}

export const refBoxes = (svg: SVGSVGElement, ref: string): Box[] => refElements(svg, ref).flatMap((el) => elementBox(el) ?? []);

const hasTextLength = (el: Element): el is SVGTextContentElement => typeof (el as Partial<SVGTextContentElement>).getComputedTextLength === 'function';

function textWidth(text: SVGElement, name: string): number {
  const measured = hasTextLength(text) ? text.getComputedTextLength() : 0;
  return measured > 0 ? measured : name.length * CHAR_W;
}

/** A name chip in the person's color (`--c` of an ancestor), at `transform` in screen pixels of a `.peer-k` group. */
export function nameTag(parent: Element, transform: string, name?: string): SVGElement {
  const tag = shape(parent, 'g', { class: 'peer-tag', transform });
  shape(tag, 'rect', { rx: 4, height: 18, width: 0 });
  shape(tag, 'text', { x: TAG_PAD, y: 12.5 });
  if (name !== undefined) nameIt(tag, name);
  return tag;
}

function nameIt(tag: Element, name: string): void {
  const text = tag.querySelector('text');
  const rect = tag.querySelector('rect');
  if (!text || !rect) return;
  text.textContent = name;
  rect.setAttribute('width', String(Math.ceil(textWidth(text, name)) + TAG_PAD * 2));
}

function makeCursor(parent: Element, id: string): SVGElement {
  const g = shape(parent, 'g', { class: 'peer', 'data-peer': id });
  const scaled = shape(g, 'g', { class: 'peer-k' });
  shape(scaled, 'path', { d: ARROW, class: 'peer-arrow' });
  nameTag(scaled, 'translate(11 17)');
  return g;
}

function dress(g: SVGElement, name: string, color: string): void {
  if (g.dataset.name === name && g.dataset.color === color) return;
  g.dataset.name = name;
  g.dataset.color = color;
  g.style.setProperty('--c', color);
  nameIt(g, name);
}

const moveTo = (g: SVGElement, p: Point): void => {
  const to = `translate(${Math.round(p.x * 100) / 100}px,${Math.round(p.y * 100) / 100}px)`;
  if (g.dataset.at === to) return;
  g.dataset.at = to;
  g.style.transform = to;
};

interface AgentShow {
  name: string;
  color: string;
  refs: string[];
  point: Point;
  /** Entry point used once, when the cursor element is first created. */
  from: Point | undefined;
  flashUntil: number;
  idleUntil: number;
}

interface Wanted {
  name: string;
  color: string;
  point: Point;
  from?: Point;
  glide: boolean;
  idle: boolean;
}

interface PresenceView {
  /** The drawing shown now (read-only views included), if any. */
  svg: () => SVGSVGElement | undefined;
  /** Stage size in iframe client pixels. */
  size: () => Size;
}

/**
 * Draws the other people on the drawing (cursor with name, selection outlined in their color) and the agent: after an
 * edit its cursor glides to the first touched element, the touched elements flash, then the cursor fades.
 * Lives in the `.oak-ov` overlay of the preview iframe, which exports and screenshots never include.
 */
export class PresencePainter {
  private svg: SVGSVGElement | undefined;
  private readonly cursors = new Map<string, SVGElement>();
  private outlines = '';
  /** The pointers that came with the peers themselves, not through their own channel. */
  private readonly told = new Map<string, Point>();
  private frame: number | undefined;
  private peers: readonly PresencePeer[] = [];
  private pulse: number;
  private pending: ReturnType<typeof setTimeout> | undefined;
  private agent: AgentShow | undefined;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(
    private readonly view: PresenceView,
    agentEdits = 0,
    private readonly clock: () => number = Date.now,
  ) {
    this.pulse = agentEdits;
  }

  /** `peers`: the ones on this file and page. `agentEdits` grows with every agent edit received. */
  paint(peers: readonly PresencePeer[], agentEdits: number): void {
    this.peers = peers;
    this.follow();
    if (agentEdits !== this.pulse) {
      this.pulse = agentEdits;
      if (peers.some((p) => p.agent)) this.awaitAgent();
    }
    this.draw();
  }

  /** A new render is on screen (call after paint): place a waiting agent edit on it. */
  rendered(): void {
    if (this.pending !== undefined) this.showAgent();
  }

  /** A pointer has a new place: keeps drawing, frame by frame, until all of them are still. */
  move(): void {
    this.frame ??= requestAnimationFrame(() => {
      this.frame = undefined;
      const svg = this.view.svg();
      if (svg && svg === this.svg) this.drawCursors(svg);
      else this.draw();
    });
  }

  dispose(): void {
    for (const id of this.told.keys()) dropCursor(id);
    this.told.clear();
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    this.frame = undefined;
    clearTimeout(this.pending);
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  private follow(): void {
    const here = new Map(this.peers.flatMap((p) => (p.cursor && !p.agent ? [[p.clientId, p.cursor] as const] : [])));
    for (const id of this.told.keys()) {
      if (here.has(id)) continue;
      this.told.delete(id);
      dropCursor(id);
    }
    for (const [id, at] of here) {
      const was = this.told.get(id);
      if (was?.x === at.x && was.y === at.y) continue;
      this.told.set(id, at);
      followCursor(id, at);
    }
  }

  private awaitAgent(): void {
    clearTimeout(this.pending);
    this.pending = setTimeout(() => this.showAgent(), AGENT_WAIT_MS);
  }

  private later(ms: number): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      this.draw();
    }, ms);
    this.timers.add(t);
  }

  private showAgent(): void {
    clearTimeout(this.pending);
    this.pending = undefined;
    const svg = this.view.svg();
    const peer = this.peers.find((p) => p.agent);
    const target = svg && peer ? peer.selection.flatMap((ref) => refBoxes(svg, ref))[0] : undefined;
    const point = peer?.cursor ?? (target ? middle(target) : undefined);
    if (!svg || !peer || !point) return this.draw();
    const { w, h } = this.view.size();
    const now = this.clock();
    this.agent = {
      name: peer.name,
      color: peer.color,
      refs: peer.selection,
      point,
      from: toSvgPoint(svg, w * AGENT_ENTRY.x, h * AGENT_ENTRY.y),
      flashUntil: now + AGENT_FLASH_MS,
      idleUntil: now + AGENT_IDLE_MS,
    };
    for (const ms of [AGENT_FLASH_MS, AGENT_IDLE_MS, AGENT_IDLE_MS + CURSOR_FADE_MS]) this.later(ms);
    this.draw();
  }

  private draw(): void {
    const svg = this.view.svg();
    if (svg !== this.svg) {
      this.svg = svg;
      this.cursors.clear();
      this.outlines = '';
    }
    if (!svg) return;
    rescaleOverlay(svg);
    this.drawOutlines(svg);
    this.drawCursors(svg);
  }

  private drawOutlines(svg: SVGSVGElement): void {
    const flash = this.agent && this.clock() < this.agent.flashUntil ? this.agent : undefined;
    const items = this.peers.filter((p) => !p.agent && p.selection.length > 0).map((p) => ({ color: p.color, refs: p.selection, flash: false }));
    if (flash) items.push({ color: flash.color, refs: flash.refs, flash: true });
    const key = JSON.stringify(items);
    const current = svg.querySelector(`.${CLS.overlay} > .ov-peers`);
    if (key === this.outlines && current) return;
    this.outlines = key;
    const l = clearLayer(svg, 'peers');
    for (const item of items) {
      const cls = item.flash ? 'peer-box flash' : 'peer-box';
      for (const el of item.refs.flatMap((ref) => refElements(svg, ref))) {
        const box = elementBox(el);
        const painted = el.hasAttribute('data-x') ? traceOutline(l, svg, el, cls) : box && outline(l, box, 0, cls);
        painted?.style.setProperty('--c', item.color);
      }
    }
  }

  private drawCursors(svg: SVGSVGElement): void {
    const now = this.clock();
    const wanted = new Map<string, Wanted>();
    const time = performance.now();
    const still = reducedMotion();
    let moving = false;
    for (const p of this.peers) {
      const track = p.agent ? undefined : cursorTrack(p.clientId);
      const at = still ? track?.last : track?.at(time);
      if (!at) continue;
      moving ||= 'still' in at && !at.still;
      wanted.set(p.clientId, { name: p.name, color: p.color, point: at, glide: false, idle: false });
    }
    const a = this.agent;
    if (a && now < a.idleUntil + CURSOR_FADE_MS) wanted.set(AGENT_CLIENT_ID, { name: a.name, color: a.color, point: a.point, from: a.from, glide: true, idle: now >= a.idleUntil });
    for (const [id, g] of this.cursors) {
      if (wanted.has(id) && g.isConnected) continue;
      g.remove();
      this.cursors.delete(id);
    }
    const l = layer(svg, 'cursors');
    for (const [id, w] of wanted) {
      let g = this.cursors.get(id);
      if (!g) {
        g = makeCursor(l, id);
        this.cursors.set(id, g);
        if (w.from) {
          moveTo(g, w.from);
          g.getBoundingClientRect();
        }
      }
      dress(g, w.name, w.color);
      g.classList.toggle('glide', w.glide);
      g.classList.toggle('idle', w.idle);
      moveTo(g, w.point);
    }
    if (a) a.from = undefined;
    if (moving) this.move();
  }
}
