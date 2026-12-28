import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ZodError } from 'zod';
import { describe, expect, it } from 'vitest';
import { drawSource } from './draw-source.js';
import { noFileRefs } from './diagram-ref.js';
import { validateSource } from './assist/validate.js';
import { listedEntry } from './live-files.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { FORMAT_MAX } from 'oak-format/engine/specs/look.js';
import { definitionsOf } from 'oak-format/engine/model/look/definitions.js';
import { parsePages } from './pages.js';
import { canRead, checkDiagram, readDiagram, readPages } from 'oak-format/engine/read-diagram.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { formatOf, loadSource } from './source.js';
import { EXAMPLES } from './test-utils/examples.js';
import { DiagramSpecSchema, isPagesInput } from 'oak-format/engine/types.js';

const flow = (node: JsonObject = {}, more: JsonObject = {}): JsonObject => ({
  type: 'flow',
  format: 2,
  colors: { marca: '#c33c00' },
  styles: { '.critico': { order: 1, fill: '#fde8e8', stroke: 'marca' } },
  nodes: [{ id: 'a', label: 'A', ...node }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b' }],
  ...more,
});
const page = (node: JsonObject = {}): JsonObject => ({ type: 'flow', nodes: [{ id: 'a', label: 'A', ...node }], edges: [] });
const pages = (diagram: JsonObject, more: JsonObject = {}): JsonObject => ({ type: 'pages', format: 2, pages: [{ id: 'p', name: 'P', diagram: page() }, { id: 'q', name: 'Q', diagram }], ...more });
const colors = (count: number, prefix: string): JsonObject => Object.fromEntries(Array.from({ length: count }, (_, i) => [`${prefix}${i}`, '#000000']));

function pathsOf(work: () => unknown): string[] {
  try {
    work();
  } catch (err) {
    if (err instanceof ZodError) return err.issues.map((i) => i.path.join('.'));
    throw err;
  }
  return [];
}

describe('readDiagram', () => {
  it.each(EXAMPLES)('gives for %s what the schema gives, and no notice', (name, path) => {
    const { data } = loadSource(readFileSync(path, 'utf8'), formatOf(name) ?? 'json');
    if (isPagesInput(data)) return expect(readPages(data).notices).toEqual([]);
    const { spec, notices } = readDiagram(data);
    if (spec.format === undefined) expect(spec).toEqual(DiagramSpecSchema.parse(data));
    expect(notices).toEqual([]);
  });

  it('gives the final look of each element', () => {
    const { spec, notices } = readDiagram(flow({ class: 'critico' }));
    expect(spec).toMatchObject({ nodes: [{ fill: '#fde8e8', stroke: '#c33c00' }, { id: 'b' }] });
    expect(notices).toEqual([]);
  });

  it('says that a diagram has a format, also for the pages of a file that has it', () => {
    expect(readDiagram(flow()).spec.format).toBe(2);
    expect(readDiagram(page()).spec).not.toHaveProperty('format');
    expect(readDiagram(page(), definitionsOf(flow())).spec.format).toBe(2);
    expect(readPages(pages(page())).doc.pages.map(({ diagram }) => 'format' in diagram && diagram.format)).toEqual([2, 2]);
  });

  it('draws with a name that does not exist, and says it', async () => {
    const { spec, notices } = readDiagram(flow({ class: 'borrado', stroke: 'nada' }));
    expect(notices.map(({ path }) => path.join('.'))).toEqual(['nodes.0.class', 'nodes.0.stroke']);
    expect((await renderDiagram(spec)).svg).toBe((await renderDiagram(readDiagram(flow()).spec)).svg);
  });

  it('draws a packet whose icon does not exist without it, and says it', async () => {
    const packets = { pedido: { icon: 'car' }, bien: { icon: 'db' } };
    const { spec, notices } = readDiagram({ ...flow(), packets });
    expect(notices.map(({ path }) => path.join('.'))).toEqual(['packets.pedido.icon']);
    expect((await renderDiagram(spec)).svg).toBe((await renderDiagram(readDiagram(flow()).spec)).svg);
    expect(() => checkDiagram({ ...flow(), packets })).toThrow(/car/);
    expect(readPages(pages(page(), { packets })).notices.map(({ path }) => path.join('.'))).toEqual(['packets.pedido.icon']);
  });

  it('reads a document that changed after it was read', () => {
    const doc = flow({ class: 'critico' });
    readDiagram(doc);
    doc.styles = { '.critico': { order: 1, fill: '#000000' } };
    expect(readDiagram(doc).spec).toMatchObject({ nodes: [{ fill: '#000000' }, {}] });
  });

  it.each<[string, JsonObject, string[]]>([
    ['a format that is too new, and nothing else', flow({ id: 'a b' }, { format: 9 }), ['format']],
    ['a format that is not a number', flow({}, { format: 'dos' }), ['format']],
    ['a colour that is not one', flow({}, { colors: { marca: 'rojo' } }), ['colors.marca']],
    ['a style with a property that is not of a style', flow({}, { styles: { node: { order: 1, rotate: 3 } } }), ['styles.node.rotate']],
    ['definitions and elements at once', flow({ id: 'a b' }, { colors: { marca: 'rojo' } }), ['colors.marca', 'nodes.0.id']],
    ['a fill that is not a colour', flow({ fill: 'No es' }), ['nodes.0.fill']],
    ['a palette fill without format', { ...page({ fill: 'teal' }) }, ['nodes.0.fill']],
  ])('refuses %s', (_, doc, expected) => {
    expect(pathsOf(() => readDiagram(doc))).toEqual(expected);
  });

  it('says that the format is missing when that is what breaks the file', () => {
    const messages = (() => {
      try {
        readDiagram({ ...page({ fill: 'teal' }), colors: { marca: '#c33c00' } });
      } catch (err) {
        if (err instanceof ZodError) return err.issues.map((i) => i.message);
      }
      return [];
    })();
    expect(messages[0]).toContain('format 2');
  });

  it('takes the shared definitions of a page', () => {
    const file = pages(page(), { styles: { node: { order: 1, fill: 'teal' } } });
    expect(readDiagram(page(), definitionsOf(file)).spec).toMatchObject({ nodes: [{ fill: '#0b4f59' }] });
  });

  it('is what parseDiagram gives', () => {
    expect(parseDiagram(flow({ class: 'critico' }))).toEqual(readDiagram(flow({ class: 'critico' })).spec);
    expect(() => parseDiagram(3)).toThrow(ZodError);
  });
});

describe('checkDiagram', () => {
  it('refuses a name that does not exist, and accepts one that does', () => {
    expect(pathsOf(() => checkDiagram(flow({ class: 'borrado' })))).toEqual(['nodes.0.class']);
    expect(pathsOf(() => checkDiagram(flow({ class: 'critico' })))).toEqual([]);
  });

  it('refuses what needs a format that the file does not have', () => {
    expect(pathsOf(() => checkDiagram(page({ class: 'x' })))).toEqual(['nodes.0.class']);
  });

  it('gives each mistake once', () => {
    expect(pathsOf(() => checkDiagram(flow({ class: 'x', fill: 'No es', id: 'a b' }))).sort()).toEqual(['nodes.0.class', 'nodes.0.fill', 'nodes.0.id']);
  });

  it('works on a pages file', () => {
    expect(pathsOf(() => checkDiagram(pages(page({ class: 'x' }))))).toEqual(['pages.1.diagram.nodes.0.class']);
    expect(pathsOf(() => checkDiagram(pages(page({ class: 'x' }), { styles: { '.x': { order: 1 } } })))).toEqual([]);
    expect(pathsOf(() => checkDiagram(pages({ ...page(), format: 2 })))).toEqual(['pages.1.diagram.format']);
  });
});

describe('readPages', () => {
  it('resolves each page with its level and the shared one', () => {
    const { doc, notices } = readPages(pages({ ...page({ class: ['x', 'y'] }), styles: { '.y': { order: 1, stroke: 'marca' } } }, { colors: { marca: '#c33c00' }, styles: { '.x': { order: 7, fill: 'teal' } } }));
    expect(doc.pages[1]?.diagram).toMatchObject({ nodes: [{ fill: '#0b4f59', stroke: '#c33c00' }] });
    expect(notices).toEqual([]);
    expect(doc).toEqual(parsePages(pages(page({ fill: '#0b4f59', stroke: '#c33c00' }))));
  });

  it('gives the place of a mistake in the file', () => {
    expect(pathsOf(() => readPages(pages({ ...page(), colors: { teal: '#000000' } })))).toEqual(['pages.1.diagram.colors.teal']);
    expect(pathsOf(() => readPages(pages(page({ id: 'a b' }))))).toEqual(['pages.1.diagram.nodes.0.id']);
    expect(pathsOf(() => readPages({ ...pages(page()), format: FORMAT_MAX + 1 }))).toEqual(['format']);
    expect(pathsOf(() => readPages({ type: 'pages', format: 2 }))).toEqual(['pages']);
  });

  it('counts the colours of the whole file', () => {
    expect(canRead(pages({ ...page(), colors: colors(40, 'b') }, { colors: colors(60, 'a') }))).toBe(true);
    expect(pathsOf(() => readPages(pages({ ...page(), colors: colors(41, 'b') }, { colors: colors(60, 'a') })))).toEqual(['pages.1.diagram.colors.b40']);
  });
});

describe('where a file is read', () => {
  const text = (doc: JsonObject): string => JSON.stringify(doc);

  it('sends the notices with the drawing', async () => {
    const drawn = await drawSource({ file: 'a.json', text: text(flow({ class: 'borrado' })) }, noFileRefs);
    expect(drawn.meta.notices?.map(({ path }) => path.join('.'))).toEqual(['nodes.0.class']);
    expect((await drawSource({ file: 'a.json', text: text(flow()) }, noFileRefs)).meta).not.toHaveProperty('notices');
  });

  it('sends only the notices of the page that is drawn', async () => {
    const file = text(pages(page({ class: 'borrado' })));
    expect((await drawSource({ file: 'a.json', text: file, page: 'p' }, noFileRefs)).meta).not.toHaveProperty('notices');
    expect((await drawSource({ file: 'a.json', text: file, page: 'q' }, noFileRefs)).meta.notices).toHaveLength(1);
  });

  it('is an error when the assistant validates, and the file still opens', async () => {
    const doc = text(flow({ class: 'borrado' }));
    expect((await validateSource(doc, 'json')).map(({ path }) => path)).toEqual(['nodes.0.class']);
    expect(listedEntry('a.json', doc)?.valid).toBe(true);
    expect(listedEntry('a.json', text(flow({}, { format: 9 })))?.valid).toBe(false);
  });
});
