import { describe, expect, it } from 'vitest';
import { diagramMeta } from './live-meta.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { FAST_LAYOUT_ABOVE } from 'oak-format/engine/render/graph.js';

describe('diagramMeta', () => {
  it('counts nodes and edges and rounds the size', async () => {
    const spec = parseDiagram({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] });
    const meta = diagramMeta(spec, await renderDiagram(spec));
    expect(meta).toMatchObject({ kind: 'flow', nodes: 2, edges: 1 });
    expect(meta).not.toHaveProperty('warnings');
  });

  it('counts what a chart draws from a table, and the points and the cells of the others', async () => {
    const datasets = { ventas: { columns: [{ name: 'id', type: 'number' }, { name: 'dia', type: 'text' }, { name: 'total', type: 'number' }], rows: [[1, 'lun', 5], [2, 'mar', 7], [3, 'lun', 9]] } };
    const metaOf = async (kind: string, data: object) => {
      const spec = parseDiagram({ type: 'chart', format: 3, kind, datasets, data: { from: 'ventas', ...data } });
      return diagramMeta(spec, await renderDiagram(spec));
    };
    expect(await metaOf('bar', { by: 'dia', sum: 'total' })).toMatchObject({ nodes: 2, edges: 1 });
    expect(await metaOf('scatter', { x: 'id', y: 'total', color: 'dia' })).toMatchObject({ nodes: 3, edges: 2, marks: 'points' });
    expect(await metaOf('heatmap', { x: 'dia', y: 'id', sum: 'total' })).toMatchObject({ nodes: 2, edges: 3, marks: 'cells' });
    expect((await metaOf('line', { by: 'dia', sum: 'total' })).warnings).toEqual([expect.stringContaining('chart-unordered-axis')]);
  });

  it('carries the warning of a very large diagram drawn with the fast layout', async () => {
    const ids = Array.from({ length: FAST_LAYOUT_ABOVE + 1 }, (_, i) => `n${i}`);
    const spec = parseDiagram({ type: 'architecture', nodes: ids.map((id) => ({ id, title: id })), edges: [{ from: 'n0', to: 'n1' }] });
    const meta = diagramMeta(spec, await renderDiagram(spec));
    expect(meta).toMatchObject({ kind: 'architecture', nodes: ids.length, warnings: [expect.stringContaining('distribución rápida')] });
  }, 30_000);
});
