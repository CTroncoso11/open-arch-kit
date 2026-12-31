import {
  CLASS_VALUE,
  MAX_CHILDREN,
  MAX_KEY,
  MAX_SHAPE_TEXT,
  MAX_SHAPES,
  MAX_STEPS,
  MAX_VALUE,
  PATCH_ATTRS,
  SHAPE_ATTRS,
  SHAPE_TAGS,
  type Address,
  type AddressKind,
  type GestureShape,
  type GestureShapeLeaf,
  type PatchAttr,
  type PatchSet,
  type ShapeAttr,
} from '../../../../src/gesture.ts';
import { isElement } from './dom';
import { CLS, SEL } from './svg-names';

const ANCHOR = '[data-path],[data-id],[data-index],[data-comment]';
const ANCHOR_KINDS: readonly AddressKind[] = ['path', 'id', 'index', 'comment'];
const CLASS_TOKEN = /^[\w-]{1,40}$/;
/** Overlay marks a gesture draws: what it would drop, wire, guide; and the ghost of "what comes next". */
const MARKS = ['.ov-drop > *', '.ov-wire > *', '.ov-guides > *', '.ov-sel > .next-ghost'].map((s) => `:scope > ${SEL.overlay} > ${s}`).join(', ');

const isPatchAttr = (name: string | null): name is PatchAttr => (PATCH_ATTRS as readonly (string | null)[]).includes(name);
const isShapeTag = (tag: string): tag is GestureShape['tag'] => (SHAPE_TAGS as readonly string[]).includes(tag);

/** Drawing elements and comment pins are the same in every tab; the rest of the overlay is each tab's own. */
const shared = (el: Element): boolean => el.closest(`.${CLS.overlay}`) === null || el.closest('.ov-pins') !== null;

const kindOf = (anchor: Element): AddressKind => ANCHOR_KINDS.find((k) => anchor.hasAttribute(`data-${k}`)) ?? 'comment';

function anchors(svg: SVGSVGElement, kind: AddressKind, cls: string, key: string): Element[] {
  const selector = `${cls ? `.${CSS.escape(cls)}` : ''}[data-${kind}="${CSS.escape(key)}"]`;
  return [...svg.querySelectorAll(selector)].filter(shared);
}

/** The element an address points at in this tab's drawing, if it has one. */
export function resolveAddress(svg: SVGSVGElement, [kind, cls, key, ...steps]: Address): Element | undefined {
  let el: Element | undefined = anchors(svg, kind, cls, key)[0];
  for (const i of steps) el = el?.children[i];
  return el;
}

/** How another tab finds `el`: its nearest keyed ancestor and the child steps from it; undefined when ambiguous. */
export function addressOf(svg: SVGSVGElement, el: Element): Address | undefined {
  const anchor = shared(el) ? el.closest(ANCHOR) : null;
  if (!anchor || !svg.contains(anchor)) return undefined;
  const kind = kindOf(anchor);
  const key = anchor.getAttribute(`data-${kind}`) ?? '';
  const first = anchor.classList.item(0) ?? '';
  const steps: number[] = [];
  for (let at = el; at !== anchor; ) {
    const parent: Element | null = at.parentElement;
    if (!parent) return undefined;
    steps.unshift([...parent.children].indexOf(at));
    at = parent;
  }
  if (key.length > MAX_KEY || steps.length > MAX_STEPS) return undefined;
  const address: Address = [kind, CLASS_TOKEN.test(first) ? first : '', key, ...steps];
  return resolveAddress(svg, address) === el ? address : undefined;
}

function leafOf(el: Element): GestureShapeLeaf | undefined {
  const tag = el.tagName.toLowerCase();
  if (!isShapeTag(tag)) return undefined;
  const attrs: Partial<Record<ShapeAttr, string>> = {};
  for (const name of SHAPE_ATTRS) {
    const value = el.getAttribute(name);
    if (value !== null && value.length <= MAX_VALUE && (name !== 'class' || CLASS_VALUE.test(value))) attrs[name] = value;
  }
  return tag === 'text' ? { tag, attrs, text: (el.textContent ?? '').slice(0, MAX_SHAPE_TEXT) } : { tag, attrs };
}

function shapeOf(el: Element): GestureShape | undefined {
  const leaf = leafOf(el);
  if (!leaf || leaf.tag !== 'g') return leaf;
  const children = [...el.children].flatMap((c) => leafOf(c) ?? []).slice(0, MAX_CHILDREN);
  return { ...leaf, children };
}

/** The overlay marks of the gesture running in this tab, as plain shapes another tab can draw. */
export function overlayShapes(svg: SVGSVGElement): GestureShape[] {
  return [...svg.querySelectorAll(MARKS)].flatMap((el) => shapeOf(el) ?? []).slice(0, MAX_SHAPES);
}

/** The value an element had before another tab's preview changed it; undefined when no preview touched it. */
export type Baseline = (el: Element, attr: PatchAttr) => string | null | undefined;

/**
 * Watches the drawing while a local gesture runs and tells which attributes it changed, against their value before
 * the gesture: whatever the gesture is (drag, resize, route, part), the others see the same elements change.
 */
export class GestureRecorder {
  private observer: MutationObserver | undefined;
  private svg: SVGSVGElement | undefined;
  private readonly before = new Map<Element, Map<PatchAttr, string | null>>();
  private readonly addresses = new Map<Element, Address | undefined>();

  constructor(private readonly baseline: Baseline = () => undefined) {}

  start(svg: SVGSVGElement): void {
    this.stop();
    this.svg = svg;
    this.observer = new MutationObserver((records) => this.absorb(records));
    this.observer.observe(svg, { subtree: true, attributes: true, attributeOldValue: true, attributeFilter: [...PATCH_ATTRS] });
  }

  stop(): void {
    this.observer?.disconnect();
    this.observer = undefined;
    this.svg = undefined;
    this.before.clear();
    this.addresses.clear();
  }

  /** The local gesture changed `el`: it keeps the local look. */
  touches(el: Element): boolean {
    this.catchUp();
    return this.before.has(el);
  }

  /** Runs DOM writes that are not part of the local gesture (another tab's preview) without recording them. */
  mute(write: () => void): void {
    this.catchUp();
    write();
    this.observer?.takeRecords();
  }

  /** What changed so far, grouped by attribute and value; `add` when the new value extends the old one. */
  sets(): PatchSet[] {
    this.catchUp();
    const svg = this.svg;
    const groups = new Map<string, PatchSet>();
    if (!svg) return [];
    for (const [el, attrs] of this.before) {
      const address = el.isConnected ? this.addressFor(svg, el) : undefined;
      if (!address) continue;
      for (const [attr, was] of attrs) {
        const now = el.getAttribute(attr);
        if (now === was) continue;
        const add = was !== null && now !== null && now.startsWith(`${was} `);
        const value = add && was !== null && now !== null ? now.slice(was.length + 1) : now;
        if (value !== null && value.length > MAX_VALUE) continue;
        const key = JSON.stringify([attr, value, add]);
        const set = groups.get(key) ?? { attr, value, add, at: [] };
        set.at.push(address);
        groups.set(key, set);
      }
    }
    return [...groups.values()];
  }

  private catchUp(): void {
    if (this.observer) this.absorb(this.observer.takeRecords());
  }

  private absorb(records: readonly MutationRecord[]): void {
    for (const r of records) {
      const el = r.target;
      const attr = r.attributeName;
      if (!isElement(el) || !isPatchAttr(attr)) continue;
      const attrs = this.before.get(el) ?? new Map<PatchAttr, string | null>();
      if (!attrs.has(attr)) {
        const clean = this.baseline(el, attr);
        attrs.set(attr, clean === undefined ? r.oldValue : clean);
      }
      this.before.set(el, attrs);
    }
  }

  private addressFor(svg: SVGSVGElement, el: Element): Address | undefined {
    if (!this.addresses.has(el)) this.addresses.set(el, addressOf(svg, el));
    return this.addresses.get(el);
  }
}
