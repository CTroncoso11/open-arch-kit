import { describe, expect, it } from 'vitest';
import { lookTexts } from 'oak-format/engine/i18n/look.js';
import { speakIn } from '../i18n/request-lang.js';
import { isLookKey, lookKeys, selectorKeys, takesLook } from 'oak-format/engine/model/look/table.js';
import { followImports } from 'oak-format/engine/testing/import-graph.js';
import { ArchSpecSchema, ClassRelationSchema, EdgeSchema, EdgeWeightSchema, ErRelationSchema, FlowNodeSchema, ShapeSchema, StateNodeSchema } from 'oak-format/engine/types.js';
import { ColorsSchema, FORMAT_MAX, FormatSchema, LOOK_LIMIT, LOOK_NAME, StylesSchema, type StyleRule } from 'oak-format/engine/specs/look.js';
import { ENGINE_SRC } from '../test-utils/engine-package.js';

interface Refusal {
  path: string;
  message: string;
}

const refusals = (result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }): Refusal[] =>
  (result.error?.issues ?? []).map(({ path, message }) => ({ path: path.map(String).join('.'), message }));

const styleRefusals = (styles: unknown): Refusal[] => refusals(StylesSchema.safeParse(styles));
const colorRefusals = (colors: unknown): Refusal[] => refusals(ColorsSchema.safeParse(colors));

const many = <T>(count: number, value: (i: number) => T, name: (i: number) => string): Record<string, T> => Object.fromEntries(Array.from({ length: count }, (_, i) => [name(i), value(i)]));

describe('width, opacity and travel', () => {
  it.each(['thin', 'normal', 'thick', 0.5, 5.6, 24])('takes the width %s', (weight) => {
    expect(EdgeWeightSchema.parse(weight)).toBe(weight);
  });

  it.each([0.4, 24.1, Number.NaN, Number.POSITIVE_INFINITY, '2', 'fat', true, null])('refuses the width %s', (weight) => {
    const issues = refusals(EdgeWeightSchema.safeParse(weight));
    expect(issues.map((i) => i.message)).toEqual([lookTexts().weight(0.5, 24)]);
  });

  it('gives a box its border line, width and opacity', () => {
    const look = { line: 'dashed', weight: 2.5, opacity: 0.4 };
    expect(FlowNodeSchema.parse({ id: 'a', ...look })).toMatchObject(look);
    expect(StateNodeSchema.parse({ id: 'a', ...look })).toMatchObject(look);
    expect(ArchSpecSchema.parse({ type: 'architecture', nodes: [{ id: 'a', title: 'A', ...look }], edges: [] }).nodes[0]).toMatchObject(look);
  });

  it('gives the relations of er and class colour, width, opacity and travel, and not the line of their notation', () => {
    const look = { color: 'red', weight: 3, opacity: 0.5, travel: 'both' };
    for (const schema of [ErRelationSchema, ClassRelationSchema]) {
      const relation = schema.parse({ from: 'a', to: 'b', ...look, line: 'dashed' });
      expect(relation).toMatchObject(look);
      expect(relation).not.toHaveProperty('line');
    }
  });

  it.each([-0.1, 1.1, '1'])('refuses the opacity %s', (opacity) => {
    expect(EdgeSchema.safeParse({ from: 'a', to: 'b', opacity }).success).toBe(false);
  });

  it('gives travel to connections and free arrows only', () => {
    expect(EdgeSchema.parse({ from: 'a', to: 'b', travel: 'back' }).travel).toBe('back');
    expect(ShapeSchema.parse({ id: 's', kind: 'arrow', x: 0, y: 0, x2: 9, y2: 9, travel: 'both' }).travel).toBe('both');
    expect(refusals(ShapeSchema.safeParse({ id: 's', kind: 'rect', x: 0, y: 0, travel: 'both' })).map((i) => i.path)).toEqual(['travel']);
  });

  it('keeps names of colours out of the final document', () => {
    expect(FlowNodeSchema.safeParse({ id: 'a', fill: 'teal' }).success).toBe(false);
    expect(FlowNodeSchema.parse({ id: 'a', class: 'x' })).not.toHaveProperty('class');
  });
});

describe('FormatSchema', () => {
  it('takes the formats this program reads', () => {
    expect(FormatSchema.parse(2)).toBe(2);
  });

  it('says how far this program reads', () => {
    expect(refusals(FormatSchema.safeParse(FORMAT_MAX + 1))).toEqual([{ path: '', message: `Este archivo usa el formato ${FORMAT_MAX + 1} y este programa entiende hasta el ${FORMAT_MAX}.` }]);
    expect(speakIn('en', () => refusals(FormatSchema.safeParse(FORMAT_MAX + 1))[0]?.message)).toBe(`This file uses format ${FORMAT_MAX + 1} and this program understands up to ${FORMAT_MAX}.`);
  });

  it.each([1, 0, 2.5, '2', null])('refuses %s', (format) => {
    expect(refusals(FormatSchema.safeParse(format)).map((i) => i.message)).toEqual([lookTexts().formatNumber]);
  });
});

describe('ColorsSchema', () => {
  it('takes ordinary names, also those an object already knows', () => {
    const colors = { marca: '#c33c00', 'gris-2': '#ABCDEF', constructor: '#000000' };
    expect(ColorsSchema.parse(colors)).toEqual(colors);
  });

  it.each(['teal', 'green', 'amber', 'red', 'gray', 'blue'])('refuses to redefine %s', (name) => {
    expect(colorRefusals({ [name]: '#c33c00' })).toEqual([{ path: name, message: lookTexts().paletteName(name) }]);
  });

  it.each(['Marca', '2x', 'a b', 'ñ', 'a_b', '', 'a'.repeat(41)])('refuses the name %j', (name) => {
    expect(colorRefusals({ [name]: '#c33c00' })).toEqual([{ path: name, message: lookTexts().badName(name) }]);
  });

  it.each(['rojo', 'red', '#fffff', 'url(#x)', '#c33c00;fill:red', 3])('refuses the value %j', (value) => {
    expect(colorRefusals({ marca: value }).map((i) => i.path)).toEqual(['marca']);
  });

  it('refuses __proto__ and leaves the prototype alone', () => {
    const colors: unknown = JSON.parse('{"__proto__":"#c33c00"}');
    expect(colorRefusals(colors)).toEqual([{ path: '__proto__', message: lookTexts().badName('__proto__') }]);
  });

  it('holds 100 colours', () => {
    const colors = (count: number): Record<string, string> => many(count, () => '#c33c00', (i) => `c${i}`);
    expect(ColorsSchema.safeParse(colors(LOOK_LIMIT)).success).toBe(true);
    expect(colorRefusals(colors(LOOK_LIMIT + 1))).toEqual([{ path: 'c100', message: lookTexts().tooManyColors(LOOK_LIMIT) }]);
  });
});

describe('StylesSchema', () => {
  it('takes the look of a kind of element and of a class', () => {
    const styles = {
      node: { order: 1, shadow: 'soft', fill: 'teal' },
      edge: { order: 2, color: 'marca', travel: 'both', weight: 3.5 },
      shape: { order: 3, fill: true, end: 'arrow' },
      '.critico': { order: 4, fill: '#fde8e8', stroke: 'marca', weight: 2.5, line: 'dashed', speed: 'fast' },
      '.constructor': { order: 5, opacity: 0.5 },
    };
    expect(StylesSchema.parse(styles)).toEqual(styles);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['edge', { fill: '#ffffff' }, 'fill'],
    ['edge', { shadow: 'soft' }, 'shadow'],
    ['node', { color: 'red' }, 'color'],
    ['node', { route: 'curved' }, 'route'],
    ['shape', { stroke: '#ffffff' }, 'stroke'],
  ])('refuses in style %s what it does not take: %j', (selector, look, key) => {
    expect(styleRefusals({ [selector]: { order: 1, ...look } })).toEqual([{ path: `${selector}.${key}`, message: lookTexts().notForSelector(key, selector) }]);
  });

  it.each(['rotate', 'icon', 'tech', 'label', 'x', 'width', 'class', 'constructor', 'toString'])('refuses %s, that is not a look', (key) => {
    expect(styleRefusals({ '.a': { order: 1, [key]: 1 } }).map((i) => i.path)).toEqual([`.a.${key}`]);
  });

  it('suggests the property that was meant', () => {
    expect(styleRefusals({ '.a': { order: 1, colr: 'red' } })[0]?.message).toContain('«color»');
  });

  it.each(['.Critico', '.', '.a b', '.__proto__', 'Critico', 'critico', 'nodes', '__proto__'])('refuses the selector %j', (selector) => {
    expect(styleRefusals(Object.fromEntries([[selector, { order: 1 }]])).map((i) => i.path)).toEqual([selector]);
  });

  it.each<[string, unknown]>([
    ['fill', 'url(#x)'],
    ['fill', '#fffff'],
    ['textColor', '#ffff8'],
    ['stroke', true],
    ['color', 'Marca'],
    ['weight', 25],
    ['opacity', 2],
    ['line', 'wavy'],
    ['font', 'Arial'],
    ['fontSize', '12'],
    ['travel', 'around'],
    ['motion', null],
  ])('refuses a wrong %s: %j', (key, value) => {
    expect(styleRefusals({ '.a': { order: 1, [key]: value } }).map((i) => i.path)).toEqual([`.a.${key}`]);
  });

  it('fills a box with a colour and a free shape with yes or no', () => {
    expect(styleRefusals({ node: { order: 1, fill: true } })).toEqual([{ path: 'node.fill', message: lookTexts().paint }]);
    expect(styleRefusals({ shape: { order: 1, fill: 'red' } })).toEqual([{ path: 'shape.fill', message: lookTexts().shapeFill }]);
  });

  it.each([undefined, 1.5, '1'])('asks for a whole number as order, not %j', (order) => {
    expect(styleRefusals({ '.a': { order } }).map((i) => i.path)).toEqual(['.a.order']);
  });

  it('refuses the rule 101', () => {
    const styles = (count: number): Record<string, StyleRule> => many(count, (i) => ({ order: i + 1 }), (i) => `.s${i}`);
    expect(StylesSchema.safeParse(styles(LOOK_LIMIT)).success).toBe(true);
    expect(styleRefusals(styles(LOOK_LIMIT + 1))).toEqual([{ path: '.s100', message: lookTexts().tooManyStyles(LOOK_LIMIT) }]);
  });
});

describe('the table of properties', () => {
  it('leaves the line and the ends of er and class relations to their notation', () => {
    for (const kind of ['er', 'class']) expect(selectorKeys('edge', kind)).toEqual(lookKeys('relation'));
    expect(selectorKeys('edge', 'flow')).toEqual(lookKeys('edge'));
    expect(lookKeys('relation')).toEqual(expect.arrayContaining(['color', 'weight', 'opacity', 'route', 'motion', 'speed', 'travel']));
    for (const key of ['line', 'start', 'end']) expect(lookKeys('relation')).not.toContain(key);
  });

  it('gives a class every property, and style shape those of arrows too', () => {
    const all = selectorKeys('.a', 'flow');
    for (const role of ['node', 'edge', 'relation', 'shape', 'arrow'] as const) expect(all).toEqual(expect.arrayContaining([...lookKeys(role)]));
    expect(selectorKeys('shape', 'flow')).toEqual(expect.arrayContaining(['shadow', 'route', 'travel']));
    expect(lookKeys('arrow')).not.toContain('shadow');
    expect(lookKeys('shape')).not.toContain('travel');
    expect(selectorKeys('constructor', 'flow')).toEqual([]);
  });

  it('knows the values of each property and nothing else', () => {
    for (const key of selectorKeys('.a', 'flow')) expect(isLookKey(key), key).toBe(true);
    for (const key of ['rotate', 'constructor', '__proto__', 'order']) expect(isLookKey(key), key).toBe(false);
  });

  it('tells a colour of a box from the fill of a free shape', () => {
    expect(takesLook('node', 'fill', 'marca')).toBe(true);
    expect(takesLook('node', 'fill', true)).toBe(false);
    expect(takesLook('shape', 'fill', true)).toBe(true);
    expect(takesLook('shape', 'fill', 'marca')).toBe(false);
    expect(takesLook('edge', 'fill', 'marca')).toBe(false);
  });

  it('names a colour and a style the same way', () => {
    expect(LOOK_NAME.test('critico')).toBe(true);
    expect(LOOK_NAME.test('critico\n')).toBe(false);
  });
});

describe('the look in a browser', () => {
  it('loads no Node module, icon file or technology catalogue', () => {
    const { node, modules, packages } = followImports(['specs/look.js', 'model/look/table.js', 'model/look/format.js'], { base: ENGINE_SRC });
    expect(node).toEqual([]);
    expect(packages).toEqual(['zod']);
    expect(modules).not.toContain('icons.js');
    expect(modules).not.toContain('tech.js');
  });
});
