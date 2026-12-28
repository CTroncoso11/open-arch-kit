import { describe, expect, it } from 'vitest';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { exportMermaid, type Exported } from './index.js';

const datasets = { ventas: { columns: [{ name: 'id', type: 'number' }, { name: 'mes', type: 'text' }, { name: 'total', type: 'number' }], rows: [[1, 'Ene', 10], [2, 'Feb', 20], [3, 'Ene', 5]] } };
const exported = (more: object): Exported => exportMermaid(readDiagram({ type: 'chart', format: 3, datasets, ...more }).spec);

describe('charts in Mermaid', () => {
  it.each(['combo', 'scatter', 'radar', 'funnel', 'heatmap'])('%s has no form there, and says so', (kind) => {
    const { text, losses } = exported({ kind, data: { from: 'ventas', by: 'mes', x: 'mes', y: 'total', sum: 'total' } });
    expect(text).toBe('');
    expect(losses).toEqual([expect.stringContaining(`"${kind}"`)]);
  });

  it('writes the values that a query gives', () => {
    const { text, losses } = exported({ kind: 'bar', data: { from: 'ventas', by: 'mes', sum: 'total' } });
    expect(text).toContain('bar [15, 20]');
    expect(text).toContain('Ene');
    expect(losses.some((loss) => loss.includes('datasets'))).toBe(true);
  });

  it('is nothing for a sankey, with its loss', () => {
    const { spec } = readDiagram({ type: 'sankey', format: 3, links: [{ from: 'a', to: 'b', value: 1 }] });
    expect(exportMermaid(spec)).toMatchObject({ text: '', losses: [expect.stringContaining('sankey')] });
  });
});
