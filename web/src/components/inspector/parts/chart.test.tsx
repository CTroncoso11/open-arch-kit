// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { setupDom } from '../../../test/setup-dom';
import { Inspector } from '../Inspector';
import { parseNumber } from './ChartTable';
import { docNow, openPartDoc } from './test-utils';

setupDom();

afterEach(() => {
  vi.useRealTimers();
});

const CHART: JsonObject = {
  type: 'chart',
  title: 'Ventas por país',
  categories: ['Chile', 'Perú'],
  series: [
    { name: '2025', values: [1250.5, 980] },
    { name: '2026', values: [1380, 1045.5], status: 'prop' },
  ],
};

const selected = (): string[] => {
  const sel = useSelection.getState().selection;
  return sel.kind === 'node' ? sel.ids : [];
};

describe('Inspector · gráfico', () => {
  it('edita el nombre de la serie seleccionada y un valor de la tabla, cada uno con su deshacer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    openPartDoc(CHART, 'chart', ['series.1']);
    render(<Inspector />);
    expect(screen.getByTitle('2026')).toBeTruthy();
    expect(screen.getByRole('row', { name: /2026/ }).getAttribute('data-on')).toBe('true');

    const name = screen.getByLabelText('Nombre');
    await userEvent.clear(name);
    await userEvent.type(name, 'Meta');
    expect(getAt(docNow(), 'series.1.name')).toBe('Meta');

    vi.setSystemTime(Date.now() + 1000);
    const cell = screen.getByLabelText('Meta · Perú');
    await userEvent.clear(cell);
    await userEvent.type(cell, '1.100,5');
    expect(getAt(docNow(), 'series.1.values.1')).toBe(1100.5);

    useDoc.getState().undo();
    expect(getAt(docNow(), 'series.1.values.1')).toBe(1045.5);
    expect(getAt(docNow(), 'series.1.name')).toBe('Meta');
    useDoc.getState().undo();
    expect(getAt(docNow(), 'series.1.name')).toBe('2026');
  });

  it('con un valor seleccionado resalta su celda y edita la categoría de la columna', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    openPartDoc(CHART, 'chart', ['series.0.values.1']);
    render(<Inspector />);
    expect(screen.getByText('2025 · Perú')).toBeTruthy();
    expect(screen.getByLabelText('2025 · Perú').closest('td')?.getAttribute('data-on')).toBe('true');
    const header = screen.getByLabelText('Categoría 2');
    await userEvent.clear(header);
    await userEvent.type(header, 'Bolivia');
    expect(getAt(docNow(), 'categories.1')).toBe('Bolivia');
    useDoc.getState().undo();
    expect(getAt(docNow(), 'categories.1')).toBe('Perú');
  });

  it('agrega series y categorías desde la tabla y elimina columnas sin desalinear', async () => {
    openPartDoc(CHART, 'chart', ['series.0.values.0']);
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Categoría' }));
    expect(getAt(docNow(), 'categories')).toEqual(['Chile', 'Categoría 3', 'Perú']);
    expect(getAt(docNow(), 'series.1.values')).toEqual([1380, 0, 1045.5]);
    expect(selected()).toEqual(['categories.1']);

    await userEvent.click(screen.getByRole('button', { name: 'Eliminar categoría «Chile»' }));
    expect(getAt(docNow(), 'categories')).toEqual(['Categoría 3', 'Perú']);
    expect(getAt(docNow(), 'series.0.values')).toEqual([0, 980]);
    expect(selected()).toEqual(['categories.0']);

    await userEvent.click(screen.getByRole('button', { name: 'Serie' }));
    expect(getAt(docNow(), 'series.2')).toEqual({ name: 'Serie 3', values: [0, 0] });
    expect(selected()).toEqual(['series.2']);
  });

  it('no deja eliminar la última serie ni la última categoría', () => {
    openPartDoc({ type: 'chart', categories: ['A'], series: [{ name: 'S', values: [1] }] }, 'chart');
    render(<Inspector />);
    expect(screen.getByText('Gráfico')).toBeTruthy();
    expect(screen.getByLabelText('Tipo de gráfico')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar serie «S»' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('button', { name: 'Eliminar categoría «A»' }).hasAttribute('disabled')).toBe(true);
  });

  it('lee números con coma decimal y miles con punto', () => {
    expect(parseNumber('1.234,5')).toBe(1234.5);
    expect(parseNumber('12.5')).toBe(12.5);
    expect(parseNumber('−3')).toBe(-3);
    expect(parseNumber('-')).toBeUndefined();
    expect(parseNumber('')).toBeUndefined();
  });
});
