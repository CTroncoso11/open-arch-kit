import { convertTexts } from '../../i18n/convert.js';
import type { Font } from 'oak-format/engine/specs/style.js';
import { isDash, valueProblem } from 'oak-format/engine/model/look/table.js';
import { LOOK_LIMIT, type Definitions, type StyleRule } from 'oak-format/engine/specs/look.js';
import { cssHex } from 'oak-format/engine/model/css-colors.js';
import { Steps } from '../growth.js';
import { IdPool, MERMAID_DASH, type Losses, pick, withoutMarks } from '../shared.js';

type Value = string | number | number[];
export type Look = Record<string, Value>;
type Read = (value: string) => Look | undefined;

const toNumber = (value: string): number | undefined => (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) ? Number(value) : undefined);
const pixels = (value: string): number | undefined => toNumber(value.endsWith('px') ? value.slice(0, -2).trimEnd() : value);

const as =
  (field: string, read: (value: string) => Value | undefined): Read =>
  (value) => {
    const found = read(value);
    return found === undefined ? undefined : { [field]: found };
  };

/** A first dash this short is a dot. */
const DOT_MAX = 2;
const nearestLine = (dash: readonly number[]): Look => ({ line: (dash[0] ?? 0) <= DOT_MAX ? 'dotted' : 'dashed' });

const hasDashing = ({ line, dash }: Look): boolean => line !== undefined || dash !== undefined;
/** Puts a look on top of another; of a line and a dash only the last one counts. */
function cover(below: Look, above: Look): Look {
  if (hasDashing(above)) {
    delete below.line;
    delete below.dash;
  }
  return Object.assign(below, above);
}

const LINES = ['dashed', 'dotted'] as const;
/** The line of Oak that has this dash, or the dash with its own numbers. */
const dashes: Read = (value) => {
  if (value === 'none') return { line: 'solid' };
  const parts = value.split(/[\s,]+/).flatMap((part) => pixels(part) ?? []);
  if (parts.length !== value.split(/[\s,]+/).length) return undefined;
  if (parts.every((part) => part === 0)) return { line: 'solid' };
  const line = LINES.find((name) => MERMAID_DASH[name] === parts.join(' '));
  if (line) return { line };
  const dash = parts.length === 1 ? [...parts, ...parts] : parts;
  return isDash(dash) ? { dash } : nearestLine(dash);
};

const FAMILIES: [Font, RegExp][] = [
  ['mono', /mono|courier|consolas|menlo/],
  ['hand', /cursive|comic|hand/],
  ['sans', /sans|arial|helvetica|verdana|tahoma|trebuchet|segoe|roboto|system-ui/],
  ['serif', /serif|georgia|times|garamond|cambria/],
];
const family = (value: string): Font | undefined => value.split(',').flatMap((name) => FAMILIES.find(([, known]) => known.test(name))?.[0] ?? [])[0];

const STROKE: Record<string, Read> = {
  'stroke-width': as('weight', pixels),
  'stroke-dasharray': dashes,
  opacity: as('opacity', toNumber),
};
const PROPERTIES: Record<'node' | 'edge', Record<string, Read>> = {
  node: {
    fill: as('fill', cssHex),
    stroke: as('stroke', cssHex),
    color: as('textColor', cssHex),
    rx: as('radius', pixels),
    ry: as('radius', pixels),
    'font-size': as('fontSize', pixels),
    'font-family': as('font', family),
    ...STROKE,
  },
  edge: { stroke: as('color', cssHex), ...STROKE },
};
/** What changes nothing in a drawing. */
const SILENT = { node: /^cursor:/, edge: /^(?:cursor:|fill:none$)/ };

/** `fill:#f9f,stroke:rgb(1,2,3)` as pairs: a piece without a name is the rest of the value before it. */
function declarations(css: string): [name: string, value: string][] {
  const out: [string, string][] = [];
  for (const piece of css.toLowerCase().replaceAll('\\,', ' ').split(/[,;]/)) {
    const colon = piece.indexOf(':');
    const last = out.at(-1);
    if (colon > 0) out.push([piece.slice(0, colon).trim(), piece.slice(colon + 1)]);
    else if (last && piece.trim()) last[1] += `,${piece}`;
  }
  return out.map(([name, value]) => [name, value.replace('!important', '').trim()]);
}

const STYLE_NAME_MAX = 40;
const STATEMENT = /^(classDef|class|cssClass|style|linkStyle)\s+(\S.*)$/s;
/** `a, b rest`: a list of names and what they get. */
const LIST = /^((?:[^\s,]+\s*,\s*)*[^\s,]+)\s+(\S.*)$/s;
const INTERPOLATE = /^interpolate\s+\S+\s*(.*)$/s;

/** `:::name` after a box; the arrow of `a:::name-->b` is not part of the name. */
export const CLASS_REF = String.raw`:::([\w\u00C0-\uFFFF]+(?:-[\w\u00C0-\uFFFF]+)*)`;

const words = (list: string): string[] => list.split(/[\s,;"]+/).filter(Boolean);

/** The styles of a Mermaid text. Statements come in any order, so ask for the look of a box or a link after reading all of them. */
export class MermaidStyles {
  private readonly names = new IdPool();
  /** By their name in Mermaid. */
  private readonly classes = new Map<string, { name: string; look: Look }>();
  private readonly base: Record<'node' | 'edge', Look> = { node: {}, edge: {} };
  private readonly uses = new Map<string, Set<string>>();
  private readonly boxes = new Map<string, Look>();
  private readonly links = new Map<string, Look>();
  private readonly lost = new Set<string>();
  private readonly steps = new Steps();

  constructor(private readonly losses: Losses) {}

  /** Reads a statement about styles; false when it is about something else. `apply` is the word that gives a class to a box. */
  read(statement: string, apply: 'class' | 'cssClass' = 'class'): boolean {
    const [, word = '', rest = ''] = STATEMENT.exec(statement) ?? [];
    if (word === '' || (word !== apply && (word === 'class' || word === 'cssClass'))) return false;
    const [, list = '', text = ''] = LIST.exec(word === apply ? rest.replaceAll('"', '') : rest) ?? [];
    if (list === '') this.losses.skipped(statement);
    else if (word === apply) this.useAll(words(list), words(text));
    else if (word === 'classDef') this.define(words(list), text);
    else if (word === 'style') this.dress(this.boxes, words(list), 'node', text);
    else this.readLinks(words(list), text);
    return true;
  }

  use(target: string, className: string): void {
    this.uses.set(target, (this.uses.get(target) ?? new Set()).add(className));
  }

  private useAll(targets: string[], names: string[]): void {
    this.steps.spend(targets.length * names.length);
    for (const target of targets) for (const name of names) this.use(target, name);
  }

  /** The classes and the own fields of a box, by its name in Mermaid. */
  box(target: string): Record<string, Value | string[]> {
    const names = [...(this.uses.get(target) ?? [])].flatMap((name) => {
      const known = this.classes.get(name);
      if (!known && name !== 'default') return [];
      this.uses.get(target)?.delete(name);
      return known && Object.keys(known.look).length > 0 ? [known.name] : [];
    });
    if (this.uses.get(target)?.size === 0) this.uses.delete(target);
    const [first] = names;
    return { ...(first === undefined ? {} : { class: names.length > 1 ? names : first }), ...this.take(this.boxes, target) };
  }

  /** The own fields of a link, by its place among all of them, over what its arrow draws. */
  link(index: number, drawn: Look = {}): Look {
    const below = Object.entries(drawn).filter(([key]) => (key === 'line' ? !hasDashing(this.base.edge) : this.base.edge[key] === undefined));
    return { ...Object.fromEntries(below), ...this.take(this.links, String(index)) };
  }

  /** The `styles` of the file; nothing when the text has none. */
  definitions(): Partial<Pick<Definitions, 'styles'>> {
    const looks: [string, Look][] = [['node', this.base.node], ['edge', this.base.edge], ...[...this.classes.values()].map(({ name, look }): [string, Look] => [`.${name}`, look])];
    const rules = looks.filter(([, look]) => Object.keys(look).length > 0).map(([selector, look], i): [string, StyleRule] => [selector, { order: i + 1, ...look }]);
    return rules.length > 0 ? { styles: Object.fromEntries(rules) } : {};
  }

  /** Says what was left out. Call it when every box and every link has its look. */
  report(): void {
    const texts = convertTexts().mermaidStyles;
    if (this.lost.size > 0) this.losses.add(texts.properties([...this.lost].join(', ')));
    const used = [...this.uses].flatMap(([target, names]) => [...names].map((name) => ({ target, name })));
    const missing = new Set(used.filter(({ name }) => !this.classes.has(name)).map(({ name }) => name));
    if (missing.size > 0) this.losses.add(texts.missingClasses([...missing].join(', ')));
    const targets = new Set([...used.filter(({ name }) => this.classes.has(name)).map(({ target }) => target), ...this.boxes.keys(), ...[...this.links.keys()].map((i) => `linkStyle ${i}`)]);
    if (targets.size > 0) this.losses.add(texts.otherTargets([...targets].join(', ')));
  }

  private take(from: Map<string, Look>, key: string): Look {
    const look = from.get(key) ?? {};
    from.delete(key);
    return look;
  }

  private define(names: string[], css: string): void {
    const look = this.look('node', css);
    for (const name of names) {
      const known = name === 'default' ? { look: this.base.node } : (this.classes.get(name) ?? this.added(name));
      if (known) cover(known.look, look);
    }
  }

  /** A new class; undefined when no more fit. */
  private added(name: string): { name: string; look: Look } | undefined {
    // Two places of the limit are for the styles of every box and every link.
    if (this.classes.size >= LOOK_LIMIT - 2) {
      this.losses.add(convertTexts().mermaidStyles.limit(LOOK_LIMIT));
      return undefined;
    }
    const known = { name: this.nameOf(name), look: {} };
    this.classes.set(name, known);
    return known;
  }

  private nameOf(raw: string): string {
    const plain = withoutMarks(raw.toLowerCase())
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .join('-');
    const base = plain === '' ? 'c' : /^[a-z]/.test(plain) ? plain : `c-${plain}`;
    const name = base.length > STYLE_NAME_MAX ? undefined : this.names.fresh(base);
    return name !== undefined && name.length <= STYLE_NAME_MAX ? name : this.names.fresh(base.slice(0, STYLE_NAME_MAX - 4));
  }

  private readLinks(targets: string[], text: string): void {
    const curve = INTERPOLATE.exec(text);
    if (curve) this.lost.add('interpolate');
    const css = curve ? (curve[1] ?? '') : text;
    if (targets.includes('default')) cover(this.base.edge, this.look('edge', css));
    this.dress(this.links, targets.filter((target) => target !== 'default'), 'edge', css);
  }

  private dress(into: Map<string, Look>, targets: string[], role: 'node' | 'edge', css: string): void {
    const look = this.look(role, css);
    for (const target of targets) into.set(target, cover(into.get(target) ?? {}, look));
  }

  private look(role: 'node' | 'edge', css: string): Look {
    const out: Look = {};
    for (const [name, text] of declarations(css)) {
      if (SILENT[role].test(`${name}:${text}`)) continue;
      const read = pick(PROPERTIES[role], name);
      const found = Object.entries(read?.(text) ?? {}).filter(([field, value]) => valueProblem(field, value) === undefined);
      if (found.length === 0) this.lost.add(read ? `${name}:${text}` : name);
      cover(out, Object.fromEntries(found));
    }
    return out;
  }
}
