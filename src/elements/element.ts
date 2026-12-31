import { GRAPH_KEYS } from 'oak-format/engine/model/graph-keys.js';
import { overParts, PARTS_MAX, PORT_SIDES, PORTS_MAX, type Part, type TemplatePartKind, type PartPlace, type Parts, type PortSide } from 'oak-format/engine/model/four/parts.js';
import type { Template } from 'oak-format/engine/model/four/types.js';
import { FORMAT_SIX } from 'oak-format/engine/model/look/rules.js';
import { isObject, type Box, type Json, type JsonObject, type Point, type VisualKind } from 'oak-format/engine/model/model.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { definitionsUsed } from '../model/look/uses.js';

/* What the editor and the commands do with an element: a template with parts and ports. */

export const ELEMENT_SIZE = { w: 210, h: 92 } as const;
/** Without a distance of its own, a part stays this far from the edge that it sticks to. */
const USUAL = { x: 12, y: 10 } as const;

const across = (at: PartPlace): 'left' | 'middle' | 'right' => (at.endsWith('left') ? 'left' : at.endsWith('right') ? 'right' : 'middle');
const down = (at: PartPlace): 'top' | 'middle' | 'bottom' => (at.startsWith('top') ? 'top' : at.startsWith('bottom') ? 'bottom' : 'middle');

export const partsIn = (template: JsonObject | undefined): Parts => (isObject(template?.parts) ? (template.parts as Parts) : {});
export const isElement = (template: JsonObject | undefined): boolean => Object.keys(partsIn(template)).length > 0;

/** The part after a move on the drawing: its distances go from the place that it sticks to, inwards. */
export function movedPart(part: Part, { x: dx, y: dy }: Point): Part {
  const at = part.at ?? 'top-left';
  const [h, v] = [across(at), down(at)];
  const x = (part.x ?? (h === 'middle' ? 0 : USUAL.x)) + (h === 'right' ? -dx : dx);
  const y = (part.y ?? (v === 'middle' ? 0 : USUAL.y)) + (v === 'bottom' ? -dy : dy);
  return { ...part, x: Math.round(x), y: Math.round(y) };
}

/** A part sent to another place starts from the usual distance there. */
export function placedPart({ x: _x, y: _y, ...part }: Part, at: PartPlace): Part {
  return { ...part, at };
}

const LEAST: Readonly<Record<'text' | 'icon' | 'status' | 'other', number>> = { text: 16, icon: 6, status: 4, other: 1 };
/** Whether the part grows to the left or up, away from the edge that it sticks to. */
export const growsBack = (part: Part): { x: boolean; y: boolean } => ({ x: (part.at ?? 'top-left').endsWith('right'), y: (part.at ?? 'top-left').startsWith('bottom') });

/** The part after its free corner is dragged. `from` is the size that it is drawn at; one in the middle grows to both sides. */
export function resizedPart(part: Part, from: { w: number; h: number }, { x: dx, y: dy }: Point): Part {
  const at = part.at ?? 'top-left';
  const back = growsBack(part);
  const grown = (size: number, move: number, isBack: boolean, isMiddle: boolean, least: number): number => Math.max(least, Math.round(size + (isBack ? -move : move) * (isMiddle ? 2 : 1)));
  const w = (least: number): number => grown(from.w, dx, back.x, across(at) === 'middle', least);
  const h = (least: number): number => grown(from.h, dy, back.y, down(at) === 'middle', least);
  switch (part.kind) {
    case 'text':
      return { ...part, w: w(LEAST.text) };
    case 'icon':
    case 'status': {
      const most = part.kind === 'icon' ? 256 : 64;
      const plate = part.fill === undefined || part.kind === 'status' ? 1 : 1.7;
      return { ...part, size: Math.min(most, Math.max(LEAST[part.kind], Math.round(Math.max(w(1), h(1)) / plate))) };
    }
    case 'line':
      return part.vertical ? { ...part, h: h(LEAST.other) } : { ...part, w: w(LEAST.other) };
    case 'figure':
      return { ...part, w: w(LEAST.other), h: h(LEAST.other) };
    case 'port':
      return part;
  }
}

/** The point of the border that is the nearest to another: where a port goes when it is dragged. */
export function portSpot(box: Box, p: Point): { side: PortSide; along: number } {
  const gaps: Record<PortSide, number> = { left: Math.abs(p.x - box.x), right: Math.abs(box.x + box.w - p.x), top: Math.abs(p.y - box.y), bottom: Math.abs(box.y + box.h - p.y) };
  const side = PORT_SIDES.reduce((best, one) => (gaps[one] < gaps[best] ? one : best));
  const along = side === 'left' || side === 'right' ? (p.y - box.y) / box.h : (p.x - box.x) / box.w;
  return { side, along: Math.round(Math.min(0.95, Math.max(0.05, along)) * 100) / 100 };
}

const FIRST: Readonly<Record<TemplatePartKind, { name: string; part: Part }>> = {
  text: { name: 'text', part: { kind: 'text', at: 'center' } },
  icon: { name: 'symbol', part: { kind: 'icon', at: 'top-right', icon: 'server' } },
  figure: { name: 'figure', part: { kind: 'figure', at: 'center', w: 48, h: 24 } },
  line: { name: 'line', part: { kind: 'line', at: 'left', x: 12 } },
  status: { name: 'status', part: { kind: 'status', at: 'bottom-right' } },
  port: { name: 'port', part: { kind: 'port', side: 'right' } },
};

/** A new part of a kind with a free name; undefined when the element is full. */
export function newPart(parts: Parts, kind: TemplatePartKind, sample: string): { name: string; part: Part } | undefined {
  const ports = Object.values(parts).filter((part) => part.kind === 'port').length;
  if (kind === 'port' ? ports >= PORTS_MAX : Object.keys(parts).length - ports >= PARTS_MAX) return undefined;
  const { name: start, part } = FIRST[kind];
  let name = start;
  for (let i = 2; Object.hasOwn(parts, name); i++) name = `${start}-${i}`;
  return { name, part: { ...part, ...(kind === 'text' ? { sample } : {}) } };
}

/** The names of the parts that move with one: those of its group, or it alone. */
export function withPartGroup(parts: Parts, name: string): string[] {
  const group = parts[name]?.group;
  return group === undefined ? [name] : Object.keys(parts).filter((one) => parts[one]?.group === group);
}

/** What a press on a part takes: its group; or the part alone, when what is chosen is a piece of that group already. */
export function pickedPart(parts: Parts, name: string, chosen: readonly string[]): string[] {
  const group = withPartGroup(parts, name);
  return chosen.length > 0 && chosen.length < group.length && chosen.every((one) => group.includes(one)) ? [name] : group;
}

/** A group of one part is none. */
const withoutLoneGroups = (parts: Parts): Parts =>
  Object.fromEntries(
    Object.entries(parts).map(([name, part]): [string, Part] => {
      if (part.group === undefined || withPartGroup(parts, name).length > 1) return [name, part];
      const { group: _group, ...rest } = part;
      return [name, rest];
    }),
  );

/** The parts that can go in a group: a port stays on the border. */
export const groupable = (parts: Parts, names: readonly string[]): string[] => names.filter((name) => parts[name] !== undefined && parts[name].kind !== 'port');

/** The parts with a new group of some of them; undefined when there is nothing to group, or it is that group already. */
export function groupedParts(parts: Parts, names: readonly string[]): Parts | undefined {
  const chosen = groupable(parts, names);
  const [first] = chosen;
  if (first === undefined || chosen.length < 2) return undefined;
  const now = withPartGroup(parts, first);
  if (now.length === chosen.length && now.every((name) => chosen.includes(name))) return undefined;
  const taken = new Set(Object.values(parts).map(({ group }) => group));
  let group = 'group';
  for (let i = 2; taken.has(group); i++) group = `group-${i}`;
  return withoutLoneGroups(Object.fromEntries(Object.entries(parts).map(([name, part]) => [name, chosen.includes(name) ? { ...part, group } : part])));
}

/** The parts without the groups of some of them; undefined when they have none. */
export function ungroupedParts(parts: Parts, names: readonly string[]): Parts | undefined {
  const gone = new Set(names.flatMap((name) => parts[name]?.group ?? []));
  if (gone.size === 0) return undefined;
  return Object.fromEntries(
    Object.entries(parts).map(([name, part]): [string, Part] => {
      const { group, ...rest } = part;
      return [name, group !== undefined && gone.has(group) ? rest : part];
    }),
  );
}

export const removedParts = (parts: Parts, names: readonly string[]): Parts => withoutLoneGroups(Object.fromEntries(Object.entries(parts).filter(([name]) => !names.includes(name))));

/** The same parts, in the same order, with another name for one of them. */
export const renamedPart = (parts: Parts, from: string, to: string): Parts => Object.fromEntries(Object.entries(parts).map(([name, part]) => [name === from ? to : name, part]));

/** The parts of a box that has none: what it already shows, where a person expects it, and a port on each side. */
export function partsOfBox(box: JsonObject): Parts {
  const hasIcon = typeof box.icon === 'string' || typeof box.tech === 'string';
  const hasSub = typeof box.sub === 'string' || typeof box.stereotype === 'string';
  const x = hasIcon ? 44 : 14;
  return {
    ...(hasIcon ? { icon: { kind: 'icon', at: 'left', x: 14, size: 20 } } : {}),
    title: { kind: 'text', at: 'left', x, y: hasSub ? -9 : 0 },
    ...(hasSub ? { sub: { kind: 'text', at: 'left', x, y: 9 } } : {}),
    in: { kind: 'port', side: 'left' },
    out: { kind: 'port', side: 'right' },
  } satisfies Parts;
}

const FILLS: Readonly<Partial<Record<TemplatePartKind, 'label' | 'icon' | 'state'>>> = { text: 'label', icon: 'icon', status: 'state' };
const OWN: ReadonlySet<string> = new Set(['title', 'sub', 'icon']);

export interface FilledPart {
  name: string;
  kind: 'text' | 'icon' | 'status';
  /** What the element says, and what the box says over it. */
  usual: string | undefined;
  own: string | undefined;
}

/** What a box can say inside its element, apart from its name, its second line and its icon, which are fields of the box. */
export function filledParts(given: Json | undefined, own: Json | undefined): FilledPart[] {
  if (!isObject(given)) return [];
  return Object.entries(given).flatMap(([name, part]) => {
    if (OWN.has(name) || !isObject(part)) return [];
    const kind = (['text', 'icon', 'status'] as const).find((one) => one === part.kind);
    const key = kind && FILLS[kind];
    if (!kind || !key) return [];
    const usual = part[key];
    const said = isObject(own) ? own[name] : undefined;
    const mine = isObject(said) ? said[key] : said;
    return [{ name, kind, usual: typeof usual === 'string' ? usual : undefined, own: typeof mine === 'string' || typeof mine === 'number' ? String(mine) : undefined }];
  });
}

/** The parts of a box after it says something in one of them; undefined takes that away, and null is a box that says nothing. */
export function withFilled(own: Json | undefined, { name, kind }: Pick<FilledPart, 'name' | 'kind'>, value: string | undefined): JsonObject | null {
  const { [name]: said, ...rest } = isObject(own) ? own : {};
  const key = FILLS[kind] ?? 'label';
  if (isObject(said)) {
    const { [key]: _old, ...look } = said;
    const next = value === undefined ? look : { ...look, [key]: value };
    return Object.keys(next).length > 0 ? { ...rest, [name]: next } : Object.keys(rest).length > 0 ? rest : null;
  }
  if (value === undefined) return Object.keys(rest).length > 0 ? rest : null;
  return isObject(own) && Object.hasOwn(own, name) ? { ...own, [name]: value } : { ...rest, [name]: value };
}

const SAMPLE = 'oak-element';
const LABEL: Readonly<Record<VisualKind, string>> = { architecture: 'title', flow: 'label', state: 'label', class: 'label', er: 'label' };
const SECOND: Readonly<Partial<Record<VisualKind, string>>> = { architecture: 'stereotype', flow: 'sub' };

/**
 * A drawing with one box of the element. `definitions` are those written in the file, with their packages closed; an
 * element of a package is drawn by its name, `ref`. The texts that a box fills say what their sample says. It has only
 * the definitions that change it, so the picture of an element is not drawn again when another one is edited.
 */
export function elementDoc(template: Template, definitions: Definitions, { kind, title, sub, size, ref }: { ref?: string | undefined; kind: VisualKind; title: string; sub: string; size?: { w: number; h: number } | undefined }): JsonObject {
  const templates = definitions.templates ?? {};
  const base = typeof template.as === 'string' && Object.hasOwn(templates, template.as) ? templates[template.as] : undefined;
  const parts = overParts(partsIn(base) as JsonObject, partsIn(template) as JsonObject) ?? {};
  const samples = Object.entries(parts).flatMap(([name, part]): [string, Json][] => (isObject(part) && part.kind === 'text' && part.label === undefined && typeof part.sample === 'string' ? [[name, part.sample]] : []));
  const second = SECOND[kind];
  const box: JsonObject = {
    id: 'sample',
    as: ref ?? SAMPLE,
    [LABEL[kind]]: title,
    ...(second !== undefined && Object.hasOwn(parts, 'sub') ? { [second]: sub } : {}),
    ...(size ? { w: size.w, h: size.h } : {}),
    ...(samples.length > 0 ? { parts: Object.fromEntries(samples) } : {}),
  };
  const { nodes, edges } = GRAPH_KEYS[kind];
  const own = ref === undefined ? { [SAMPLE]: template } : {};
  // A style of a kind of piece reaches the box without a name, also the one of a package.
  const isPlain = (selector: string): boolean => !selector.startsWith('.');
  const plain = Object.fromEntries(Object.entries(definitions.styles).filter(([selector]) => isPlain(selector)));
  const dressed = Object.entries(definitions.packages ?? {}).filter(([, { styles }]) => Object.keys(styles ?? {}).some(isPlain));
  const drawn = JSON.parse(JSON.stringify({ type: kind, format: FORMAT_SIX, styles: plain, templates: own, [nodes]: [box], [edges]: [] })) as JsonObject;
  const used = definitionsUsed(drawn, definitions);
  const packages = { ...Object.fromEntries(dressed), ...used.packages };
  return JSON.parse(
    JSON.stringify({ ...drawn, ...used, styles: { ...plain, ...used.styles }, templates: { ...used.templates, ...own }, ...(Object.keys(packages).length > 0 ? { packages } : {}) }),
  ) as JsonObject;
}
