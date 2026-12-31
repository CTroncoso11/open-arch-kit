import type { Box } from 'oak-format/engine/model/model.js';
import { FONT_STACK, LINE_RATIO, textLook } from 'oak-format/engine/render/text-style.js';
import type { TextAlign, TextStyle, TextVAlign } from 'oak-format/engine/specs/style.js';
import type { ScreenRect } from './InlineTextEditor';
import type { Turned } from './turn';
import type { Insets } from '../../store/ui';
import { NO_INSETS } from './view';
import { SEL } from './svg-names';

const TRANSFORMS = ['none', 'uppercase', 'lowercase', 'capitalize'] as const;
type TextTransform = (typeof TRANSFORMS)[number];

/** How the text being edited is drawn, in file units: the editor multiplies sizes by the zoom. */
interface TextBoxLook {
  family: string;
  size: number;
  weight: string;
  italic: boolean;
  /** CSS `letter-spacing` and `text-transform` of the rendered text (titles are drawn spaced out in capitals). */
  letterSpacing: string;
  transform: TextTransform;
  color: string;
  /** Outline drawn under the glyphs (edge labels keep a paper-coloured halo over the line), width in file units. */
  halo: { color: string; width: number } | undefined;
  lineHeight: number;
  align: TextAlign;
  valign: TextVAlign;
  /** Gap between the element's box and its text on the side it is aligned to, mirrored on the other side (the renderer pads both). */
  inset: Insets;
}

/** An inline editor laid exactly over an element: its box on screen and the look of its rendered text. */
export interface Inplace {
  rect: ScreenRect;
  zoom: number;
  /** Degrees the editor is turned around its centre, with its element. */
  turn?: number;
  look: TextBoxLook;
  /** Screen height the editor may grow to around the middle of `rect` as lines wrap (edge labels); fixed to `rect` without it. */
  maxHeight?: number;
}

/** Where an element's text is edited: its box, the lines of the label (they give the look, and hide under the editor) and the other texts of the element, which fade. */
export interface TextArea {
  box: Turned;
  texts: readonly SVGTextElement[];
  around: readonly SVGTextElement[];
  /** Height (file units) the editor may grow to as lines wrap. */
  grow?: number;
}

/** Size of the main label of the theme, used when the element shows no text yet. */
const BASE_SIZE = 11.5;
const INK = '#1e1a16';

const squash = (s: string): string => s.replace(/\s+/g, '');

/** The run of consecutive `<text>` lines that spells `label` (the renderer wraps it into one `<text>` per line, and cuts with `…` what does not fit). */
export function labelTexts(candidates: readonly SVGTextElement[], label: string): SVGTextElement[] {
  const want = squash(label);
  if (want === '') return [];
  for (let i = 0; i < candidates.length; i++) {
    let acc = '';
    for (let j = i; j < candidates.length; j++) {
      acc += squash(candidates[j]?.textContent ?? '');
      if (acc === want || (acc.length > 1 && acc.endsWith('…') && want.startsWith(acc.slice(0, -1)))) return candidates.slice(i, j + 1);
      if (!want.startsWith(acc)) break;
    }
  }
  return [];
}

export const textsIn = (el: Element): SVGTextElement[] => [...el.querySelectorAll<SVGTextElement>('text')];

/** The `<text>` lines of the piece at `path`: some have two groups, one under the others and one over them. */
export const pieceTexts = (svg: SVGSVGElement, path: string): SVGTextElement[] => [...svg.querySelectorAll(`${SEL.node}[data-path="${CSS.escape(path)}"]`)].flatMap(textsIn);

/** The `<text>` lines of `label` inside `group`. */
export const groupLabelTexts = (group: Element | null, label: string): SVGTextElement[] => (group ? labelTexts(textsIn(group), label) : []);

const geometry = (t: SVGTextElement): DOMRect | undefined => (typeof t.getBBox === 'function' ? t.getBBox() : undefined);

/** `<text>` lines of the whole sheet whose middle falls inside `area` (titles drawn outside their group). */
export function textsWithin(svg: SVGSVGElement, area: Box): SVGTextElement[] {
  return textsIn(svg).filter((t) => {
    const g = geometry(t);
    if (!g) return false;
    const cx = g.x + g.width / 2;
    const cy = g.y + g.height / 2;
    return cx >= area.x && cx <= area.x + area.w && cy >= area.y && cy <= area.y + area.h;
  });
}

/** Union of the boxes of `texts`, in file units; undefined without layout (tests) or without text. */
export function textsBox(texts: readonly SVGTextElement[]): Box | undefined {
  const boxes = texts.map(geometry).filter((g): g is DOMRect => g !== undefined && (g.width > 0 || g.height > 0));
  if (boxes.length === 0) return undefined;
  const x = Math.min(...boxes.map((g) => g.x));
  const y = Math.min(...boxes.map((g) => g.y));
  return { x, y, w: Math.max(...boxes.map((g) => g.x + g.width)) - x, h: Math.max(...boxes.map((g) => g.y + g.height)) - y };
}

/** Exact screen box of `box` at the current pan and zoom. */
export function screenRect(svg: SVGSVGElement, box: Box): { rect: ScreenRect; zoom: number } | undefined {
  const m = svg.getScreenCTM();
  if (!m) return undefined;
  const zoom = Math.hypot(m.a, m.b);
  return { rect: { left: m.a * box.x + m.e, top: m.d * box.y + m.f, width: box.w * zoom, height: box.h * zoom }, zoom };
}

const num = (v: string | null | undefined): number | undefined => {
  const n = Number.parseFloat(v ?? '');
  return Number.isFinite(n) ? n : undefined;
};

const ALIGN_OF_ANCHOR: Record<string, TextAlign> = { start: 'left', middle: 'center', end: 'right' };

/** Which side a block sits on, from its gaps to both edges of a span `extent` long. */
function side<T>(before: number, after: number, extent: number, [start, middle, end]: readonly [T, T, T]): T {
  if (Math.abs(before - after) <= Math.max(3, extent * 0.1)) return middle;
  return before < after ? start : end;
}

/** Lines that share one x and one anchor say their alignment; a lone line only says it through its position. */
function anchoredAlign(texts: readonly SVGTextElement[]): TextAlign | undefined {
  if (texts.length < 2) return undefined;
  const xs = new Set(texts.map((t) => t.getAttribute('x')));
  const anchors = new Set(texts.map((t) => t.getAttribute('text-anchor') ?? 'start'));
  const [anchor] = anchors;
  return xs.size === 1 && anchors.size === 1 && anchor !== undefined ? ALIGN_OF_ANCHOR[anchor] : undefined;
}

function lineHeightOf(texts: readonly SVGTextElement[], size: number): number {
  const first = num(texts[0]?.getAttribute('y'));
  const last = num(texts[texts.length - 1]?.getAttribute('y'));
  return texts.length > 1 && first !== undefined && last !== undefined && last > first ? (last - first) / (texts.length - 1) : size * LINE_RATIO;
}

function insetsOf(box: Box, block: Box, lead: number, align: TextAlign, valign: TextVAlign): Insets {
  const left = block.x - box.x;
  const right = box.x + box.w - (block.x + block.w);
  const top = block.y - lead - box.y;
  const bottom = box.y + box.h - (block.y + block.h + lead);
  const dx = left - right;
  const dy = top - bottom;
  const near = Math.min(left, right);
  const nearY = Math.min(top, bottom);
  return {
    left: Math.max(0, align === 'left' ? left : align === 'center' ? dx : near),
    right: Math.max(0, align === 'right' ? right : align === 'center' ? -dx : near),
    top: Math.max(0, valign === 'top' ? top : valign === 'middle' ? dy : nearY),
    bottom: Math.max(0, valign === 'bottom' ? bottom : valign === 'middle' ? -dy : nearY),
  };
}

const paint = (v: string | undefined): string | undefined => (v && /^(#|rgb|hsl)/.test(v) ? v : undefined);

function haloOf(face: CSSStyleDeclaration | undefined): TextBoxLook['halo'] {
  const color = paint(face?.stroke);
  const width = num(face?.strokeWidth);
  return color && width && face?.paintOrder.startsWith('stroke') ? { color, width } : undefined;
}

/**
 * The look of the rendered `texts` of an element in `box`: family, size, weight and colour as the browser computed them,
 * alignment from where the lines sit (or from `style` when it sets one). Without rendered text, the spec's `style`.
 */
export function measureLook(svg: SVGSVGElement, texts: readonly SVGTextElement[], box: Box, style: TextStyle): TextBoxLook {
  const spec = textLook(style, BASE_SIZE);
  const view = svg.ownerDocument.defaultView;
  const first = texts[0];
  const face = first && view ? view.getComputedStyle(first.querySelector('tspan') ?? first) : undefined;
  const size = num(face?.fontSize) ?? BASE_SIZE * spec.k;
  const lineHeight = lineHeightOf(texts, size);
  const block = textsBox(texts);
  const firstBox = first && geometry(first);
  const lead = firstBox ? (lineHeight - firstBox.height) / 2 : 0;
  const align = style.align ?? anchoredAlign(texts) ?? (block ? side(block.x - box.x, box.x + box.w - block.x - block.w, box.w, ['left', 'center', 'right'] as const) : 'center');
  const valign = style.valign ?? (block ? side(block.y - lead - box.y, box.y + box.h - block.y - block.h - lead, box.h, ['top', 'middle', 'bottom'] as const) : 'middle');
  const ink = view?.getComputedStyle(svg).getPropertyValue('--ink').trim();
  return {
    family: face?.fontFamily || spec.family || FONT_STACK.sans,
    size,
    weight: face?.fontWeight || '400',
    italic: face?.fontStyle === 'italic',
    letterSpacing: face?.letterSpacing || 'normal',
    transform: TRANSFORMS.find((t) => t === face?.textTransform) ?? 'none',
    color: paint(face?.fill) ?? spec.color ?? (ink || INK),
    halo: haloOf(face),
    lineHeight,
    align,
    valign,
    inset: block ? insetsOf(box, block, lead, align, valign) : NO_INSETS,
  };
}

/** Upside down nobody can write: past a quarter turn the editor stays upright, over the middle of its element. */
const readable = (turn: number): boolean => turn <= 90 || turn >= 270;

/** The editor over the area's box, turned with it, in the look of its label lines; `mask` hides those lines while it is open, and fades the rest. */
export function layOver(svg: SVGSVGElement, mask: TextMask, area: TextArea, style: TextStyle): { box: Box; place: Inplace } | undefined {
  const { box: { turn = 0, ...box }, texts, around, grow } = area;
  const screen = screenRect(svg, box);
  if (!screen) return undefined;
  // With no line known as the one that is written, any of them can be under the editor.
  if (texts.length > 0) mask.hide(texts, around);
  else mask.hide(around);
  const look = measureLook(svg, texts, box, style);
  return { box, place: { ...screen, ...(turn !== 0 && readable(turn) ? { turn } : {}), look, ...(grow === undefined ? {} : { maxHeight: Math.max(box.h, grow) * screen.zoom }) } };
}

const sameFlat = <T extends object>(a: T, b: T): boolean => (Object.keys(a) as (keyof T)[]).every((k) => a[k] === b[k]);

/** Same box and same placement on screen, so a relayout has nothing to update. */
export const samePlace = (a: { box: Box; place: Inplace }, b: { box: Box; place: Inplace }): boolean => {
  const { inset: ia, halo: ha, ...la } = a.place.look;
  const { inset: ib, halo: hb, ...lb } = b.place.look;
  return sameFlat(a.box, b.box) && sameFlat(a.place.rect, b.place.rect) && a.place.zoom === b.place.zoom && a.place.turn === b.place.turn && a.place.maxHeight === b.place.maxHeight && sameFlat(la, lb) && sameFlat(ia, ib) && ha?.color === hb?.color && ha?.width === hb?.width;
};

/** The texts around the one that is written: seen, but behind it. */
const FADED = '0.35';

interface Masked {
  el: SVGTextElement;
  /** Its own opacity, when it is only faded. */
  opacity: string | undefined;
}

/** Hides the rendered lines of the text being edited, so only the editor shows it, and fades the texts around it; `show` puts them back. */
export class TextMask {
  private masked: Masked[] = [];

  hide(texts: readonly SVGTextElement[], around: readonly SVGTextElement[] = []): void {
    const faded = around.filter((t) => !texts.includes(t));
    const all = [...texts, ...faded];
    if (all.length === this.masked.length && all.every((t, i) => t === this.masked[i]?.el && (i >= texts.length) === (this.masked[i]?.opacity !== undefined))) return;
    this.show();
    for (const t of texts) t.style.visibility = 'hidden';
    this.masked = [...texts.map((el) => ({ el, opacity: undefined })), ...faded.map((el) => ({ el, opacity: el.style.opacity }))];
    for (const t of faded) t.style.opacity = FADED;
  }

  show(): void {
    for (const { el, opacity } of this.masked) {
      if (opacity === undefined) el.style.removeProperty('visibility');
      else el.style.opacity = opacity;
    }
    this.masked = [];
  }
}
