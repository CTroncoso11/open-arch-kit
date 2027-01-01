import render from 'dom-serializer';
import { compile } from 'css-select';
import { parse as parseSelector, type Selector } from 'css-what';
import { isTag, isText, type ChildNode, type Element } from 'domhandler';
import { parseDocument } from 'htmlparser2';
import { keepSafe, placeIn, placeOfRoot, type Place } from './part-place.js';

interface Declaration {
  name: string;
  value: string;
  isImportant: boolean;
}

interface Rule {
  matches: (element: Element) => boolean;
  weight: number;
  declarations: Declaration[];
}

type Values = ReadonlyMap<string, string>;

/** What only a browser does with a drawing, and has no place in a still one. */
const LEFT_OUT = /^(?:animation|transition|cursor|pointer-events|content|box-sizing|margin|padding|-webkit-)/;
/** The only images that are drawn: the ones inside the file. Anything else would be an address or a file of the server. */
const INSIDE = /^(?:data:image\/|#)/i;
const DEEPEST_VAR = 20;

const declarationsOf = (body: string): Declaration[] =>
  body.split(/;(?![^(]*\))/).flatMap((line) => {
    const at = line.indexOf(':');
    if (at < 0) return [];
    const name = line.slice(0, at).trim();
    const value = line.slice(at + 1).trim();
    if (LEFT_OUT.test(name) || !value) return [];
    const plain = value.replace(/\s*!important$/, '');
    return [{ name, value: plain, isImportant: plain !== value }];
  });

/** The weight of a selector as CSS counts it: ids, then classes and attributes, then names. */
function weightOf(tokens: readonly Selector[]): number {
  return tokens.reduce((sum, token) => {
    if (token.type === 'attribute') return sum + (token.name === 'id' && token.action === 'equals' ? 10_000 : 100);
    if (token.type === 'tag') return sum + 1;
    if (token.type !== 'pseudo') return sum;
    if (token.name === 'where') return sum;
    return sum + (Array.isArray(token.data) ? Math.max(0, ...token.data.map(weightOf)) : 100);
  }, 0);
}

/** The rules of a theme, without the ones that depend on a screen (`@media`) or only move things (`@keyframes`). */
export function rulesOf(css: string): Rule[] {
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[^{;]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  return [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, selectors = '', body = '']) => {
      const declarations = declarationsOf(body);
      if (declarations.length === 0) return [];
      return parseSelector(selectors.trim())
        .filter((selector) => !selector.some(({ type }) => type === 'pseudo-element'))
        .map((selector) => ({ matches: compile<ChildNode, Element>([selector], { xmlMode: true }), weight: weightOf(selector), declarations }));
    })
    .sort((a, b) => a.weight - b.weight);
}

/** `value` with each `var(--x, other)` changed by what it stands for; undefined when one has nothing. */
function filled(value: string, vars: Values, depth = 0): string | undefined {
  const start = value.indexOf('var(');
  if (start < 0) return value;
  if (depth > DEEPEST_VAR) return undefined;
  let open = 0;
  let end = start + 3;
  do {
    if (value[end] === '(') open += 1;
    if (value[end] === ')') open -= 1;
    end += 1;
  } while (open > 0 && end < value.length);
  const inner = value.slice(start + 4, end - 1);
  const comma = inner.indexOf(',');
  const name = (comma < 0 ? inner : inner.slice(0, comma)).trim();
  const found = vars.get(name) ?? (comma < 0 ? undefined : inner.slice(comma + 1).trim());
  return found === undefined ? undefined : filled(`${value.slice(0, start)}${found}${value.slice(end)}`, vars, depth + 1);
}

function valuesFor(element: Element, rules: readonly Rule[]): Map<string, string> {
  const matched = rules.filter(({ matches }) => matches(element)).flatMap(({ declarations }) => declarations);
  const all = [...matched, ...declarationsOf(element.attribs.style ?? '')];
  const values = new Map<string, string>();
  for (const isImportant of [false, true]) for (const line of all) if (line.isImportant === isImportant) values.set(line.name, line.value);
  return values;
}

const isForeignImage = ({ name, attribs }: Element): boolean => ['image', 'feImage', 'use'].includes(name) && !INSIDE.test((attribs.href ?? attribs['xlink:href'] ?? '#').trim());

/** Returns false when the image, which has only a part of the drawing, does not show the element. */
function flatten(element: Element, rules: readonly Rule[], inherited: Values, isUpper: boolean, outer?: Place): boolean {
  const place = outer && placeIn(outer, element);
  if (outer && !place) return false;
  const values = valuesFor(element, rules);
  if (place && !keepSafe(element, values, place)) return false;
  const vars = new Map(inherited);
  for (const [name, value] of values) if (name.startsWith('--')) vars.set(name, value);
  const lines: string[] = [];
  for (const [name, value] of values) {
    if (name.startsWith('--') || name === 'text-transform') continue;
    const plain = filled(value, vars);
    if (plain !== undefined) lines.push(`${name}:${plain}`);
  }
  for (const [name, value] of Object.entries(element.attribs)) {
    if (name !== 'style' && value.includes('var(')) element.attribs[name] = filled(value, vars) ?? '';
  }
  delete element.attribs.style;
  if (lines.length > 0) element.attribs.style = lines.join(';');
  const transform = values.get('text-transform');
  const isUpperHere = transform === undefined ? isUpper : transform === 'uppercase';
  element.children = element.children.filter((child) => {
    if (!isTag(child)) return true;
    return child.name !== 'style' && child.name !== 'script' && !isForeignImage(child) && flatten(child, rules, vars, isUpperHere, child.name === 'defs' ? undefined : place);
  });
  if (isUpperHere) for (const child of element.children) if (isText(child)) child.data = child.data.toUpperCase();
  return true;
}

const cssOf = (nodes: readonly ChildNode[]): string => nodes.map((node) => (isText(node) ? node.data : 'children' in node ? cssOf(node.children) : '')).join('');

const themes = new Map<string, Rule[]>();
/** The files of a look share a few forms of the theme: enough for all of them, and never without an end. */
const MAX_THEMES = 64;

function themeRules(css: string): Rule[] {
  const known = themes.get(css);
  if (known) return known;
  if (themes.size >= MAX_THEMES) themes.clear();
  const rules = rulesOf(css);
  themes.set(css, rules);
  return rules;
}

/**
 * A drawing with its theme inside (`standaloneSvg`) as an SVG that needs no style sheet: each element carries its own
 * values. For who draws an SVG without a browser and does not know variables or the newer selectors. With `isPart`,
 * its `viewBox` shows only a part of what is drawn.
 */
export function plainSvg(svg: string, isPart = false): string {
  const document = parseDocument(svg, { xmlMode: true });
  const root = document.children.find(isTag);
  if (!root) throw new Error('The drawing is not an SVG.');
  const style = root.children.find((child) => isTag(child) && child.name === 'style');
  const [x = 0, y = 0, w = 0, h = 0] = (root.attribs.viewBox ?? '').split(/[\s,]+/).map(Number);
  flatten(root, themeRules(style ? cssOf([style]) : ''), new Map(), false, isPart ? placeOfRoot({ x, y, w, h }) : undefined);
  return render(root, { xmlMode: true });
}
