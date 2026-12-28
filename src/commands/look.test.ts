import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { copyPayload, getAt, serializeClip, type JsonObject } from '../model/index.js';
import { definitionsFor } from 'oak-format/engine/model/look/definitions.js';
import { nodeSize } from '../size/index.js';
import { resolveLook } from 'oak-format/engine/model/look/resolve.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { LOOK_LIMIT } from 'oak-format/engine/specs/look.js';
import { CTX, changed, runOn, sound } from '../test-utils/commands.js';
import { COMMANDS } from './registry.js';
import { runCommands } from './run.js';
import type { CommandResult } from './types.js';

const OLD: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b' }],
  shapes: [{ id: 'nota', kind: 'rect', x: 0, y: 300, width: 80, height: 40 }, { id: 'flecha', kind: 'arrow', x: 0, y: 0, x2: 9, y2: 9 }],
};
const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  colors: { marca: '#c33c00' },
  styles: { node: { order: 1, shadow: 'soft' }, '.critico': { order: 2, fill: '#fde8e8', stroke: 'marca' }, '.pago': { order: 3, color: 'marca' } },
  nodes: [{ id: 'a', label: 'A', class: 'critico' }, { id: 'b', label: 'B', class: ['critico', 'pago'], fill: 'marca' }],
  edges: [{ from: 'a', to: 'b', class: 'pago' }],
  shapes: [{ id: 'nota', kind: 'rect', x: 0, y: 300, color: 'marca', class: 'critico' }],
};
/** `x` comes from the file, except in the second page, which has its own; `propio` is only of the first one. */
const PAGES: JsonObject = {
  type: 'pages',
  format: 2,
  colors: { marca: '#c33c00' },
  styles: { '.x': { order: 1, fill: 'marca' } },
  pages: [
    { id: 'uno', name: 'Uno', diagram: { type: 'flow', styles: { '.propio': { order: 1, shadow: 'deep' } }, nodes: [{ id: 'a', class: ['x', 'propio'] }], edges: [] } },
    { id: 'dos', name: 'Dos', diagram: { type: 'flow', styles: { '.x': { order: 1, fill: '#ffffff' } }, nodes: [{ id: 'b', class: 'x' }], edges: [] } },
    { id: 'tres', name: 'Tres', diagram: { type: 'flow', nodes: [{ id: 'c', class: 'x', stroke: 'marca' }], edges: [] } },
    { id: 'cuatro', name: 'Cuatro', diagram: { file: 'x.oak' } },
  ],
};

const rule = (doc: JsonObject, args: unknown, page?: string): CommandResult => runOn(doc, 'style_rule', args, page);

describe('style_rule: styles', () => {
  it('adds a style at the end, and writes the format in a file that had none', () => {
    const doc = sound(rule(OLD, { action: 'set_style', name: '.critico', look: { fill: '#fde8e8', weight: 2.5 } }));
    expect(doc).toEqual({ ...OLD, format: 2, styles: { '.critico': { order: 1, fill: '#fde8e8', weight: 2.5 } } });
    expect(Object.keys(doc)[1]).toBe('format');
    const more = sound(rule(FLOW, { action: 'set_style', name: 'edge', look: { travel: 'both' } }));
    expect(getAt(more, 'styles')).toMatchObject({ '.pago': { order: 3 }, edge: { order: 4, travel: 'both' } });
  });

  it('changes only the properties it gets, null removes one, and a class name may come without its dot', () => {
    const doc = sound(rule(FLOW, { action: 'set_style', name: 'critico', look: { fill: 'teal', stroke: null, opacity: 0.5 } }));
    expect((doc.styles as JsonObject)['.critico']).toEqual({ order: 2, fill: 'teal', opacity: 0.5 });
    expect(rule(FLOW, { action: 'set_style', name: '.critico', look: { fill: '#fde8e8' } })).toMatchObject({ summary: expect.stringMatching(/^Sin cambios/) });
  });

  it('refuses what a style does not take, with the reason of the field', () => {
    const refusal = (name: string, look: JsonObject, doc = FLOW): string | undefined => rule(doc, { action: 'set_style', name, look }).refused;
    expect(refusal('.Critico', { fill: '#ffffff' })).toMatch(/^style_rule: estilo "\.Critico"/);
    expect(refusal('__proto__', { fill: '#ffffff' })).toMatch(/^style_rule: estilo/);
    expect(refusal('.x', { opacity: 2 })).toBe('style_rule: opacity: opacity va de 0 a 1');
    expect(refusal('.x', { filll: 'teal' })).toMatch(/filll.*¿Quisiste decir.*fill/);
    expect(refusal('.x', { order: 5 })).toMatch(/"order" no es una propiedad/);
    expect(refusal('edge', { fill: 'teal' })).toMatch(/no aplica en style edge/);
    expect(refusal('.x', { stroke: 'marac' })).toMatch(/no existe el color "marac".*marca/);
    expect(refusal('edge', { line: 'dashed' }, { type: 'er', entities: [], relations: [] })).toMatch(/no aplica en style edge/);
    expect(refusal('.constructor', { fill: 'teal' })).toBeUndefined();
  });

  it('does not refuse a change because of a name that was missing already', () => {
    const broken: JsonObject = { ...FLOW, colors: {} };
    expect(getAt(changed(rule(broken, { action: 'set_style', name: '.pago', look: { opacity: 0.5 } })), 'styles')).toMatchObject({ '.pago': { color: 'marca', opacity: 0.5 } });
  });

  it('takes lists of numbers, animations and packets of the file', () => {
    const moved: JsonObject = { ...FLOW, motions: { brillo: { durationMs: 600, frames: [{ at: 0, opacity: 0.4 }] } }, packets: { pedido: {} } };
    const look = { dash: [6, 3], motion: 'brillo', carry: 'pedido', headSize: 2 };
    expect(getAt(sound(rule(moved, { action: 'set_style', name: '.pago', look })), 'styles')).toMatchObject({ '.pago': { order: 3, color: 'marca', ...look } });
    expect(rule(moved, { action: 'set_style', name: '.pago', look: { motion: 'brilo' } }).refused).toMatch(/motion: no existe la animación "brilo".*brillo/);
    expect(rule(moved, { action: 'set_style', name: '.pago', look: { carry: 'x' } }).refused).toMatch(/carry: no existe el paquete "x"/);
    expect(rule(moved, { action: 'set_style', name: '.pago', look: { dash: [6] } }).refused).toMatch(/dash: una lista/);
  });

  it('moves a style and numbers all from 1', () => {
    const loose: JsonObject = { ...FLOW, styles: { node: { order: 4 }, '.a': { order: 9 }, '.b': { order: 9 } } };
    const doc = changed(rule(loose, { action: 'move_style', name: '.b', to: 0 }));
    expect(doc.styles).toEqual({ node: { order: 2 }, '.a': { order: 3 }, '.b': { order: 1 } });
    expect(changed(rule(loose, { action: 'move_style', name: 'node', to: 99 })).styles).toEqual({ '.a': { order: 1 }, '.b': { order: 2 }, node: { order: 3 } });
    expect(toOak(doc)).not.toContain('order');
  });

  it('renames a style in every place that uses it', () => {
    const r = rule(FLOW, { action: 'rename_style', name: '.critico', to: 'urgente' });
    const doc = sound(r);
    expect(doc.styles).toEqual({ node: { order: 1, shadow: 'soft' }, '.urgente': { order: 2, fill: '#fde8e8', stroke: 'marca' }, '.pago': { order: 3, color: 'marca' } });
    expect(doc.nodes).toMatchObject([{ class: 'urgente' }, { class: ['urgente', 'pago'] }]);
    expect(getAt(doc, 'shapes.0.class')).toBe('urgente');
    expect(r.touched).toEqual(['a', 'b', 'nota']);
    expect(rule(FLOW, { action: 'rename_style', name: '.critico', to: '.pago' }).refused).toMatch(/ya existe/i);
    expect(rule(FLOW, { action: 'rename_style', name: 'node', to: '.pago' }).refused).toMatch(/node, edge y shape/);
    expect(rule(FLOW, { action: 'rename_style', name: '.critico', to: 'node' }).refused).toBeDefined();
    expect(rule(FLOW, { action: 'rename_style', name: '.critco', to: '.z' }).refused).toMatch(/no existe el estilo "\.critco".*critico/);
  });

  it('refuses to remove a style in use, says where, and force takes the uses out too', () => {
    const args = { action: 'remove_style', name: '.pago' };
    expect(rule(FLOW, args).refused).toMatch(/^style_rule: \.pago está en uso: b, a -> b\. /);
    const doc = sound(rule(FLOW, { ...args, force: true }));
    expect(doc.styles).toEqual({ node: { order: 1, shadow: 'soft' }, '.critico': { order: 2, fill: '#fde8e8', stroke: 'marca' } });
    expect(getAt(doc, 'nodes.1.class')).toBe('critico');
    expect(getAt(doc, 'edges.0')).toEqual({ from: 'a', to: 'b' });
    expect(getAt(sound(rule(FLOW, { action: 'remove_style', name: 'node' })), 'styles')).toMatchObject({ '.critico': { order: 1 }, '.pago': { order: 2 } });
  });

  it('leaves no empty list of styles, and keeps the format', () => {
    const one: JsonObject = { ...OLD, format: 2, styles: { node: { order: 1, shadow: 'soft' } } };
    expect(changed(rule(one, { action: 'remove_style', name: 'node' }))).toEqual({ ...OLD, format: 2 });
  });
});

describe('style_rule: colours', () => {
  it('adds and changes a colour', () => {
    expect(sound(rule(OLD, { action: 'set_color', name: 'marca', value: '#C33C00' }))).toMatchObject({ format: 2, colors: { marca: '#C33C00' } });
    expect(getAt(sound(rule(FLOW, { action: 'set_color', name: 'constructor', value: '#111111' })), 'colors')).toEqual({ marca: '#c33c00', constructor: '#111111' });
    expect(rule(FLOW, { action: 'set_color', name: 'teal', value: '#111111' }).refused).toMatch(/paleta/);
    expect(rule(FLOW, { action: 'set_color', name: 'marca', value: 'teal' }).refused).toBeDefined();
  });

  it('renames a colour in styles, boxes, connections and free shapes', () => {
    const doc = sound(rule(FLOW, { action: 'rename_color', name: 'marca', to: 'casa' }));
    expect(doc.colors).toEqual({ casa: '#c33c00' });
    expect(JSON.stringify(doc)).not.toContain('marca');
    expect(getAt(doc, 'nodes.1.fill')).toBe('casa');
    expect(rule(FLOW, { action: 'rename_color', name: 'marca', to: 'teal' }).refused).toMatch(/paleta/);
  });

  it('refuses to remove a colour in use, and force takes it out of styles and elements', () => {
    expect(rule(FLOW, { action: 'remove_color', name: 'marca' }).refused).toMatch(/marca está en uso: style \.critico, style \.pago, b, nota\. /);
    const doc = sound(rule(FLOW, { action: 'remove_color', name: 'marca', force: true }));
    expect(doc.colors).toBeUndefined();
    expect(doc.styles).toMatchObject({ '.critico': { order: 2, fill: '#fde8e8' }, '.pago': { order: 3 } });
    expect(JSON.stringify(doc)).not.toContain('marca');
    expect(rule(FLOW, { action: 'remove_color', name: 'mraca' }).refused).toMatch(/no existe el color "mraca"/);
  });
});

describe('style_rule: pages', () => {
  const styles = (doc: JsonObject, page: number): unknown => getAt(doc, `pages.${page}.diagram.styles`);

  it('edits the level where the name exists, and puts a new one in the page', () => {
    const own = sound(rule(PAGES, { action: 'set_style', name: '.propio', look: { opacity: 0.5 } }, 'uno'));
    expect(styles(own, 0)).toEqual({ '.propio': { order: 1, shadow: 'deep', opacity: 0.5 } });
    const shared = sound(rule(PAGES, { action: 'set_style', name: '.x', look: { opacity: 0.5 } }, 'uno'));
    expect(shared.styles).toEqual({ '.x': { order: 1, fill: 'marca', opacity: 0.5 } });
    const replaced = sound(rule(PAGES, { action: 'set_style', name: '.x', look: { opacity: 0.5 } }, 'dos'));
    expect(replaced.styles).toEqual(PAGES.styles);
    expect(styles(replaced, 1)).toEqual({ '.x': { order: 1, fill: '#ffffff', opacity: 0.5 } });
    const fresh = sound(rule(PAGES, { action: 'set_style', name: '.nuevo', look: { stroke: 'marca' } }, 'tres'));
    expect(styles(fresh, 2)).toEqual({ '.nuevo': { order: 1, stroke: 'marca' } });
    expect(sound(rule(PAGES, { action: 'set_style', name: '.nuevo', look: {}, level: 'file' }, 'tres')).styles).toMatchObject({ '.nuevo': { order: 2 } });
    expect(styles(sound(rule(PAGES, { action: 'set_style', name: '.x', look: { opacity: 1 }, level: 'page' }, 'uno')), 0)).toMatchObject({ '.x': { order: 2, opacity: 1 } });
  });

  it('writes the format on the root of the file, never in a page', () => {
    const old: JsonObject = { type: 'pages', pages: [{ id: 'p', name: 'P', diagram: OLD }] };
    const doc = sound(rule(old, { action: 'set_style', name: '.x', look: { opacity: 0.5 } }));
    expect(doc.format).toBe(2);
    expect(getAt(doc, 'pages.0.diagram')).toEqual({ ...OLD, styles: { '.x': { order: 1, opacity: 0.5 } } });
    const added = sound(runOn(old, 'page_add', { name: 'Q', diagram: FLOW }));
    expect(added.format).toBe(2);
    expect(getAt(added, 'pages.1.diagram.format')).toBeUndefined();
  });

  it('renames a shared name in every page that does not have its own', () => {
    const doc = sound(rule(PAGES, { action: 'rename_style', name: '.x', to: '.y', level: 'file' }));
    expect(doc.styles).toEqual({ '.y': { order: 1, fill: 'marca' } });
    expect([0, 1, 2].map((i) => getAt(doc, `pages.${i}.diagram.nodes.0.class`))).toEqual([['y', 'propio'], 'x', 'y']);
    const colour = sound(rule(PAGES, { action: 'rename_color', name: 'marca', to: 'casa' }, 'uno'));
    expect(colour).toMatchObject({ colors: { casa: '#c33c00' }, styles: { '.x': { fill: 'casa' } } });
    expect(getAt(colour, 'pages.2.diagram.nodes.0.stroke')).toBe('casa');
    expect(rule(PAGES, { action: 'rename_style', name: '.x', to: '.propio', level: 'file' }).refused).toMatch(/ya existe/i);
    expect(rule(PAGES, { action: 'rename_style', name: '.propio', to: '.x' }, 'uno').refused).toMatch(/ya existe/i);
  });

  it('says the page of each use, and lets a page drop its own name when the file has it', () => {
    expect(rule(PAGES, { action: 'remove_style', name: '.x', level: 'file' }).refused).toMatch(/en uso: uno: a, tres: c\. /);
    const forced = sound(rule(PAGES, { action: 'remove_style', name: '.x', level: 'file', force: true }));
    expect([0, 1, 2].map((i) => getAt(forced, `pages.${i}.diagram.nodes.0.class`))).toEqual(['propio', 'x', undefined]);
    const doc = sound(rule(PAGES, { action: 'remove_style', name: '.x' }, 'dos'));
    expect(styles(doc, 1)).toBeUndefined();
    expect(getAt(doc, 'pages.1.diagram.nodes.0.class')).toBe('x');
  });

  it('refuses a page that does not exist or that is in another file', () => {
    expect(rule(PAGES, { action: 'set_style', name: '.n', look: {} }, 'zz').refused).toMatch(/No existe la página "zz"/);
    expect(rule(PAGES, { action: 'set_style', name: '.n', look: {} }, 'cuatro').refused).toMatch(/otro archivo \(x\.oak\)/);
    expect(changed(rule(PAGES, { action: 'set_style', name: '.x', look: { opacity: 0 } }, 'cuatro')).styles).toMatchObject({ '.x': { opacity: 0 } });
    expect(rule(PAGES, { action: 'set_style', name: '.propio', look: { opacity: 0 }, level: 'file' }, 'uno').doc).toBeDefined();
    expect(rule(PAGES, { action: 'move_style', name: '.propio', to: 0, level: 'file' }, 'uno').refused).toMatch(/no existe el estilo/);
  });

  it('counts the limit over the whole file', () => {
    const many = (from: number, n: number): JsonObject => Object.fromEntries(Array.from({ length: n }, (_, i) => [`c${from + i}`, '#111111']));
    const full: JsonObject = { ...PAGES, colors: many(0, LOOK_LIMIT / 2), styles: {}, pages: [{ id: 'p', name: 'P', diagram: { type: 'flow', colors: many(50, LOOK_LIMIT / 2), nodes: [{ id: 'a' }], edges: [] } }] };
    expect(rule(full, { action: 'set_color', name: 'otro', value: '#111111' }).refused).toMatch(new RegExp(`hasta ${LOOK_LIMIT} colores`));
    expect(changed(rule(full, { action: 'set_color', name: 'c1', value: '#222222' }))).toMatchObject({ colors: { c1: '#222222' } });
  });
});

describe('style: the new fields', () => {
  const style = (doc: JsonObject, args: JsonObject, page?: string): CommandResult => runOn(doc, 'style', args, page);

  it('gives and takes away classes in boxes, connections and free shapes', () => {
    const doc = sound(style(FLOW, { ids: ['a', 'a->b', 'nota'], class: ['pago', 'critico'] }));
    for (const path of ['nodes.0', 'edges.0', 'shapes.0']) expect(getAt(doc, `${path}.class`)).toEqual(['pago', 'critico']);
    expect(getAt(sound(style(FLOW, { ids: ['a'], class: ['pago', 'pago'] })), 'nodes.0.class')).toBe('pago');
    for (const none of [null, []]) expect(getAt(sound(style(FLOW, { ids: ['a'], class: none })), 'nodes.0')).toEqual({ id: 'a', label: 'A' });
  });

  it('refuses names that do not exist, with a suggestion', () => {
    expect(style(FLOW, { ids: ['a'], class: 'critco' }).refused).toMatch(/^style: class: no existe el estilo "\.critco".*critico/);
    expect(style(FLOW, { ids: ['a'], class: 'constructor' }).refused).toMatch(/no existe el estilo/);
    expect(style(FLOW, { ids: ['a'], fill: 'marac' }).refused).toMatch(/^style: fill: no existe el color "marac".*marca/);
  });

  it('takes the palette and the colours of the file in every paint', () => {
    const doc = sound(style(FLOW, { ids: ['a', 'nota'], fill: 'marca', textColor: 'marca' }));
    expect(getAt(doc, 'nodes.0')).toMatchObject({ fill: 'marca', textColor: 'marca' });
    expect(getAt(doc, 'shapes.0')).toMatchObject({ fill: true, color: 'marca' });
    expect(sound(style(OLD, { ids: ['a'], stroke: 'teal' }))).toMatchObject({ format: 2, nodes: [{ stroke: 'teal' }, {}] });
  });

  it('fills a free shape or not with true and false, and null leaves it to its styles', () => {
    expect(getAt(changed(style(OLD, { ids: ['nota'], fill: false })), 'shapes.0.fill')).toBe(false);
    expect(getAt(changed(style(OLD, { ids: ['nota'], fill: true })), 'shapes.0')).toMatchObject({ fill: true });
    const filled = changed(style(OLD, { ids: ['nota'], fill: true }));
    expect(changed(style(filled, { ids: ['nota'], fill: null }))).toEqual(OLD);
    expect(style(OLD, { ids: ['a'], fill: true }).refused).toBeDefined();
  });

  it('sets opacity, travel, line and width where the table says so', () => {
    const doc = sound(style(OLD, { ids: ['a', 'a->b', 'nota', 'flecha'], opacity: 0.5, line: 'dashed', weight: 5 }));
    for (const path of ['nodes.0', 'edges.0', 'shapes.0', 'shapes.1']) expect(getAt(doc, path)).toMatchObject({ opacity: 0.5, line: 'dashed', weight: 5 });
    expect(sound(style(OLD, { ids: ['a->b', 'flecha'], travel: 'back' }))).toMatchObject({ format: 2, edges: [{ travel: 'back' }] });
    expect(style(OLD, { ids: ['a'], travel: 'back' }).refused).toMatch(/travel no aplica/);
    for (const kind of ['er', 'class'] as const) {
      const [nodes, item] = kind === 'er' ? ['entities', { id: 'a', columns: [] }] : ['classes', { id: 'a' }];
      const graph: JsonObject = { type: kind, [String(nodes)]: [item as JsonObject], relations: [{ from: 'a', to: 'a' }] };
      expect(getAt(sound(style(graph, { ids: ['relations.0'], color: 'teal', weight: 3, opacity: 0.5, travel: 'both' })), 'relations.0')).toMatchObject({ color: 'teal', weight: 3, opacity: 0.5, travel: 'both' });
      expect(style(graph, { ids: ['relations.0'], line: 'dashed' }).refused).toMatch(/line no aplica/);
    }
    expect(style(OLD, { ids: ['a'], weight: 30 }).refused).toMatch(/^style: weight: /);
  });

  it('sees the shared styles in a page, and writes the format on the root', () => {
    const doc = sound(style(PAGES, { ids: ['a'], class: 'x', stroke: 'marca' }, 'uno'));
    expect(getAt(doc, 'pages.0.diagram.nodes.0')).toEqual({ id: 'a', class: 'x', stroke: 'marca' });
    expect(style(PAGES, { ids: ['c'], class: 'propio' }, 'tres').refused).toMatch(/no existe el estilo/);
    const old: JsonObject = { type: 'pages', pages: [{ id: 'p', name: 'P', diagram: OLD }] };
    const raised = sound(style(old, { ids: ['a'], opacity: 0.5 }));
    expect([raised.format, getAt(raised, 'pages.0.diagram.format')]).toEqual([2, undefined]);
  });
});

describe('format', () => {
  it('does not change for an edit that needs none, and is never lowered', () => {
    expect(changed(runOn(OLD, 'move', { moves: [{ id: 'a', x: 10, y: 10 }] })).format).toBeUndefined();
    const bare: JsonObject = { ...OLD, format: 2 };
    for (const [name, args] of [
      ['raw_set', { id: '.', fields: { format: null, title: 'T' } }],
      ['raw_set', { id: '.', fields: { format: 1, title: 'T' } }],
      ['delete', { ids: ['a'] }],
    ] as const) expect(changed(runOn(bare, name, args)).format, name).toBe(2);
  });

  it('stays as it is when only comments change', () => {
    const stray: JsonObject = { ...OLD, nodes: [{ id: 'a', class: 'x' }], edges: [] };
    expect(changed(runOn(stray, 'start_thread', { text: 'hola', x: 0, y: 0 })).format).toBeUndefined();
    expect(changed(runOn(stray, 'style', { ids: ['a'], opacity: 0.5 })).format).toBe(2);
  });
});

describe('an old file with boxes called color and style', () => {
  it('keeps them as boxes when an edit adds the format', () => {
    const { data } = parseOak('flow right\n\nstyle "Caja"\ncolor "Rojo"\n\nstyle -> color\n');
    const doc = sound(runOn(data as JsonObject, 'style', { ids: ['color'], opacity: 0.5 }));
    expect(toOak(doc)).toBe('flow right format 2\n\nnode style "Caja"\nnode color "Rojo" [opacity: 0.5]\n\nstyle -> color\n');
    expect(parseOak(toOak(doc))).toMatchObject({ data: doc, errors: [] });
  });
});

describe('copy and paste with looks', () => {
  const clipOf = (doc: JsonObject, ids: string[]): string => {
    const clip = copyPayload(doc, ids, {});
    if (!clip) throw new Error('sin copia');
    return serializeClip(clip);
  };
  const paste = (doc: JsonObject, clip: string, page?: string): JsonObject => changed(runOn(doc, 'paste', { clip, x: 0, y: 0 }, page));

  it('brings the style with the box to a file without it, and raises the format', () => {
    const doc = paste(OLD, clipOf(FLOW, ['a']));
    expect(() => checkDiagram(doc)).not.toThrow();
    expect(doc).toMatchObject({ format: 2, colors: { marca: '#c33c00' }, styles: { '.critico': { order: 1, fill: '#fde8e8', stroke: 'marca' } } });
    expect(Object.keys(doc.styles as JsonObject)).toEqual(['.critico']);
  });

  it('keeps the styles of the target, also those a page sees through its file', () => {
    const target: JsonObject = { ...OLD, format: 2, styles: { node: { order: 1, shadow: 'hard' }, '.critico': { order: 2, fill: '#000000' } } };
    const doc = paste(target, clipOf(FLOW, ['a']));
    expect(doc.styles).toEqual(target.styles);
    expect(doc.colors).toBeUndefined();
    const book: JsonObject = { type: 'pages', format: 2, colors: FLOW.colors ?? {}, styles: { '.critico': { order: 1, fill: '#000000' } }, pages: [{ id: 'p', name: 'P', diagram: OLD }] };
    const pasted = paste(book, clipOf(FLOW, ['a', 'b']));
    expect(getAt(pasted, 'pages.0.diagram.styles')).toEqual({ '.pago': { order: 1, color: 'marca' } });
    expect(getAt(pasted, 'pages.0.diagram.colors')).toBeUndefined();
    expect(() => checkDiagram(pasted)).not.toThrow();
  });

  it('duplicates a box of a page without copying the shared styles into it', () => {
    const doc = sound(runOn(PAGES, 'duplicate', { ids: ['c'] }, 'tres'));
    expect(getAt(doc, 'pages.2.diagram.styles')).toBeUndefined();
    expect(getAt(doc, 'pages.2.diagram.nodes.1')).toEqual({ id: 'c-2', class: 'x', stroke: 'marca' });
  });

  it('refuses a paste that goes over the limit', () => {
    const full: JsonObject = { ...OLD, format: 2, styles: Object.fromEntries(Array.from({ length: LOOK_LIMIT }, (_, i) => [`.s${i}`, { order: i + 1 }])) };
    expect(runOn(full, 'paste', { clip: clipOf(FLOW, ['a']), x: 0, y: 0 }).refused).toMatch(/estilos/);
  });
});

describe('one call, one step', () => {
  it('makes a style, gives it and takes the own fields out in one batch', () => {
    const r = runCommands(
      { ...OLD, nodes: [{ id: 'a', fill: '#ffffff' }, { id: 'b' }] },
      [
        { name: 'style_rule', args: { action: 'set_style', name: '.x', look: { fill: '#ffffff' } } },
        { name: 'style', args: { ids: ['a'], class: 'x', fill: null } },
      ],
      CTX,
    );
    expect(r.doc).toMatchObject({ format: 2, styles: { '.x': { order: 1, fill: '#ffffff' } }, nodes: [{ id: 'a', class: 'x' }, { id: 'b' }] });
    expect(getAt(r.doc ?? {}, 'nodes.0.fill')).toBeUndefined();
  });

  it('is in the registry, and what it writes reads the same from its text', () => {
    expect(COMMANDS.map(({ name }) => name)).toContain('style_rule');
    const empty = sound(rule(FLOW, { action: 'set_style', name: '.nuevo', look: {} }));
    expect(parseOak(toOak(empty)).data).toEqual(empty);
    expect(rule({ title: 'X' }, { action: 'set_style', name: '.x', look: {} }).refused).toBeDefined();
    expect(rule(FLOW, { action: 'otra' }).refused).toMatch(/^style_rule: .*set_style/);
  });
});

describe('commands measure with the styles of the file of the page', () => {
  it('resizes from the size the page draws', () => {
    const book: JsonObject = { type: 'pages', format: 2, styles: { node: { order: 1, fontSize: 40 } }, pages: [{ id: 'p', name: 'P', diagram: { type: 'flow', nodes: [{ id: 'a', label: 'Una caja' }], edges: [] } }] };
    const page = getAt(book, 'pages.0.diagram') as JsonObject;
    const drawn = nodeSize(resolveLook(page, definitionsFor(book, 'p')), 'a');
    const doc = changed(runOn(book, 'resize', { ids: ['a'], w: 900 }, 'p'));
    expect(getAt(doc, 'pages.0.diagram.nodes.0.h')).toBe(drawn?.h);
  });
});
