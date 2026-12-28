import { z } from 'zod';
import { convertTexts } from '../../i18n/convert.js';
import { isGraphKind } from 'oak-format/engine/model/graph-keys.js';
import { definitionsOf, inOrder } from 'oak-format/engine/model/look/definitions.js';
import { expandFour, expansionOf } from 'oak-format/engine/model/four/expand.js';
import { lookElements, type LookElement } from 'oak-format/engine/model/look/elements.js';
import { classNames, lookOrigins, type Origin } from 'oak-format/engine/model/look/resolve.js';
import { takeId } from 'oak-format/engine/model/ids.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { BORDER_WIDTH, paintHex, weightPx } from 'oak-format/engine/render/paint.js';
import { EdgeKindSchema, EdgeMarkerSchema, NodePaintShape, TextStyleShape, type EdgeWeight, type Font } from 'oak-format/engine/specs/common.js';
import type { DiagramSpec } from 'oak-format/engine/types.js';
import { MERMAID_DASH, type Losses } from '../shared.js';
import { MermaidIds, type LookMode } from './common.js';
import { linkEnds, movesDashes } from './links.js';

const BoxLookSchema = z.object({ ...NodePaintShape, ...TextStyleShape });
type BoxLook = z.infer<typeof BoxLookSchema>;

/** What goes to the text of a file without `format`. */
const OWN_KEYS = ['fill', 'stroke', 'textColor', 'opacity', 'weight', 'line'] as const satisfies readonly (keyof BoxLook)[];
/** The fields of a box and of a link that Mermaid has a property for. */
const BOX_KEYS = [...OWN_KEYS, 'dash', 'radius', 'fontSize', 'font'] as const satisfies readonly (keyof BoxLook)[];
const LINK_KEYS = ['color', 'weight', 'line', 'dash', 'opacity'] as const;

type BoxKey = (typeof BOX_KEYS)[number];

interface Holds {
  box: readonly BoxKey[];
  links: boolean;
  /** Its grammar refuses a decimal point. */
  whole?: boolean;
}
/** Which look the text of each type can hold; the other types take none. */
const HOLDS: Partial<Record<DiagramSpec['type'], Holds>> = {
  flow: { box: BOX_KEYS, links: true },
  architecture: { box: BOX_KEYS, links: true },
  state: { box: BOX_KEYS, links: false },
  class: { box: BOX_KEYS.filter((key) => key !== 'radius'), links: false },
  er: { box: ['fill', 'stroke', 'textColor', 'weight', 'fontSize', 'font'], links: false, whole: true },
};

const has = <K extends string>(look: { [key in K]?: unknown }, keys: readonly K[]): boolean => keys.some((key) => look[key] !== undefined);
export const hasBoxStyle = (box: BoxLook, mode: LookMode): boolean => has(box, mode === 'styles' ? BOX_KEYS : OWN_KEYS);

/** Words of the Mermaid grammars that cannot name a class. */
const RESERVED = ['default', 'style', 'class', 'classdef', 'cssclass', 'linkstyle', 'end', 'graph', 'flowchart', 'subgraph', 'click', 'call', 'callback', 'href', 'link', 'interpolate', 'note', 'namespace', 'o'];
const RESERVED_HERE: Partial<Record<DiagramSpec['type'], readonly string[]>> = { er: ['one', 'many', 'to', 'erdiagram'] };

const FAMILIES: Record<Font, string> = { sans: 'sans-serif', serif: 'serif', mono: 'monospace', hand: 'cursive' };

const borderPx = (weight: EdgeWeight): number => weightPx(weight, BORDER_WIDTH);
/** The nearest whole number that can still be seen. */
const wholePx = (n: number): number => Math.max(1, Math.round(n));

function boxCss({ fill, stroke, textColor, opacity, weight, line, dash, radius, fontSize, font }: BoxLook, whole: boolean): string[] {
  const px = (n: number): string => `${whole ? wholePx(n) : n}px`;
  const dashes = dash?.join(' ') ?? (line && MERMAID_DASH[line]);
  const found: [property: string, value: string | number | undefined][] = [
    ['fill', paintHex(fill)],
    ['stroke', paintHex(stroke)],
    ['color', paintHex(textColor)],
    ['opacity', opacity],
    ['stroke-width', weight && px(borderPx(weight))],
    ['stroke-dasharray', dashes],
    ['rx', radius === undefined ? undefined : px(radius)],
    ['ry', radius === undefined ? undefined : px(radius)],
    ['font-size', fontSize && px(fontSize)],
    ['font-family', font && FAMILIES[font]],
  ];
  return found.flatMap(([property, value]) => (value === undefined ? [] : [`${property}:${value}`]));
}

const LinkSchema = z.object({ kind: EdgeKindSchema.catch('flow'), start: EdgeMarkerSchema.optional().catch(undefined), end: EdgeMarkerSchema.optional().catch(undefined) });

/** Whether the text of a link has this field, among all of its look. */
function linkHolds(key: string, look: Record<string, unknown>): boolean {
  if (key === 'start' || key === 'end') return linkEnds(LinkSchema.parse(look))[key] === look[key];
  if (key === 'motion') return movesDashes(look) || look.motion === 'none';
  if (key === 'speed') return movesDashes(look);
  return LINK_KEYS.some((k) => k === key);
}
/** Whether a link has something that only a flowchart can say. */
export const hasLinkStyle = (link: object): boolean => {
  const look: Record<string, unknown> = { ...link };
  return Object.keys(look).some((key) => look[key] !== undefined && (key === 'motion' ? movesDashes(look) : linkHolds(key, look)));
};

interface Rule {
  selector: string;
  css: string[];
}

/** The styles of a document as Mermaid writes them. `raw` is the document as the person wrote it, with its names. */
export class MermaidLook {
  readonly mode: LookMode;
  private readonly holds: Holds | undefined;
  /** With its templates and its packages opened: Mermaid has none of them. */
  private readonly raw: JsonObject | undefined;

  constructor(
    private readonly kind: DiagramSpec['type'],
    written: JsonObject | undefined,
  ) {
    this.raw = written && expandFour(written);
    this.holds = HOLDS[kind];
    this.mode = written === undefined ? 'none' : written.format !== undefined ? 'styles' : this.holds && !this.holds.whole ? 'own' : 'none';
  }

  /** The lines that give each box its classes, define them, and write what a box says by itself. */
  lines(ids: MermaidIds, losses: Losses): string[] {
    const { raw, kind } = this;
    if (raw === undefined || this.mode === 'none') return [];
    const boxes = lookElements(raw).flatMap(({ role, element }) =>
      role === 'node' && typeof element.id === 'string' && !this.isPoint(element) ? [{ id: ids.get(element.id), element, classes: classNames(element) }] : [],
    );
    const rules = this.rules(raw);
    const named = rules.flatMap(({ selector }) => (selector === 'node' ? [] : [selector.slice(1)]));
    // Mermaid refuses `classDef default` in a state diagram, so its boxes take the base style as one class more.
    const base = kind === 'state' ? takeId('node', new Set(named)) : undefined;
    const names = new MermaidIds(base === undefined ? named : [base, ...named], [...RESERVED, ...(RESERVED_HERE[kind] ?? [])]);
    const nameOf = (selector: string): string => (selector !== 'node' ? names.get(selector.slice(1)) : base === undefined ? 'default' : names.get(base));
    const uses = rules.flatMap(({ selector }) => {
      if (selector === 'node' && base === undefined) return [];
      const users = boxes.filter(({ classes }) => selector === 'node' || classes.includes(selector.slice(1))).map(({ id }) => id);
      if (users.length === 0) return [];
      return [kind === 'class' ? `cssClass "${users.join(',')}" ${nameOf(selector)}` : `class ${users.join(',')} ${nameOf(selector)}`];
    });
    const own = boxes.flatMap(({ id, element }) => {
      const css = this.css(raw, element, (origin) => origin.from === 'own');
      return css.length > 0 ? [`style ${id} ${this.join(css)}`] : [];
    });
    names.report(losses, convertTexts().mermaidStyles.renamed);
    return [...uses, ...rules.map(({ selector, css }) => `classDef ${nameOf(selector)} ${this.join(css)}`), ...own];
  }

  /** One loss with every property of the look that the text does not have, also those of a style that nobody uses. */
  reportLost(losses: Losses): void {
    if (this.raw === undefined || this.mode !== 'styles' || !isGraphKind(this.kind)) return;
    const lost = new Set<string>();
    const rounded = new Set<string>();
    for (const selector of Object.keys(definitionsOf(this.raw).styles)) {
      if (!selector.startsWith('.')) continue;
      const element: JsonObject = { class: selector.slice(1) };
      for (const [key, origin] of Object.entries(lookOrigins(this.raw, element, 'node'))) {
        if (!this.isOf(origin, selector)) continue;
        if (!this.passes({ role: 'node', element }, key, {})) lost.add(key);
        else if (this.rounds(key, origin.value)) rounded.add(key);
      }
    }
    for (const item of lookElements(this.raw)) {
      if (item.role === 'shape' || item.role === 'arrow') continue;
      const point = this.isPoint(item.element);
      const origins = lookOrigins(this.raw, item.element, item.role);
      const look = { ...item.element, ...Object.fromEntries(Object.entries(origins).map(([key, { value }]) => [key, value])) };
      for (const [key, origin] of Object.entries(origins)) {
        const isDefault = (key === 'route' && origin.value === 'ortho') || (point && this.isOf(origin, 'node'));
        if (isDefault) continue;
        if (!this.passes(item, key, look)) lost.add(key);
        else if (this.rounds(key, origin.value)) rounded.add(key);
      }
      if (item.role === 'node' && item.element.rotate !== undefined) lost.add('rotate');
    }
    if (rounded.size > 0) losses.add(convertTexts().mermaidStyles.rounded([...rounded].join(', ')));
    if (lost.size > 0) losses.add(convertTexts().mermaidStyles.lost([...lost].join(', ')));
  }

  /** Whether a style of the opened document gives a value; one of a package has another name there. */
  private isOf(origin: Origin, selector: string): boolean {
    const given = this.raw && expansionOf(this.raw)?.packageStyles.get(selector);
    if (given) return origin.from === 'package' && origin.package === given.package && origin.selector === given.selector;
    return origin.from === 'style' && origin.selector === selector;
  }

  /** The start and the end of a state diagram are `[*]`, which takes no style. */
  private isPoint(element: JsonObject): boolean {
    return this.kind === 'state' && (element.kind === 'start' || element.kind === 'end');
  }

  private passes({ role, element }: Pick<LookElement, 'role' | 'element'>, key: string, look: JsonObject): boolean {
    if (!this.holds) return false;
    if (role === 'node') return !this.isPoint(element) && this.holds.box.some((k) => k === key);
    return role === 'edge' && this.holds.links && linkHolds(key, look);
  }

  private rounds(key: string, value: Json): boolean {
    if (!this.holds?.whole || (key !== 'weight' && key !== 'fontSize')) return false;
    const { weight, fontSize } = BoxLookSchema.partial().safeParse({ [key]: value }).data ?? {};
    const px = weight === undefined ? fontSize : borderPx(weight);
    return px !== undefined && wholePx(px) !== px;
  }

  /** The styles that say something Mermaid can hold about a box, from the weakest to the strongest. */
  private rules(raw: JsonObject): Rule[] {
    const selectors = inOrder(definitionsOf(raw).styles).flatMap(([selector]) => (selector.startsWith('.') ? [selector] : []));
    return ['node', ...selectors].flatMap((selector) => {
      const css = this.css(raw, selector === 'node' ? {} : { class: selector.slice(1) }, (origin) => this.isOf(origin, selector));
      return css.length > 0 ? [{ selector, css }] : [];
    });
  }

  private css(raw: JsonObject, element: JsonObject, take: (origin: Origin) => boolean): string[] {
    const all = lookOrigins(raw, element, 'node');
    const keys: readonly string[] = this.mode === 'styles' ? (this.holds?.box ?? []) : OWN_KEYS;
    const found = Object.entries(all).flatMap(([key, origin]): [string, Json][] => (keys.includes(key) && take(origin) ? [[key, origin.value]] : []));
    return boxCss(BoxLookSchema.safeParse(Object.fromEntries(found)).data ?? {}, this.holds?.whole === true);
  }

  /** The grammar of the class diagrams does not take a hyphen in the first property. */
  private join(css: string[]): string {
    return [...(this.kind === 'class' && /^[a-z]+-/.test(css[0] ?? '') ? ['cursor:default'] : []), ...css].join(',');
  }
}
