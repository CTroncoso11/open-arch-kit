import type { JsonObject } from 'oak-format/engine/model/model.js';
import { PACKAGE_NAME } from 'oak-format/engine/model/four/limits.js';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import type { StyleRule } from 'oak-format/engine/specs/look.js';

const SAFE_NAME = /^[a-z][a-z\d-]*$/i;
/** The sample has room for these boxes: one, then two, then three. */
const MAX_BOXES = 6;
const MIN_BOXES = 3;
/** What each box hangs from. */
const PARENT = [undefined, 0, 0, 1, 1, 2] as const;
/** The way of the packet that shows the connections alive, for a package without a movement of its own. */
const TRAVELLER = 'oak-preview';
/** Colours that read on light and on dark, for a package that brings no look for the boxes. */
const PLAIN = ['#e8590c', '#1c7ed6', '#2f9e44'] as const;
/** Words that say the same in every language, for boxes that all do the same movement. */
const PARTS = ['Web', 'API', 'DB'] as const;

const names = (record: object | undefined): string[] => (record === undefined ? [] : Object.keys(record).filter((key) => SAFE_NAME.test(key)).sort());

const orderedStyles = (styles: Record<string, StyleRule> | undefined): Record<string, StyleRule> => {
  const entries = Object.entries(styles ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.fromEntries(entries.map(([selector, rule], index) => [selector, { ...rule, order: index + 1 }]));
};

/** `aws-dynamodb` as `Dynamodb` when all the names start with `aws-`. */
function readable(list: readonly string[]): (name: string) => string {
  const start = list[0]?.split('-')[0] ?? '';
  const shared = list.length > 1 && list.every((name) => name.startsWith(`${start}-`)) ? start.length + 1 : 0;
  return (name) => {
    const text = name.slice(shared).replaceAll('-', ' ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
}

/** The boxes that show what a package draws: one for each template, icon and style, as many as fit. */
function drawnBoxes(copy: PackageCopy, title: string): JsonObject[] {
  const templates = names(copy.templates);
  const templateLabel = readable(templates);
  const icons = names(copy.icons);
  const iconLabel = readable(icons);
  const classes = names(Object.fromEntries(Object.keys(copy.styles ?? {}).flatMap((selector) => (selector.startsWith('.') ? [[selector.slice(1), true]] : []))));
  const classLabel = readable(classes);
  const styled = Object.keys(copy.styles ?? {}).some((selector) => selector === 'node');
  const boxes: JsonObject[] = [
    ...templates.map((name) => {
      const own = copy.templates?.[name];
      return { ...(typeof own?.label === 'string' || typeof own?.title === 'string' ? {} : { label: templateLabel(name) }), as: name };
    }),
    ...icons.map((name) => ({ label: iconLabel(name), icon: `own:${name}` })),
    // A template already wears its style.
    ...(templates.length > 0 ? [] : [...(styled ? [{ label: title }] : []), ...classes.map((name) => ({ label: classLabel(name), class: name }))]),
  ];
  return boxes.slice(0, MAX_BOXES);
}

/** What the boxes do, one after another: the transitions, effects and animations of the package, or a packet that goes along the connections. */
function stepsOf(copy: PackageCopy, ids: readonly string[]): { label: string; actions: JsonObject[] }[] {
  const moves = [
    ...names(copy.transitions).map((name) => ({ name, act: (on: string): JsonObject => ({ do: 'show', on: [on], with: name }) })),
    ...names(copy.effects).map((name) => ({ name, act: (on: string): JsonObject => ({ do: 'run', effect: name, on }) })),
  ];
  // An effect plays the animations of its package: alone, they show only when nothing else moves.
  if (moves.length === 0) moves.push(...names(copy.motions).map((name) => ({ name, act: (on: string): JsonObject => ({ do: 'play', motion: name, on }) })));
  const label = moves.length > 1 ? readable(moves.map(({ name }) => name)) : undefined;
  return ids.flatMap((id, index) => {
    const move = moves[index % Math.max(moves.length, 1)];
    return move ? [{ label: label?.(move.name) ?? PARTS[index % PARTS.length] ?? id, actions: [move.act(id)] }] : [];
  });
}

const plain = (index: number): JsonObject => {
  const color = PLAIN[index % PLAIN.length] ?? PLAIN[0];
  return { fill: `${color}26`, stroke: color, weight: 2, radius: 12 };
};

/** From the first box to one that nothing hangs from. */
function wayTo(index: number): number[] {
  const parent = PARENT[index];
  return parent === undefined ? [index] : [...wayTo(parent), index];
}

/** A format 4 diagram that shows what the package holds: a box for each template, icon and style, and its movements. */
export function previewDocument(copy: PackageCopy, name: string): JsonObject {
  const packageName = PACKAGE_NAME.test(name) ? name : 'oak/preview';
  const title = typeof copy.title === 'string' && copy.title.trim() !== '' ? copy.title.trim() : name;
  const drawn = drawnBoxes(copy, title);
  const count = Math.max(MIN_BOXES, drawn.length);
  const ids = Array.from({ length: count }, (_, i) => `box-${i + 1}`);
  const steps = stepsOf(copy, ids);
  const nodes = ids.map((id, i): JsonObject => ({ id, ...(drawn[i] ?? { label: steps[i]?.label ?? title, ...(drawn.length === 0 ? plain(i) : {}) }) }));

  const packet = names(copy.packets)[0] ?? TRAVELLER;
  const leaves = ids.flatMap((_, i) => (PARENT.some((parent, at) => parent === i && at < count) ? [] : [wayTo(i)]));
  const travels = leaves.map((way) => ({ actions: [{ do: 'send', packet, path: way.map((i) => ids[i] ?? '') }] }));

  return {
    type: 'flow',
    format: 4,
    direction: 'down',
    title,
    colors: copy.colors ?? {},
    styles: orderedStyles(copy.styles),
    motions: copy.motions ?? {},
    packets: { [TRAVELLER]: { shape: 'circle', size: 12 }, ...(copy.packets ?? {}) },
    icons: copy.icons ?? {},
    values: copy.values ?? {},
    templates: copy.templates ?? {},
    transitions: copy.transitions ?? {},
    effects: copy.effects ?? {},
    packages: { [packageName]: { ...copy, version: typeof copy.version === 'number' ? copy.version : 1, order: 1 } },
    nodes,
    edges: ids.flatMap((id, i) => {
      const parent = PARENT[i];
      return parent === undefined ? [] : [{ from: ids[parent] ?? '', to: id }];
    }),
    animate: { preset: 'scene', loop: true, steps: steps.length > 0 ? steps.map(({ actions }) => ({ actions })) : travels },
  };
}
