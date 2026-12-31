import type { Address, GestureFrame, GestureShape, GestureShapeLeaf, GestureText, PatchAttr } from '../../../../src/gesture.ts';
import type { Box } from 'oak-format/engine/model/model.js';
import { hasBBox, outline, shape, svgUnit } from './dom';
import { resolveAddress } from './gesture-record';
import { layer } from './overlay';
import { nameTag } from './presence-layer';
import { seen, turnedLayer, turnedOf, type Turned } from './turn';

/** A gesture of someone on this drawing, with who does it. */
export interface PeerGesture {
  clientId: string;
  name: string;
  color: string;
  frame: GestureFrame;
}

interface GestureView {
  /** The gestures of the others on this drawing now: read at every draw, so a drawing that was just replaced never gets a gesture that ended. */
  gestures: () => readonly PeerGesture[];
  /** The drawing shown now (read-only views included), if any. */
  svg: () => SVGSVGElement | undefined;
  /** This tab's own gesture changed `el`: its own look wins. */
  isLocal: (el: Element) => boolean;
  /** Runs DOM writes that this tab's own gesture recorder must not take as its own. */
  mute: (write: () => void) => void;
}

/** An element another person's gesture changes, with the value it gets and, for a move, the shift alone. */
interface Change {
  el: Element;
  attr: PatchAttr;
  value: string | null;
  anchor: boolean;
  shift: string | undefined;
}

const LINE_EM = 1.25;
/** The first point of a path, read from its data: no layout is forced to place the name over it. */
const START = /^M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/;
const CHIP_GAP_PX = 24;
const CARET = '|';
const OUTLINE_PAD_PX = 4;
const FIELD_GAP = 6;
const FIELD_H = 22;

function bbox(el: Element): Turned | undefined {
  if (el.hasAttribute('data-x')) return turnedOf(el);
  if (!hasBBox(el)) return undefined;
  const b = el.getBBox();
  return b.width > 0 || b.height > 0 ? { x: b.x, y: b.y, w: b.width, h: b.height } : undefined;
}

function write(el: Element, attr: PatchAttr, value: string | null): void {
  if (el.getAttribute(attr) === value) return;
  if (value === null) el.removeAttribute(attr);
  else el.setAttribute(attr, value);
}

function drawLeaf(parent: Element, leaf: GestureShapeLeaf): SVGElement {
  const el = shape(parent, leaf.tag, leaf.attrs);
  if (leaf.text !== undefined) el.textContent = leaf.text;
  return el;
}

function drawShape(parent: Element, s: GestureShape): void {
  const el = drawLeaf(parent, s);
  for (const child of s.children ?? []) drawLeaf(el, child);
}

/** Where typed text shows: over the element it renames, or in a strip under it for another field (its id). */
const textBox = (t: GestureText): Box => (t.field ? { x: t.box.x, y: t.box.y + t.box.h + FIELD_GAP, w: t.box.w, h: FIELD_H } : t.box);

/** The typed text with a caret: the others read it as it is written. */
function drawText(parent: Element, t: GestureText): void {
  const g = shape(parent, 'g', { class: 'pg-text' });
  const box = textBox(t);
  outline(g, box, 0, 'pg-tbox');
  const lines = (t.field ? `${t.field}: ${t.value}` : t.value).split('\n');
  const text = shape(g, 'text', { x: box.x + box.w / 2, y: box.y + box.h / 2, class: 'pg-tval' });
  lines.forEach((line, i) => {
    const span = shape(text, 'tspan', { x: box.x + box.w / 2, dy: `${i === 0 ? (-(lines.length - 1) * LINE_EM) / 2 : LINE_EM}em` });
    span.textContent = line;
    if (i === lines.length - 1) shape(text, 'tspan', { class: 'pg-caret' }).textContent = CARET;
  });
}

interface Chip {
  box: Box;
  shift: string | undefined;
}

let nextKey = 0;
const keys = new WeakMap<Element, number>();
const keyOf = (el: Element): number => {
  const known = keys.get(el);
  if (known !== undefined) return known;
  keys.set(el, ++nextKey);
  return nextKey;
};

/**
 * What one person's gesture draws here, kept between frames: the outlines of what moves are made once and only shifted
 * while the same elements move; reshaped paths keep their trace and get the new path; the small rest is redrawn.
 */
class PeerMarks {
  readonly g: SVGElement;
  private readonly moves: SVGElement;
  private readonly traces: SVGElement;
  private readonly rest: SVGElement;
  private movesKey = '';
  private readonly paths = new Map<Element, SVGElement>();

  constructor(layer: Element, clientId: string) {
    this.g = shape(layer, 'g', { class: 'pg', 'data-peer': clientId });
    this.moves = shape(this.g, 'g', { class: 'pg-moves' });
    this.traces = shape(this.g, 'g', { class: 'pg-traces' });
    this.rest = shape(this.g, 'g', { class: 'pg-rest' });
  }

  update(gesture: PeerGesture, changes: readonly Change[], u: number): void {
    this.g.style.setProperty('--c', gesture.color);
    const moved = this.drawMoves(changes, u);
    const traced = this.drawTraces(changes);
    const chip = moved ?? traced;
    this.rest.replaceChildren();
    const marked = new Set<Element>();
    let first: Chip | undefined;
    for (const c of changes) {
      if (c.attr === 'transform' || c.attr === 'd' || marked.has(c.el)) continue;
      marked.add(c.el);
      const box = bbox(c.el);
      if (box) outline(turnedLayer(this.rest, box), box, OUTLINE_PAD_PX * u, 'peer-box');
      first ??= box && { box: seen(box), shift: undefined };
    }
    for (const s of gesture.frame.shapes) drawShape(this.rest, s);
    if (gesture.frame.text) drawText(this.rest, gesture.frame.text);
    const at = chip ?? first ?? this.shapesChip() ?? (gesture.frame.text && { box: textBox(gesture.frame.text), shift: undefined });
    if (!at) return;
    const transform = `${at.shift ? `${at.shift} ` : ''}translate(${at.box.x} ${at.box.y})`;
    nameTag(shape(shape(this.rest, 'g', { class: 'pg-chip', transform }), 'g', { class: 'peer-k' }), `translate(0 ${-CHIP_GAP_PX})`, gesture.name);
  }

  /** Outlines of the moved elements, one group per shift; the chip goes over the first one. */
  private drawMoves(changes: readonly Change[], u: number): Chip | undefined {
    const groups = new Map<string, Element[]>();
    for (const c of changes) if (c.anchor && c.shift !== undefined) groups.set(c.shift, [...(groups.get(c.shift) ?? []), c.el]);
    const key = JSON.stringify([u, [...groups.values()].map((els) => els.map(keyOf))]);
    if (key !== this.movesKey) {
      this.movesKey = key;
      this.moves.replaceChildren();
      for (const els of groups.values()) {
        const sub = shape(this.moves, 'g', {});
        for (const el of els) {
          const box = bbox(el);
          if (box) outline(turnedLayer(sub, box), box, OUTLINE_PAD_PX * u, 'peer-box');
        }
      }
    }
    const shifts = [...groups.keys()];
    [...this.moves.children].forEach((sub, i) => sub.setAttribute('transform', shifts[i] ?? ''));
    const [shift] = shifts;
    const [el] = groups.values().next().value ?? [];
    const box = el && bbox(el);
    return box && { box: seen(box), shift };
  }

  /** A trace over every path being reshaped, kept and given its new path each frame. */
  private drawTraces(changes: readonly Change[]): Chip | undefined {
    const seen = new Set<Element>();
    for (const c of changes) {
      if (c.attr !== 'd' || c.value === null || c.el.tagName.toLowerCase() !== 'path') continue;
      seen.add(c.el);
      const trace = this.paths.get(c.el) ?? shape(this.traces, 'path', { class: 'pg-trace' });
      this.paths.set(c.el, trace);
      if (trace.getAttribute('d') !== c.value) trace.setAttribute('d', c.value);
    }
    for (const [el, trace] of this.paths) {
      if (seen.has(el)) continue;
      trace.remove();
      this.paths.delete(el);
    }
    const start = START.exec(this.traces.firstElementChild?.getAttribute('d') ?? '');
    return start ? { box: { x: Number(start[1]), y: Number(start[2]), w: 0, h: 0 }, shift: undefined } : undefined;
  }

  private shapesChip(): Chip | undefined {
    const first = this.rest.firstElementChild;
    const box = first && bbox(first);
    return box ? { box: seen(box), shift: undefined } : undefined;
  }
}

/**
 * Draws the gestures other people are making right now: the elements they move or reshape change here too (only
 * their SVG attributes, never the document), their overlay marks and typed text show in their color with their name.
 * Everything goes back when the gesture ends, and this tab's own gesture always wins over theirs.
 */
export class GesturePainter {
  private svg: SVGSVGElement | undefined;
  /** Original values of what the previews changed, to put back. */
  private readonly saved = new Map<Element, Map<PatchAttr, string | null>>();
  private readonly found = new Map<string, Element | undefined>();
  private readonly marks = new Map<string, PeerMarks>();

  constructor(private readonly view: GestureView) {}

  /** The value `el` had before any preview changed it; undefined when no preview did. */
  original(el: Element, attr: PatchAttr): string | null | undefined {
    const attrs = this.saved.get(el);
    return attrs?.has(attr) ? (attrs.get(attr) ?? null) : undefined;
  }

  /** Puts every previewed element back as it was, so a local gesture starts from the real drawing. */
  revert(): void {
    this.view.mute(() => {
      for (const [el, attrs] of this.saved) for (const [attr, value] of attrs) write(el, attr, value);
    });
    this.saved.clear();
  }

  draw(): void {
    const svg = this.view.svg();
    if (svg !== this.svg) {
      this.svg = svg;
      this.saved.clear();
      this.found.clear();
    }
    if (!svg) return;
    const gestures = this.view.gestures();
    if (gestures.length === 0 && this.saved.size === 0 && this.marks.size === 0) return;
    const u = svgUnit(svg);
    const changes = new Map<string, Change[]>();
    this.view.mute(() => {
      for (const g of gestures) changes.set(g.clientId, this.changesOf(svg, g.frame));
      this.apply([...changes.values()].flat());
    });
    this.drawOverlay(svg, gestures, changes, u);
  }

  private resolve(svg: SVGSVGElement, address: Address): Element | undefined {
    const key = JSON.stringify(address);
    const cached = this.found.get(key);
    if (cached?.isConnected || (cached === undefined && this.found.has(key))) return cached;
    const el = resolveAddress(svg, address);
    this.found.set(key, el);
    return el;
  }

  private changesOf(svg: SVGSVGElement, frame: GestureFrame): Change[] {
    const out: Change[] = [];
    for (const set of frame.sets) {
      for (const address of set.at) {
        const el = this.resolve(svg, address);
        if (!el || this.view.isLocal(el)) continue;
        const was = this.original(el, set.attr);
        const before = was === undefined ? el.getAttribute(set.attr) : was;
        const value = set.add && set.value !== null && before ? `${before} ${set.value}` : set.value;
        const shift = set.attr === 'transform' && (set.add || before === null) ? (set.value ?? undefined) : undefined;
        out.push({ el, attr: set.attr, value, anchor: address.length === 3 && address[0] !== 'comment', shift });
      }
    }
    return out;
  }

  /** Sets what the previews want and puts back what they no longer change (unless this tab's gesture took it). */
  private apply(changes: readonly Change[]): void {
    const wanted = new Map<Element, Map<PatchAttr, string | null>>();
    for (const c of changes) wanted.set(c.el, (wanted.get(c.el) ?? new Map<PatchAttr, string | null>()).set(c.attr, c.value));
    for (const [el, attrs] of this.saved) {
      for (const [attr, value] of attrs) {
        if (wanted.get(el)?.has(attr)) continue;
        if (!this.view.isLocal(el)) write(el, attr, value);
        attrs.delete(attr);
      }
      if (attrs.size === 0) this.saved.delete(el);
    }
    for (const [el, attrs] of wanted) {
      const kept = this.saved.get(el) ?? new Map<PatchAttr, string | null>();
      for (const [attr, value] of attrs) {
        if (!kept.has(attr)) kept.set(attr, el.getAttribute(attr));
        write(el, attr, value);
      }
      this.saved.set(el, kept);
    }
  }

  private drawOverlay(svg: SVGSVGElement, gestures: readonly PeerGesture[], changes: ReadonlyMap<string, Change[]>, u: number): void {
    const l = layer(svg, 'gestures');
    for (const [id, marks] of this.marks) {
      if (marks.g.parentNode === l && changes.has(id)) continue;
      marks.g.remove();
      this.marks.delete(id);
    }
    for (const g of gestures) {
      const marks = this.marks.get(g.clientId) ?? new PeerMarks(l, g.clientId);
      this.marks.set(g.clientId, marks);
      marks.update(g, changes.get(g.clientId) ?? [], u);
    }
  }

}
