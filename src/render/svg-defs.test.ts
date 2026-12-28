import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { applyMotion } from 'oak-format/engine/motion/index.js';
import { tags } from 'oak-format/engine/motion/markup.js';
import { motionOptionsOf } from 'oak-format/engine/motion/options.js';
import { pagesHtml } from 'oak-format/engine/page.js';
import { parsePages, renderPages } from '../pages.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import type { DiagramSpec } from 'oak-format/engine/types.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';
import { withSharedDefs } from 'oak-format/engine/render/svg-defs.js';

const LOOK = { shadowColor: '#c33c00', shadowY: 8, shadowBlur: 20, shadowOpacity: 0.18, fillTo: '#ffd9a8' };
const SHADOW = 'oak-sh-c33c00-0-8-20-0_18';
const ICON = '<svg viewBox="0 0 8 8"><defs><linearGradient id="a"><stop offset="0" stop-color="#f60"/><stop offset="1" stop-color="#06f"/></linearGradient></defs><path d="M0 0h8v8z" fill="url(#a)"/></svg>';
const boxes = (look: JsonObject): JsonObject[] => ['a', 'b', 'c'].map((id) => ({ id, ...look }));
const arrow = (id: string, y: number, look: JsonObject = {}): JsonObject => ({ id, kind: 'arrow', x: 0, y, x2: 200, y2: y, ...look });
const EDGE = { from: 'a', to: 'b', weight: 4, color: 'red', headSize: 2 };
const SHAPES = [arrow('f1', 300), arrow('f2', 330), arrow('f3', 360, { color: 'red', weight: 3 }), arrow('f4', 390, { color: 'red', weight: 3 }), arrow('f5', 420, { color: '#0b4f59' }), arrow('f6', 450, { color: '#0b4f59' })];

const DOCS: Record<string, JsonObject> = {
  flow: { type: 'flow', icons: { mio: ICON }, nodes: boxes({ ...LOOK, icon: 'own:mio' }), edges: [EDGE, { ...EDGE, to: 'c' }, { from: 'b', to: 'c', end: 'diamond' }], shapes: SHAPES },
  architecture: { type: 'architecture', nodes: boxes({ title: 'x', ...LOOK }), edges: [EDGE, { ...EDGE, to: 'c' }] },
  'dark text': { type: 'architecture', nodes: boxes({ title: 'x', variant: 'soft', fillTo: '#ffffff' }), edges: [] },
  er: { type: 'er', entities: boxes({ columns: [{ name: 'id', type: 'int' }], ...LOOK }), relations: [EDGE, { ...EDGE, to: 'c' }].map((e) => ({ ...e, fromCard: 'one', toCard: 'many' })) },
  class: { type: 'class', classes: boxes(LOOK), relations: [EDGE, { ...EDGE, to: 'c' }].map((e) => ({ ...e, kind: 'inheritance' })) },
  state: { type: 'state', states: [...boxes(LOOK), { id: 'd', ...LOOK, states: [{ id: 'e', ...LOOK }] }], transitions: [EDGE, { ...EDGE, to: 'c' }] },
};

const specOf = (doc: JsonObject): DiagramSpec => readDiagram(doc).spec;
const svgOf = async (doc: JsonObject): Promise<string> => (await renderDiagram(specOf(doc))).svg;
const idsIn = (markup: string): string[] => [...tags(markup)].flatMap(({ close, attrs }) => (close ? [] : (attrs.get('id') ?? [])));
const repeatedIn = (markup: string): string[] => idsIn(markup).filter((id, i, ids) => ids.indexOf(id) !== i);
const usedIn = (markup: string): string[] => [...new Set([...markup.matchAll(/url\(#([^)]+)\)/g)].map(([, id = '']) => id))];

describe('the definitions of a drawing', () => {
  it.each(Object.entries(DOCS))('of %s are there once each', async (_name, doc) => {
    const svg = await svgOf({ format: 2, ...doc });
    expect(repeatedIn(svg)).toEqual([]);
    expect(usedIn(svg).length).toBeGreaterThan(0);
    for (const id of usedIn(svg)) expect(idsIn(svg)).toContain(id);
    expect(svg).not.toContain('<defs></defs>');
  });

  it('that several boxes have go before all of them, and the one of a single box stays in it', async () => {
    const svg = await svgOf({ format: 2, type: 'flow', nodes: [...boxes(LOOK), { id: 'd', shadowX: 9 }], edges: [] });
    const start = svg.indexOf('<g ');
    expect(svg.indexOf(`<filter id="${SHADOW}"`)).toBeLessThan(start);
    expect(svg.indexOf('<linearGradient ')).toBeLessThan(start);
    expect(svg).toMatch(/<g class="oak-cast" style="filter:url\(#(oak-sh-cast-9-2-6-soft)\)"><defs><filter id="\1"/);
  });

  it('that start from a colour that a box changes in the dark theme have it as a number, so a box that moves leaves the others alone', async () => {
    const svg = await svgOf({ format: 2, ...DOCS['dark text'] });
    expect(svg.indexOf('<linearGradient id="oak-g-f7f2ec-ffffff-90"')).toBeLessThan(svg.indexOf('<g '));
    expect(svg).not.toContain('stop-color:var(--soft)');
    const spec = specOf({ format: 2, ...DOCS['dark text'], animate: { steps: [{ actions: [{ do: 'set', on: 'a', look: { fillTo: '#ff8a5c' } }] }] } });
    const moving = applyMotion((await renderDiagram(spec)).svg, motionOptionsOf(spec, { hover: false }));
    const definitions = [...moving.matchAll(/<linearGradient id="oak-g-[^>]*>.*?<\/linearGradient>/gs)].map(([def]) => def);
    expect(definitions).toHaveLength(1);
    expect(definitions[0]).not.toContain('var(');
  });

  it('of a state with others inside follow the theme, as its band does', async () => {
    const svg = await svgOf({ format: 2, type: 'state', states: [{ id: 'a', fillTo: '#ffffff', states: [{ id: 'b' }] }], transitions: [] });
    expect(svg).toMatch(/<g class="oak-zone" data-id="a"[^>]*style="--nf:url\(#oak-g-soft-ffffff-90\)">/);
  });

  it('that a scene takes from a box are still there for the others', async () => {
    const doc: JsonObject = { format: 2, ...DOCS.flow, animate: { steps: [{ actions: [{ do: 'set', on: 'a', look: { shadowX: 12, fill: '#00ff00' } }, { do: 'set', on: 'f1', look: { color: '#00ff00' } }] }] } };
    const spec = specOf(doc);
    const svg = applyMotion((await renderDiagram(spec)).svg, motionOptionsOf(spec, { hover: false }));
    expect(svg).toContain('@keyframes');
    expect(repeatedIn(svg)).toEqual([]);
    for (const id of usedIn(svg)) expect(idsIn(svg)).toContain(id);
  });

  it('of a page with several diagrams are there once each', async () => {
    const pages = await renderPages(parsePages({ type: 'pages', format: 2, pages: Object.values(DOCS).map((diagram, i) => ({ id: `p${i}`, name: `p${i}`, diagram })) }), '.');
    const html = pagesHtml('x', pages);
    expect(repeatedIn(html)).toEqual([]);
    for (const id of usedIn(html)) expect(idsIn(html)).toContain(id);
  });

  it('are as they were in a file without a format', async () => {
    const svg = await svgOf({ type: 'flow', nodes: [{ id: 'a' }], edges: [], shapes: SHAPES.map(({ weight: _weight, ...shape }) => shape).slice(0, 4) });
    expect(svg.match(/<g class="oak-shape sh-arrow[^>]*><defs><marker id="[^"]+" class="oak-mk-tone" style="color:var\(--sh\)"/g)).toHaveLength(4);
  });
});

describe('the heads of the free arrows of a file with a format', () => {
  it('have the colour that their group gives them', async () => {
    const svg = await svgOf({ format: 2, ...DOCS.flow });
    const tones = [...svg.matchAll(/<marker id="shm-arrow-([\da-z]+)[^"]*" class="oak-mk-tone" style="color:([^"]+)"/g)].map(([, name, color]) => [name, color]);
    expect(tones).toEqual([['base', 'var(--blue)'], ['red', 'var(--c-red)'], ['0b4f59', '#0b4f59']]);
  });
});

describe('withSharedDefs', () => {
  const def = (id: string, to: string): string => `<defs><linearGradient id="${id}"><stop stop-color="${to}"/></linearGradient></defs>`;

  it('gives the same text when nothing is repeated', () => {
    const svg = `<svg viewBox="0 0 1 1"><defs></defs>${def('a', 'red')}${def('b', 'red')}</svg>`;
    expect(withSharedDefs(svg)).toBe(svg);
  });

  it('leaves two contents with one id alone', () => {
    const svg = `<svg>${def('a', 'red')}${def('a', 'blue')}</svg>`;
    expect(withSharedDefs(svg)).toBe(svg);
  });

  it('writes one of the equal ones, with the rest as it was', () => {
    expect(withSharedDefs(`<svg><g>${def('a', '$&')}</g><g>${def('b', 'red')}${def('a', '$&')}</g></svg>`)).toBe(`<svg>${def('a', '$&')}<g></g><g>${def('b', 'red')}</g></svg>`);
  });
});
