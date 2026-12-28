import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toJson } from '../../json-value.js';
import { formatOf, loadSource } from '../../source.js';
import { TEMPLATES } from '../../templates.js';
import { EXAMPLES } from '../../test-utils/examples.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { neededFormat, raiseFormat } from 'oak-format/engine/model/look/format.js';

const asDoc = (data: unknown): JsonObject => {
  const json = toJson(data);
  if (!isObject(json)) throw new Error('not a document');
  return json;
};

const example = (name: string, path: string): JsonObject => asDoc(loadSource(readFileSync(path, 'utf8'), formatOf(name) ?? 'json').data);

const flow = (node: JsonObject = {}, edge: JsonObject = {}, more: JsonObject = {}): JsonObject => ({
  type: 'flow',
  nodes: [{ id: 'a', ...node }, { id: 'b' }],
  edges: [{ from: 'a', to: 'b', ...edge }],
  ...more,
});
const er = (relation: JsonObject): JsonObject => ({ type: 'er', entities: [{ id: 'a' }, { id: 'b' }], relations: [{ from: 'a', to: 'b', ...relation }] });
const shape = (look: JsonObject): JsonObject => flow({}, {}, { shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, ...look }] });
const pages = (...diagrams: JsonObject[]): JsonObject => ({ type: 'pages', pages: diagrams.map((diagram, i) => ({ id: `p${i}`, name: `P${i}`, diagram })) });

/** Nothing for a file without `format`, and never more than the one that it says. */
const expectNoMore = (doc: JsonObject, name: string): void => {
  if (doc.format === undefined) expect(neededFormat(doc), name).toBeUndefined();
  else expect(neededFormat(doc) ?? 1, name).toBeLessThanOrEqual(Number(doc.format));
};

describe('neededFormat', () => {
  it.each(EXAMPLES)('is no more than what %s says', (name, path) => {
    expectNoMore(example(name, path), name);
  });

  it('sees an own icon in a drawing without boxes', () => {
    expect(neededFormat({ type: 'sequence', actors: [{ id: 'a', label: 'A', icon: 'own:caja' }], messages: [] })).toBe(2);
    expect(neededFormat({ type: 'sequence', actors: [{ id: 'a', label: 'A', icon: 'user' }], messages: [] })).toBeUndefined();
  });

  it('is no more than what the templates say', () => {
    for (const template of TEMPLATES) expectNoMore(asDoc(loadSource(template.content, template.format).data), template.id);
  });

  it.each<[string, JsonObject]>([
    ['the class of a box', flow({ class: 'critico' })],
    ['the classes of a connection', flow({}, { class: ['critico', 'urgente'] })],
    ['the class of a free shape', shape({ class: 'critico' })],
    ['opacity', flow({ opacity: 0.5 })],
    ['opacity of a free shape', shape({ opacity: 0.5 })],
    ['travel', flow({}, { travel: 'both' })],
    ['a numeric weight', flow({}, { weight: 3 })],
    ['a numeric weight of a free shape', shape({ weight: 3 })],
    ['line in a box', flow({ line: 'dashed' })],
    ['weight in a box', flow({ weight: 'thick' })],
    ['the palette in a fill', flow({ fill: 'teal' })],
    ['a name in a stroke', flow({ stroke: 'marca' })],
    ['a name in the colour of a connection', flow({}, { color: 'marca' })],
    ['a name in the colour of a text', flow({ textColor: 'marca' })],
    ['a name in the colour of a free shape', shape({ color: 'marca' })],
    ['colour in an er relation', er({ color: 'red' })],
    ['weight in an er relation', er({ weight: 'thick' })],
    ['colour in a class relation', { type: 'class', classes: [{ id: 'a' }], relations: [{ from: 'a', to: 'a', color: 'red' }] }],
    ['colors', flow({}, {}, { colors: { marca: '#c33c00' } })],
    ['styles', flow({}, {}, { styles: { node: { order: 1, shadow: 'soft' } } })],
    ['a box in a nested zone', { type: 'architecture', zones: [{ id: 'z', title: 'Z', zones: [{ id: 'y', title: 'Y', nodes: [{ id: 'a', title: 'A', class: 'x' }] }] }], edges: [] }],
    ['a composite state', { type: 'state', states: [{ id: 'a', class: 'x', states: [{ id: 'b' }] }] }],
    ['the child of a composite state', { type: 'state', states: [{ id: 'a', states: [{ id: 'b', opacity: 1 }] }] }],
    ['a free shape on a gantt', { type: 'gantt', sections: [], shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, class: 'x' }] }],
    ['the shared colours of a pages file', { ...pages(flow()), colors: { marca: '#c33c00' } }],
    ['one page', pages(flow(), flow({ class: 'x' }))],
  ])('is 2 for %s', (_, doc) => {
    expect(neededFormat(doc)).toBe(2);
  });

  it.each<[string, JsonObject]>([
    ['the look of today', flow({ fill: '#ffffff', stroke: '#000000', textColor: 'red', shadow: 'soft' }, { color: 'red', weight: 'thick', line: 'dashed', motion: 'dot' })],
    ['a free shape of today', shape({ color: 'teal', fill: true, line: 'dashed', weight: 'thin' })],
    ['a route of today', er({ route: 'curved', motion: 'dot' })],
    ['lists that are not lists', { type: 'flow', nodes: 3, edges: 'x', shapes: [null, 1] }],
    ['a page in another file', pages({ file: 'otro.oak' })],
  ])('is nothing for %s', (_, doc) => {
    expect(neededFormat(doc)).toBeUndefined();
  });
});

describe('raiseFormat', () => {
  it('returns the same object when there is nothing to raise', () => {
    for (const doc of [flow(), pages(flow()), { ...flow({ class: 'x' }), format: 2 }, { ...flow(), format: 2 }, { ...flow({ class: 'x' }), format: 5 }]) expect(raiseFormat(doc)).toBe(doc);
  });

  it('writes the format beside the type and does not touch its input', () => {
    const doc = flow({ class: 'x' });
    const raised = raiseFormat(doc);
    expect(raised).toEqual({ ...doc, format: 2 });
    expect(Object.keys(raised).slice(0, 2)).toEqual(['type', 'format']);
    expect(doc).not.toHaveProperty('format');
  });

  it('raises a smaller number in its place', () => {
    const raised = raiseFormat({ format: 1, ...flow({ class: 'x' }) });
    expect(Object.entries(raised)[0]).toEqual(['format', 2]);
  });

  it('writes the format of a page on the root of the file', () => {
    const doc = pages(flow(), flow({ class: 'x' }));
    expect(raiseFormat(doc)).toEqual({ ...doc, format: 2 });
  });
});

describe('lookElements', () => {
  it('gives each element with its role and its path', () => {
    const doc: JsonObject = {
      type: 'architecture',
      nodes: [{ id: 'a', title: 'A' }],
      zones: [{ id: 'z', title: 'Z', nodes: [{ id: 'b', title: 'B' }] }],
      edges: [{ from: 'a', to: 'b' }],
      shapes: [{ id: 's', kind: 'rect', x: 0, y: 0 }, { id: 't', kind: 'arrow', x: 0, y: 0, x2: 1, y2: 1 }],
    };
    expect(lookElements(doc).map(({ role, path }) => [role, path.join('.')])).toEqual([
      ['node', 'nodes.0'],
      ['node', 'zones.0.nodes.0'],
      ['edge', 'edges.0'],
      ['shape', 'shapes.0'],
      ['arrow', 'shapes.1'],
    ]);
    expect(lookElements(er({})).map(({ role }) => role)).toEqual(['node', 'node', 'relation']);
  });

  it('reaches each state once', () => {
    const doc: JsonObject = { type: 'state', states: [{ id: 'a', states: [{ id: 'b' }] }], transitions: [] };
    expect(lookElements(doc).map(({ path }) => path.join('.'))).toEqual(['states.0', 'states.0.states.0']);
  });
});
