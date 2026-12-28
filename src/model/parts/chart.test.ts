import { describe, expect, it } from 'vitest';
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { PIE_START, chart, chartKind, editTransfer, editValue, freeStep, hasOnlyIntegers, pathAfterRemoval, pieAngleAt, pieBoundaries, pieStep, setValue, settle, snapValue, transfer, valueStep } from 'oak-format/engine/model/parts/chart.js';
import { objects, strings } from 'oak-format/engine/model/parts/common.js';
import { partKind, PARTS } from './index.js';

const doc = (): JsonObject => ({
  type: 'chart',
  title: 'Ventas',
  categories: ['Chile', 'Perú', 'Colombia'],
  series: [
    { name: '2025', values: [10, 20, 30] },
    { name: '2026', values: [11, 21], status: 'prop' },
  ],
});

const cats = (d: JsonObject): string[] => strings(d.categories);
const names = (d: JsonObject): string[] => objects(d.series).map((s) => String(s.name));
const values = (d: JsonObject): unknown[] => objects(d.series).map((s) => s.values);

describe('chart parts', () => {
  it('is registered and knows its roles and names', () => {
    expect(partKind(doc())).toBe('chart');
    expect(PARTS.chart).toBe(chart);
    expect(chart.role(doc(), '')).toBe('root');
    expect(chart.role(doc(), 'series.1')).toBe('series');
    expect(chart.role(doc(), 'series.0.values.2')).toBe('value');
    expect(chart.role(doc(), 'categories.1')).toBe('category');
    expect(chart.role(doc(), 'series.2')).toBeUndefined();
    expect(chart.role(doc(), 'categories.3')).toBeUndefined();
    expect(chart.role(doc(), 'series.0.values.3')).toBeUndefined();
    expect(chart.name(doc(), 'series.1.values.0')).toBe('2026 · Chile');
    expect(chart.name(doc(), 'series.0')).toBe('2025');
    expect(chart.name(doc(), 'categories.2')).toBe('Colombia');
    expect(chart.name(doc(), '')).toBe('Ventas');
  });

  it('adds a series with zeros, or a copy of the selected series after it', () => {
    const fresh = chart.add(doc(), 'series', []);
    expect(fresh?.paths).toEqual(['series.2']);
    expect(getAt(fresh?.doc ?? {}, 'series.2')).toEqual({ name: 'Serie 3', values: [0, 0, 0] });
    const copy = chart.add(doc(), 'series', ['series.0.values.1']);
    expect(copy?.paths).toEqual(['series.1']);
    expect(getAt(copy?.doc ?? {}, 'series.1')).toEqual({ name: 'Serie 3', values: [10, 20, 30] });
    expect(names(copy?.doc ?? {})).toEqual(['2025', 'Serie 3', '2026']);
  });

  it('adds a category after the selected column (0 in every series) or at the end', () => {
    const after = chart.add(doc(), 'category', ['series.1.values.0']);
    expect(after?.paths).toEqual(['categories.1']);
    expect(cats(after?.doc ?? {})).toEqual(['Chile', 'Categoría 4', 'Perú', 'Colombia']);
    expect(values(after?.doc ?? {})).toEqual([
      [10, 0, 20, 30],
      [11, 0, 21],
    ]);
    const end = chart.add(doc(), 'category', []);
    expect(end?.paths).toEqual(['categories.3']);
    expect(values(end?.doc ?? {})).toEqual([
      [10, 20, 30, 0],
      [11, 21, 0, 0],
    ]);
    expect(chart.add(doc(), 'nope', [])).toBeUndefined();
  });

  it('removes a column from categories and every series, and a series as a whole', () => {
    const col = chart.remove(doc(), ['series.0.values.1']);
    expect(cats(col)).toEqual(['Chile', 'Colombia']);
    expect(values(col)).toEqual([
      [10, 30],
      [11],
    ]);
    expect(cats(chart.remove(doc(), ['categories.2']))).toEqual(['Chile', 'Perú']);
    expect(values(chart.remove(doc(), ['categories.2']))).toEqual([
      [10, 20],
      [11, 21],
    ]);
    expect(names(chart.remove(doc(), ['series.0']))).toEqual(['2026']);
  });

  it('keeps at least one series and one category', () => {
    expect(chart.remove(doc(), ['series.0', 'series.1'])).toEqual(doc());
    expect(chart.remove(doc(), ['categories.0', 'categories.1', 'series.0.values.2'])).toEqual(doc());
    const one: JsonObject = { type: 'chart', categories: ['A'], series: [{ name: 'S', values: [1] }] };
    expect(chart.remove(one, ['series.0'])).toBe(one);
    expect(chart.remove(one, ['categories.0'])).toBe(one);
  });

  it('duplicates a series after itself and a column with its values', () => {
    const s = chart.duplicate(doc(), ['series.0']);
    expect(s?.paths).toEqual(['series.1']);
    expect(names(s?.doc ?? {})).toEqual(['2025', '2025 (copia)', '2026']);
    expect(getAt(s?.doc ?? {}, 'series.1.values')).toEqual([10, 20, 30]);
    const c = chart.duplicate(doc(), ['series.1.values.1']);
    expect(c?.paths).toEqual(['series.1.values.2']);
    expect(cats(c?.doc ?? {})).toEqual(['Chile', 'Perú', 'Perú (copia)', 'Colombia']);
    expect(values(c?.doc ?? {})).toEqual([
      [10, 20, 20, 30],
      [11, 21, 21],
    ]);
    expect(chart.duplicate(doc(), ['categories.0'])?.paths).toEqual(['categories.1']);
    expect(chart.duplicate(doc(), ['title'])).toBeUndefined();
  });

  it('sets a value padding short series with zeros', () => {
    expect(getAt(setValue(doc(), 1, 2, 7.5) ?? {}, 'series.1.values')).toEqual([11, 21, 7.5]);
    expect(setValue(doc(), 1, 5, 1)).toBeUndefined();
  });

  it('moves the selection past a removed series or column', () => {
    expect(pathAfterRemoval('series.2.values.1', { s: 0 })).toBe('series.1.values.1');
    expect(pathAfterRemoval('series.0', { s: 0 })).toBeUndefined();
    expect(pathAfterRemoval('categories.2', { s: 0 })).toBe('categories.2');
    expect(pathAfterRemoval('series.1.values.2', { c: 1 })).toBe('series.1.values.1');
    expect(pathAfterRemoval('categories.1', { c: 1 })).toBeUndefined();
    expect(pathAfterRemoval('series.1', { c: 0 })).toBe('series.1');
  });

  it('round-trips an edit through the .oak codec', () => {
    const edited = chart.add(doc(), 'category', ['categories.0'])?.doc ?? {};
    const text = toOak(edited);
    expect(text).toContain('Categoría 4');
    expect(parseOak(text).data).toEqual(edited);
  });
});

describe('chart canvas edits', () => {
  it('edits one value and refuses a no-op or an unknown point', () => {
    const edit = editValue(doc(), 0, 1, 25);
    expect(edit && values(edit.doc)[0]).toEqual([10, 25, 30]);
    expect(edit?.paths).toEqual(['series.0.values.1']);
    expect(editValue(doc(), 0, 1, 20)).toBeUndefined();
    expect(editValue(doc(), 5, 0, 1)).toBeUndefined();
    expect(editValue(doc(), 0, 9, 1)).toBeUndefined();
  });

  it('pads a short series when its missing value is set', () => {
    expect(values(editValue(doc(), 1, 2, 5)?.doc ?? {})[1]).toEqual([11, 21, 5]);
  });

  it('knows the kind and how whole the data is', () => {
    expect(chartKind(doc())).toBe('bar');
    expect(chartKind({ kind: 'donut' })).toBe('donut');
    expect(chartKind({ kind: 'nope' })).toBe('bar');
    expect(hasOnlyIntegers(doc())).toBe(true);
    expect(hasOnlyIntegers({ series: [{ values: [1, 2.5] }] })).toBe(false);
  });

  it('derives a snap step from the gridlines', () => {
    expect(valueStep(20, true)).toBe(2);
    expect(valueStep(5, true)).toBe(1);
    expect(valueStep(5, false)).toBe(0.5);
    expect(valueStep(2.5, false)).toBe(0.25);
    expect(valueStep(0.5, false)).toBe(0.05);
  });

  it('snaps on a grid and keeps a value that stays in its cell', () => {
    expect(snapValue(33.7, 2)).toBe(34);
    expect(snapValue(0.34, 0.05)).toBe(0.35);
    expect(settle(33, 33.4, 2)).toBe(33);
    expect(settle(33, 38.2, 2)).toBe(38);
    expect(freeStep(0.5)).toBe(0.1);
    expect(freeStep(0)).toBe(1);
  });

  it('transfers between neighbours without going below zero and keeps the sum', () => {
    expect(transfer(50, 30, 10, 1)).toEqual({ a: 60, b: 20 });
    expect(transfer(50, 30, -20, 1)).toEqual({ a: 30, b: 50 });
    expect(transfer(50, 30, 500, 1)).toEqual({ a: 80, b: 0 });
    expect(transfer(50, 30, -500, 1)).toEqual({ a: 0, b: 80 });
    expect(transfer(50, 30, 0.4, 1)).toEqual({ a: 50, b: 30 });
    expect(transfer(10.5, 4.5, 1.2, 0.1)).toEqual({ a: 11.7, b: 3.3 });
  });

  it('writes both slices in one edit', () => {
    const pie: JsonObject = { type: 'chart', kind: 'pie', categories: ['a', 'b', 'c'], series: [{ name: 'S', values: [50, 30, 20] }] };
    const edit = editTransfer(pie, 0, { a: 0, b: 1 }, { a: 60, b: 20 });
    expect(edit && values(edit.doc)[0]).toEqual([60, 20, 20]);
    expect(edit?.paths).toEqual(['series.0.values.0', 'series.0.values.1']);
    expect(editTransfer(pie, 0, { a: 0, b: 1 }, { a: 50, b: 30 })).toBeUndefined();
  });

  it('lists the boundaries between drawn slices and where they sit', () => {
    expect(pieBoundaries([50, 0, 30, -4, 20])).toEqual([
      { a: 0, b: 2 },
      { a: 2, b: 4 },
    ]);
    expect(pieBoundaries([100])).toEqual([]);
    expect(pieAngleAt([50, 50], 1)).toBeCloseTo(Math.PI / 2);
    expect(pieAngleAt([0, 0], 1)).toBe(PIE_START);
    expect(pieStep(100, true)).toBe(1);
    expect(pieStep(10.5, false)).toBe(0.1);
  });
});
