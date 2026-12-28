import { describe, expect, it } from 'vitest';
import type { DataQuery, Dataset } from 'oak-format/engine/model/data/types.js';
import type { ChartKind } from 'oak-format/engine/model/parts/chart.js';
import { fitQuery, sampleDataset } from './chart-query.js';

const set = sampleDataset();
const from = 'pedidos';

/** The query after the chart takes each kind, one after another. */
function through(query: DataQuery, kinds: readonly ChartKind[], data: Dataset = set): DataQuery {
  return kinds.slice(1).reduce((now, kind, i) => fitQuery(kind, data, from, now, kinds[i]), query);
}

const [, product, city, total, units] = set.columns.map(({ name }) => name);
if (!product || !city || !total || !units) throw new Error('The sample changed.');

describe('fitQuery · another kind and back', () => {
  it.each<ChartKind>(['scatter', 'heatmap', 'pie', 'line', 'radar', 'funnel'])('keeps the category and the measure through %s', (kind) => {
    const query: DataQuery = { from, by: product, sum: units };
    expect(through(query, ['bar', kind, 'bar'])).toMatchObject(query);
  });

  it('keeps an average and a count through points', () => {
    expect(through({ from, by: product, avg: total }, ['bar', 'scatter', 'bar'])).toEqual({ from, by: product, avg: total });
    expect(through({ from, by: product, count: true }, ['bar', 'scatter', 'bar'])).toEqual({ from, by: product, count: true });
  });

  it('keeps the two axes and the sum of a matrix', () => {
    const query: DataQuery = { from, by: product, split: city, sum: total };
    expect(through(query, ['stacked', 'heatmap'])).toEqual({ from, x: product, y: city, sum: total });
    expect(through(query, ['stacked', 'heatmap', 'line', 'scatter', 'funnel', 'pie', 'stacked'])).toEqual(query);
  });

  it('puts what was measured on the vertical axis of the points', () => {
    expect(through({ from, by: product, sum: total }, ['bar', 'scatter'])).toEqual({ from, x: units, y: total, color: product });
  });
});
