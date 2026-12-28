import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { fourNotices } from 'oak-format/engine/model/four/expand.js';
import { isChangedByHand, packageHash, readPack } from 'oak-format/engine/model/four/pack.js';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import { isObject } from 'oak-format/engine/model/model.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { standaloneSvg } from 'oak-format/engine/standalone-svg.js';

const DIR = import.meta.dirname;
const files = readdirSync(DIR).filter((file) => file.endsWith('.oakpack')).sort();
const DARK_CLASS = /^<svg[^>]*\bclass="[^"]*\boak-theme-dark\b/;

const names = (list: Record<string, unknown> | undefined): string[] => Object.keys(list ?? {});
const boxes = (items: string[], line: (name: string, id: string) => string): string => items.map((name, i) => `${line(name, `n${i}`)}\n`).join('');
const PALETTE = ['amber', 'blue', 'gray', 'green', 'red', 'teal'];

/** A diagram that uses every effect, transition, template, icon or style of the package. */
function exampleOf(text: string, name: string, copy: PackageCopy): string {
  const head = `architecture right format 4\n\n${text}\n`;
  const scene = (items: string[], step: (item: string, i: number) => string): string => `\nanimate scene\n${items.map((item, i) => `  step : "${item}"\n    ${step(item, i)}\n`).join('')}`;
  if (copy.effects) {
    const effects = names(copy.effects);
    return `${head}${boxes(effects, (effect, id) => `${id} "${effect}"`)}${scene(effects, (effect, i) => `run ${effect} on n${i}`)}`;
  }
  if (copy.transitions) {
    const transitions = names(copy.transitions);
    return `${head}${boxes(transitions, (transition, id) => `${id} "${transition}"`)}${scene(transitions, (transition, i) => `show n${i} [with: ${transition}]`)}`;
  }
  if (copy.templates) return `${head}${boxes(names(copy.templates), (template, id) => `${id} "${template}" [as: ${template}]`)}`;
  const prefix = name.slice(name.indexOf('/') + 1);
  if (copy.icons) return `${head}${boxes(names(copy.icons), (icon, id) => `${id} "${icon}" [icon: ${prefix}.${icon}]`)}`;
  const styles = names(copy.styles).filter((selector) => selector.startsWith('.'));
  const value = names(copy.values)[0];
  return `${head}${boxes(styles, (style, id) => `${id} "{{${value}}}" [class: ${style.slice(1)}]`)}plain "Plain"\nplain -> n0 : "{{${value}}}"\n`;
}

describe('packages made by Oak', () => {
  it('there are 24: 8 looks, 5 of effects, 4 of transitions, 4 of templates and 3 of icons', () => {
    expect(files).toHaveLength(24);
    const reads = files.map((file) => readPack(readFileSync(join(DIR, file), 'utf8')));
    const copies = reads.map((read) => {
      if ('errors' in read) throw new Error(read.errors.join('\n'));
      return read.pack.copy;
    });
    const looks = copies.filter((copy) => copy.palette && copy.styles && copy.values && !copy.effects && !copy.transitions && !copy.templates && !copy.icons);
    const effects = copies.filter((copy) => copy.effects && copy.motions && !copy.transitions && !copy.templates && !copy.icons);
    const transitions = copies.filter((copy) => copy.transitions && !copy.effects && !copy.templates && !copy.icons);
    const templates = copies.filter((copy) => copy.templates && !copy.icons);
    const icons = copies.filter((copy) => copy.icons && !copy.templates);
    expect([looks.length, effects.length, transitions.length, templates.length, icons.length]).toEqual([8, 5, 4, 4, 3]);
  });

  it.each(files.map((file) => [file, file.slice(0, -'.oakpack'.length)] as const))('%s is a valid package of Oak', (file, base) => {
    const read = readPack(readFileSync(join(DIR, file), 'utf8'));
    if ('errors' in read) throw new Error(read.errors.join('\n'));
    const { name, copy } = read.pack;
    expect(name).toBe(`oak/${base}`);
    expect(copy.version).toBe(1);
    expect(copy.author).toBe('Oak');
    expect(copy.license).toBe('CC0-1.0');
    expect(copy.hash).toBe(packageHash(copy));
    expect(isChangedByHand(copy)).toBe(false);
    if (copy.templates) expect(copy.icons).toBeUndefined();
  });

  it.each(files)('%s draws its example in light and in dark', async (file) => {
    const text = readFileSync(join(DIR, file), 'utf8');
    const read = readPack(text);
    if ('errors' in read) throw new Error(read.errors.join('\n'));
    const { name, copy } = read.pack;
    const example = exampleOf(text, name, copy);
    const parsed = parseOak(example);
    expect(parsed.errors, example).toEqual([]);
    if (!isObject(parsed.data)) throw new Error('the example is not a diagram');
    const { spec, notices } = readDiagram(parsed.data);
    expect(notices, example).toEqual([]);
    expect(fourNotices(parsed.data), example).toEqual([]);
    const rendered = await renderDiagram(spec);
    const light = standaloneSvg(rendered.svg, { theme: 'light', background: 'solid' });
    const dark = standaloneSvg(rendered.svg, { theme: 'dark', background: 'solid' });
    expect(light).toContain('<svg');
    expect(dark).toContain('<svg');
    expect(light).not.toMatch(DARK_CLASS);
    expect(dark).toMatch(DARK_CLASS);
  });

  // A palette tone is a pale background in light and a deep one in dark: as a line or under a fixed text colour it cannot be seen.
  it.each(files)('%s can be read in both themes', (file) => {
    const read = readPack(readFileSync(join(DIR, file), 'utf8'));
    if ('errors' in read) throw new Error(read.errors.join('\n'));
    const styles = Object.values(read.pack.copy.styles ?? {});
    const fixedText = styles.some((style) => style.textColor !== undefined && style.fill === undefined);
    for (const style of styles) {
      expect(PALETTE).not.toContain(style.stroke);
      expect(PALETTE).not.toContain(style.color);
      if (fixedText || style.textColor !== undefined) expect(PALETTE).not.toContain(style.fill);
    }
  });
});
