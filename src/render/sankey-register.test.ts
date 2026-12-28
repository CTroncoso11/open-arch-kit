import { describe, expect, it } from 'vitest';
import { parseOak } from 'oak-format/engine/dsl/index.js';
import { diagramMeta } from '../live-meta.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { TEMPLATES } from '../templates.js';
import { renderDiagram } from 'oak-format/engine/render/index.js';

const FILE = `sankey right format 3
dataset pedidos
  columns id number, ciudad text, pago text, total number
  row 1, Santiago, tarjeta, 100
  row 2, Temuco, caja, 50
data pedidos [steps: [ciudad, pago], sum: total]
`;

describe('a sankey as a file', () => {
  it('draws the rows of its dataset', async () => {
    const { data, errors } = parseOak(FILE);
    expect(errors).toEqual([]);
    const { spec } = readDiagram(data);
    const { svg } = await renderDiagram(spec);
    for (const name of ['Santiago', 'Temuco', 'tarjeta', 'caja']) expect(svg).toContain(name);
  });

  it('reports a bad query in its field', () => {
    expect(() => readDiagram({ type: 'sankey', format: 3, data: { from: 'x', top: 0 } })).toThrow();
  });

  it('is an empty page without nodes, and counts what it has', async () => {
    const empty = readDiagram({ type: 'sankey', format: 3 }).spec;
    expect((await renderDiagram(empty)).svg).toMatch(/<svg[^>]*><\/svg>$/);
    const { spec } = readDiagram({ type: 'sankey', format: 3, nodes: [{ id: 'a' }], links: [{ from: 'a', to: 'b', value: 1 }] });
    expect(diagramMeta(spec, await renderDiagram(spec))).toMatchObject({ kind: 'sankey', nodes: 2, edges: 1 });
  });

  it.each(['sankey', 'topic'])('%s has a template that opens without a notice', async (type) => {
    const found = TEMPLATES.find((template) => template.type === type);
    const { data, errors } = parseOak(found?.content ?? '');
    expect(errors).toEqual([]);
    const { spec, notices } = readDiagram(data);
    expect(notices).toEqual([]);
    expect((await renderDiagram(spec)).svg).not.toMatch(/NaN|undefined/);
  });
});
