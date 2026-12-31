import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { objects, strings } from 'oak-format/engine/model/parts/common.js';
import { chartEditCommand } from './chart.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-21T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const run = (doc: JsonObject, args: unknown): CommandResult => chartEditCommand.execute(doc, args, CTX);

function changed(result: CommandResult): JsonObject {
  if (result.refused !== undefined) throw new Error(result.refused);
  if (!result.doc) throw new Error(`sin cambios: ${result.summary}`);
  return result.doc;
}

const CHART = (): JsonObject => ({
  type: 'chart',
  title: 'Ventas',
  categories: ['Chile', 'Perú', 'Colombia'],
  series: [
    { name: '2025', values: [10, 20, 30] },
    { name: '2026', values: [11, 21], status: 'prop' },
  ],
});

const categoriesOf = (doc: JsonObject): string[] => strings(doc.categories);
const seriesOf = (doc: JsonObject): JsonObject[] => objects(doc.series);

describe('chart_edit command', () => {
  it('is a diagram command only for charts with a detailed Spanish description', () => {
    expect(chartEditCommand.name).toBe('chart_edit');
    expect(chartEditCommand.title).toBe('Editar gráfico');
    expect(chartEditCommand.scope).toBe('diagram');
    expect(chartEditCommand.types).toEqual(['chart']);
    expect(chartEditCommand.description).toMatch(/Un solo paso deshacible/);
    for (const action of ['value', 'values', 'add_category', 'add_series', 'remove', 'rename', 'kind']) {
      expect(chartEditCommand.description, action).toContain(action);
    }
    expect(chartEditCommand.description).toContain('bar, hbar, stacked, line, area, pie, donut, combo, scatter, radar, funnel, heatmap');
  });

  it('refuses diagrams that are not charts in Spanish', () => {
    const flow: JsonObject = { type: 'flow', nodes: [], edges: [] };
    const result = run(flow, { action: 'kind', kind: 'pie' });
    expect(result.refused).toBe('chart_edit: no aplica a este diagrama (sí: chart).');
    expect(result.doc).toBeUndefined();
    expect(run({ type: 'sequence', participants: [], steps: [] }, { action: 'value', series: 0, category: 0, value: 1 }).refused).toBe(
      'chart_edit: no aplica a este diagrama (sí: chart).',
    );
  });
});

describe('chart_edit · value', () => {
  it('changes a value by series and category names, padding a short series', () => {
    const result = run(CHART(), { action: 'value', series: '2026', category: 'Colombia', value: 7.5 });
    const doc = changed(result);
    expect(getAt(doc, 'series.1.values')).toEqual([11, 21, 7.5]);
    expect(result.touched).toEqual(['series.1.values.2']);
    expect(result.selection).toEqual({ kind: 'node', ids: ['series.1.values.2'] });
    expect(result.summary).toContain('2026 · Colombia');
  });

  it('changes a value by series and category index', () => {
    const result = run(CHART(), { action: 'value', series: 0, category: 1, value: 25 });
    expect(getAt(changed(result), 'series.0.values')).toEqual([10, 25, 30]);
    expect(result.touched).toEqual(['series.0.values.1']);
  });

  it('accepts numeric strings as indexes when no name matches', () => {
    const result = run(CHART(), { action: 'value', series: '0', category: '2', value: 35 });
    expect(getAt(changed(result), 'series.0.values')).toEqual([10, 20, 35]);
  });

  it('follows editValue rules for zero padding and no-ops', () => {
    const padded = changed(run(CHART(), { action: 'value', series: 1, category: 2, value: 0 }));
    expect(getAt(padded, 'series.1.values')).toEqual([11, 21, 0]);
    const same = run(CHART(), { action: 'value', series: '2025', category: 'Perú', value: 20 });
    expect(same.doc).toBeUndefined();
    expect(same.refused).toBeUndefined();
    expect(same.summary).toMatch(/^Sin cambios: /);
  });

  it('refuses unknown series and categories with the available options', () => {
    expect(run(CHART(), { action: 'value', series: 'No existe', category: 0, value: 1 }).refused).toMatch(
      /^chart_edit: no existe la serie «No existe»\. Series: 2025 \(0\), 2026 \(1\)\.$/,
    );
    expect(run(CHART(), { action: 'value', series: 5, category: 0, value: 1 }).refused).toBe(
      'chart_edit: la serie 5 no existe (0 a 1).',
    );
    expect(run(CHART(), { action: 'value', series: 0, category: 'Nada', value: 1 }).refused).toMatch(
      /^chart_edit: no existe la categoría «Nada»\. Categorías: Chile \(0\), Perú \(1\), Colombia \(2\)\.$/,
    );
    expect(run(CHART(), { action: 'value', series: 0, category: 3, value: 1 }).refused).toBe(
      'chart_edit: la categoría 3 no existe (0 a 2).',
    );
  });
});

describe('chart_edit · values', () => {
  it('replaces every value of a series, padding missing ones with zeros', () => {
    const result = run(CHART(), { action: 'values', series: '2026', values: [5, 6] });
    const doc = changed(result);
    expect(getAt(doc, 'series.1.values')).toEqual([5, 6, 0]);
    expect(result.touched).toEqual(['series.1.values.0', 'series.1.values.1', 'series.1.values.2']);
    expect(result.selection).toEqual({
      kind: 'node',
      ids: ['series.1.values.0', 'series.1.values.1', 'series.1.values.2'],
    });
  });

  it('accepts a series index and reports no change when values are already equal', () => {
    const byIndex = run(CHART(), { action: 'values', series: 0, values: [1, 2, 3] });
    expect(getAt(changed(byIndex), 'series.0.values')).toEqual([1, 2, 3]);
    const same = run(CHART(), { action: 'values', series: '2025', values: [10, 20, 30] });
    expect(same.doc).toBeUndefined();
    expect(same.summary).toMatch(/^Sin cambios: /);
  });

  it('refuses too many values and unknown series', () => {
    expect(run(CHART(), { action: 'values', series: '2025', values: [1, 2, 3, 4] }).refused).toBe(
      'chart_edit: el gráfico tiene 3 categorías; se recibieron 4 valores.',
    );
    expect(run(CHART(), { action: 'values', series: 'Otra', values: [1] }).refused).toMatch(/^chart_edit: no existe la serie/);
  });
});

describe('chart_edit · add_category', () => {
  it('inserts a category at the given index with a zero in every series', () => {
    const result = run(CHART(), { action: 'add_category', at: 1, name: 'Bolivia' });
    const doc = changed(result);
    expect(categoriesOf(doc)).toEqual(['Chile', 'Bolivia', 'Perú', 'Colombia']);
    expect(getAt(doc, 'series.0.values')).toEqual([10, 0, 20, 30]);
    expect(getAt(doc, 'series.1.values')).toEqual([11, 0, 21]);
    expect(result.touched).toEqual(['categories.1']);
    expect(result.selection).toEqual({ kind: 'node', ids: ['categories.1'] });
  });

  it('appends at the end when at is omitted', () => {
    const result = run(CHART(), { action: 'add_category', name: 'Ecuador' });
    const doc = changed(result);
    expect(categoriesOf(doc)).toEqual(['Chile', 'Perú', 'Colombia', 'Ecuador']);
    expect(getAt(doc, 'series.0.values')).toEqual([10, 20, 30, 0]);
    expect(getAt(doc, 'series.1.values')).toEqual([11, 21, 0, 0]);
    expect(result.selection).toEqual({ kind: 'node', ids: ['categories.3'] });
  });

  it('refuses an out-of-range index and charts without categories', () => {
    expect(run(CHART(), { action: 'add_category', at: 4, name: 'X' }).refused).toBe(
      'chart_edit: índice de categoría 4 fuera de rango (0 a 3).',
    );
    expect(run({ type: 'chart', series: [{ name: 'S', values: [] }] }, { action: 'add_category', at: 0, name: 'X' }).refused).toBe(
      'chart_edit: no se pudo agregar la categoría: falta categories en el gráfico.',
    );
  });
});

describe('chart_edit · add_series', () => {
  it('appends a series with its values aligned to the categories', () => {
    const result = run(CHART(), { action: 'add_series', name: '2027', values: [1, 2, 3] });
    const doc = changed(result);
    expect(seriesOf(doc)[2]).toEqual({ name: '2027', values: [1, 2, 3] });
    expect(result.touched).toEqual(['series.2']);
    expect(result.selection).toEqual({ kind: 'node', ids: ['series.2'] });
  });

  it('pads missing values with zeros and defaults to all zeros', () => {
    const short = changed(run(CHART(), { action: 'add_series', name: 'Corta', values: [5] }));
    expect(seriesOf(short)[2]).toEqual({ name: 'Corta', values: [5, 0, 0] });
    const empty = changed(run(CHART(), { action: 'add_series', name: 'Vacía' }));
    expect(seriesOf(empty)[2]).toEqual({ name: 'Vacía', values: [0, 0, 0] });
  });

  it('refuses too many values', () => {
    expect(run(CHART(), { action: 'add_series', name: 'X', values: [1, 2, 3, 4] }).refused).toBe(
      'chart_edit: el gráfico tiene 3 categorías; se recibieron 4 valores.',
    );
  });
});

describe('chart_edit · remove', () => {
  it('removes a series by name and a category by index', () => {
    const bySeries = run(CHART(), { action: 'remove', series: '2025' });
    const doc = changed(bySeries);
    expect(seriesOf(doc).map((s) => s.name)).toEqual(['2026']);
    expect(bySeries.touched).toEqual(['series.0']);
    expect(bySeries.selection).toEqual({ kind: 'none' });

    const byCategory = run(CHART(), { action: 'remove', categories: 1 });
    const col = changed(byCategory);
    expect(categoriesOf(col)).toEqual(['Chile', 'Colombia']);
    expect(getAt(col, 'series.0.values')).toEqual([10, 30]);
    expect(getAt(col, 'series.1.values')).toEqual([11]);
  });

  it('removes several series and categories together in one step', () => {
    const result = run(CHART(), { action: 'remove', series: ['2025'], categories: ['Chile', 2] });
    const doc = changed(result);
    expect(seriesOf(doc).map((s) => s.name)).toEqual(['2026']);
    expect(categoriesOf(doc)).toEqual(['Perú']);
    expect(getAt(doc, 'series.0.values')).toEqual([21]);
    expect(result.touched).toEqual(['series.0', 'categories.0', 'categories.2']);
  });

  it('deduplicates repeated selectors before checking how many remain', () => {
    const result = run(CHART(), { action: 'remove', series: [0, 0] });
    expect(seriesOf(changed(result)).map((s) => s.name)).toEqual(['2026']);
  });

  it('refuses removing everything or selecting nothing', () => {
    expect(run(CHART(), { action: 'remove' }).refused).toBe('chart_edit: remove necesita series o categories.');
    expect(run(CHART(), { action: 'remove', series: '2025', categories: [] }).refused).toMatch(/^chart_edit: /);
    expect(run(CHART(), { action: 'remove', series: ['2025', '2026'] }).refused).toBe(
      'chart_edit: no se puede eliminar: el gráfico debe conservar al menos una serie y una categoría.',
    );
    expect(run(CHART(), { action: 'remove', categories: ['Chile', 'Perú', 'Colombia'] }).refused).toBe(
      'chart_edit: no se puede eliminar: el gráfico debe conservar al menos una serie y una categoría.',
    );
    expect(run(CHART(), { action: 'remove', series: 'Nada' }).refused).toMatch(/^chart_edit: no existe la serie/);
    expect(run(CHART(), { action: 'remove', categories: 'Nada' }).refused).toMatch(/^chart_edit: no existe la categoría/);
  });
});

describe('chart_edit · rename', () => {
  it('renames a series by name or index, keeping its other fields', () => {
    const byName = run(CHART(), { action: 'rename', series: '2025', name: 'Año 2025' });
    const doc = changed(byName);
    expect(getAt(doc, 'series.0.name')).toBe('Año 2025');
    expect(byName.touched).toEqual(['series.0']);
    expect(byName.selection).toEqual({ kind: 'node', ids: ['series.0'] });

    const byIndex = run(CHART(), { action: 'rename', series: 1, name: 'Meta' });
    const renamed = changed(byIndex);
    expect(getAt(renamed, 'series.1.name')).toBe('Meta');
    expect(getAt(renamed, 'series.1.status')).toBe('prop');
  });

  it('renames a category by name or index', () => {
    const byName = run(CHART(), { action: 'rename', category: 'Perú', name: 'Bolivia' });
    const doc = changed(byName);
    expect(categoriesOf(doc)).toEqual(['Chile', 'Bolivia', 'Colombia']);
    expect(byName.touched).toEqual(['categories.1']);
    expect(byName.selection).toEqual({ kind: 'node', ids: ['categories.1'] });

    const byIndex = run(CHART(), { action: 'rename', category: 0, name: '' });
    expect(categoriesOf(changed(byIndex))).toEqual(['', 'Perú', 'Colombia']);
  });

  it('reports no change for the same name and refuses ambiguous or unknown targets', () => {
    const same = run(CHART(), { action: 'rename', series: '2025', name: '2025' });
    expect(same.doc).toBeUndefined();
    expect(same.summary).toMatch(/^Sin cambios: /);
    expect(run(CHART(), { action: 'rename', name: 'X' }).refused).toBe('chart_edit: rename necesita series o category (exactamente uno).');
    expect(run(CHART(), { action: 'rename', series: '2025', category: 'Chile', name: 'X' }).refused).toBe(
      'chart_edit: rename necesita series o category (exactamente uno).',
    );
    expect(run(CHART(), { action: 'rename', series: 'Nada', name: 'X' }).refused).toMatch(/^chart_edit: no existe la serie/);
    expect(run(CHART(), { action: 'rename', category: 'Nada', name: 'X' }).refused).toMatch(/^chart_edit: no existe la categoría/);
  });
});

describe('chart_edit · kind', () => {
  it('accepts every chart kind supported by chartKind', () => {
    const base: JsonObject = { type: 'chart', categories: ['A'], series: [{ name: 'S', values: [1] }] };
    for (const kind of ['bar', 'hbar', 'stacked', 'line', 'area', 'pie', 'donut', 'combo', 'radar', 'funnel', 'heatmap', 'scatter']) {
      const result = run(base, { action: 'kind', kind });
      expect(changed(result).kind, kind).toBe(kind);
      expect(result.touched).toEqual([]);
    }
  });

  it('reports no change when the kind is already set and refuses unknown kinds', () => {
    const doc: JsonObject = { ...CHART(), kind: 'pie' };
    const same = run(doc, { action: 'kind', kind: 'pie' });
    expect(same.doc).toBeUndefined();
    expect(same.summary).toMatch(/^Sin cambios: /);
    const bad = run(doc, { action: 'kind', kind: 'burbuja' });
    expect(bad.refused).toMatch(/^chart_edit:/);
    expect(bad.refused).toContain('bar');
  });
});

describe('chart_edit · validation', () => {
  it('refuses unknown actions and invalid argument shapes in Spanish', () => {
    expect(run(CHART(), { action: 'voltear' }).refused).toMatch(/^chart_edit:/);
    expect(run(CHART(), { action: 'value', series: -1, category: 0, value: 1 }).refused).toMatch(/^chart_edit:/);
    expect(run(CHART(), { action: 'value', series: 0, category: 0 }).refused).toMatch(/^chart_edit: value:/);
    expect(run(CHART(), { action: 'add_category', at: -1, name: 'X' }).refused).toMatch(/^chart_edit: at:/);
    expect(run(CHART(), { action: 'add_series', name: '' }).refused).toMatch(/^chart_edit: name:/);
  });
});

describe('chart_edit values, written at once', () => {
  it('changes only what is different, and fills with zeros only as far as it needs', () => {
    const doc = (values: number[]): JsonObject => ({ type: 'chart', kind: 'bar', categories: ['a', 'b', 'c', 'd'], series: [{ name: 's', values }] });
    const edit = (before: number[], values: number[]) => run(doc(before), { action: 'values', series: 0, values });
    expect(edit([1, 2, 3, 4], [1, 5]).touched).toEqual(['series.0.values.1', 'series.0.values.2', 'series.0.values.3']);
    expect(getAt(edit([1], [1, 0, 7]).doc ?? {}, 'series.0.values')).toEqual([1, 0, 7, 0]);
    expect(edit([1, 2, 0, 0], [1, 2]).doc).toBeUndefined();
  });
});
