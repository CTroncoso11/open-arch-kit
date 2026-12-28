// @vitest-environment jsdom
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { openDatum, openedNow, press, undoSteps, write } from './editor-fixture';
import { useDataPanel } from './store';

setupDom();

const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  nodes: [{ id: 'a', title: 'Ventas', table: 'pedidos' }, { id: 'b', title: 'Bodega' }],
  edges: [],
  datasets: {
    pedidos: { columns: [{ name: 'id', type: 'number' }, { name: 'producto', type: 'text' }, { name: 'total', type: 'number' }], rows: [[1, 'A', 10], [2, 'B', 20]] },
    vacia: { columns: [{ name: 'id', type: 'number' }, { name: 'columna', type: 'text' }], rows: [[1, null]] },
  },
};
const open = (name = 'pedidos', doc = DOC): void => openDatum(doc, { kind: 'table', name, level: 'file' });
const rows = (): unknown => getAt(docNow(), 'datasets.pedidos.rows');
const cell = (label: string): HTMLElement => screen.getByRole('gridcell', { name: new RegExp(`^${label}:`) });

describe('the cells of a table', () => {
  it('change with the keyboard, in one undo step', async () => {
    open();
    await userEvent.click(cell('producto, fila 1'));
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Control>}a{/Control}Zapatos{Enter}');
    expect(rows()).toEqual([[1, 'Zapatos', 10], [2, 'B', 20]]);
    expect(undoSteps()).toBe(1);
    expect(document.activeElement).toBe(cell('producto, fila 2'));
    await userEvent.keyboard('{ArrowRight}5{Tab}');
    expect(rows()).toEqual([[1, 'Zapatos', 10], [2, 'B', 5]]);
  });

  it('keep the field open with the reason when the value does not fit', async () => {
    open();
    await userEvent.dblClick(cell('total, fila 1'));
    const field = screen.getByRole('textbox', { name: 'total, fila 1' });
    fireEvent.change(field, { target: { value: 'mucho' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByRole('textbox', { name: 'total, fila 1' })).toBeTruthy();
    expect(screen.getAllByRole('alert').some((alert) => alert.textContent !== '')).toBe(true);
    expect(undoSteps()).toBe(0);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'total, fila 1' })).toBeNull();
  });

  it('take many pasted ones as one step', async () => {
    open();
    await userEvent.click(cell('producto, fila 2'));
    fireEvent.paste(cell('producto, fila 2'), { clipboardData: { getData: () => 'X\t1\nY\t2\n' } });
    expect(rows()).toEqual([[1, 'A', 10], [2, 'X', 1], [3, 'Y', 2]]);
    expect(undoSteps()).toBe(1);
  });

  it('come and go with their rows and columns, and with the type of a column', async () => {
    open();
    await press('Agregar fila');
    await press('Agregar columna');
    expect(rows()).toEqual([[1, 'A', 10, null], [2, 'B', 20, null], [3, null, null, null]]);
    await press('Borrar la fila 3');
    await press('Borrar la columna columna');
    await userEvent.selectOptions(screen.getByLabelText('Tipo de la columna total'), 'text');
    expect(rows()).toEqual([[1, 'A', '10'], [2, 'B', '20']]);
    await userEvent.selectOptions(screen.getByLabelText('Tipo de la columna producto'), 'number');
    expect(getAt(docNow(), 'datasets.pedidos.columns.1.type')).toBe('text');
  });

  it('are drawn only for the rows in sight of a table of 500', () => {
    const many = Array.from({ length: 500 }, (_, i) => [i + 1, `p${i}`, i]);
    const started = performance.now();
    open('pedidos', { ...DOC, datasets: { pedidos: { ...(getAt(DOC, 'datasets.pedidos') as JsonObject), rows: many } } });
    expect(screen.getAllByRole('row').length).toBeLessThan(30);
    const grid = screen.getByRole('grid').parentElement as HTMLElement;
    fireEvent.scroll(grid, { target: { scrollTop: 500 * 44 } });
    expect(cell('producto, fila 500')).toBeTruthy();
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  it('take a paste of 100 new rows', async () => {
    open();
    await userEvent.click(cell('id, fila 2'));
    fireEvent.paste(cell('id, fila 2'), { clipboardData: { getData: () => Array.from({ length: 100 }, (_, i) => `${i + 2}\tn${i}\t${i}`).join('\n') } });
    expect(rows()).toHaveLength(101);
  });
});

describe('a table', () => {
  it('without anything written takes a pasted text, shown before it is accepted', async () => {
    open('vacia');
    await press('Pegar datos');
    const text = screen.getByLabelText('Pega JSON, CSV o XML');
    expect(document.activeElement).toBe(text);
    fireEvent.change(text, { target: { value: '{"a":' } });
    await press('Revisar');
    expect(screen.getByText(/No se pudo leer el JSON/)).toBeTruthy();
    fireEvent.change(text, { target: { value: 'id;monto;ok\n1;10;true\n2;20;false' } });
    await press('Revisar');
    const preview = screen.getByRole('table', { name: 'Así quedará' });
    expect(within(preview).getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['idNúmero', 'montoNúmero', 'okSí o no']);
    expect(undoSteps()).toBe(0);
    await press('Usar estos datos');
    expect(getAt(docNow(), 'datasets.vacia.rows')).toEqual([[1, 10, true], [2, 20, false]]);
    expect(undoSteps()).toBe(1);
    expect(screen.getByRole('grid', { name: 'Datos de la tabla vacia' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pegar datos' })).toBeNull();
  });

  it('with something written does not offer to paste over it', () => {
    open();
    expect(screen.queryByRole('button', { name: 'Pegar datos' })).toBeNull();
  });

  it.each([
    ['one column with data', ['ciudad'], [['Lima'], ['Quito']], false],
    ['one column without data', ['ciudad'], [['']], true],
    ['rows with only their keys', ['id', 'texto'], [[1, null], [2, null]], false],
    ['one row with a key of a person', ['id', 'texto'], [[1001, null]], false],
  ])('of %s offers to paste only when nothing is lost', (_, columns, rows, offers) => {
    open('t', { ...DOC, datasets: { t: { columns: columns.map((name) => ({ name, type: typeof rows[0]?.[0] === 'number' && name === 'id' ? 'number' : 'text' })), rows } } });
    expect(screen.queryByRole('button', { name: 'Pegar datos' }) !== null).toBe(offers);
  });

  it('says that a box can be pressed, but not where a press puts nothing', () => {
    open();
    const note = (): HTMLElement | null => screen.queryByText('También puedes tocar la caja en el dibujo.');
    expect(note()).toBeNull();
    act(() => useDataPanel.setState({ open: true }));
    expect(note()).not.toBeNull();
  });

  it('changes of name where it is in use, and says when the name is taken', async () => {
    open();
    await write('Nombre', 'ventas');
    expect(getAt(docNow(), 'nodes.0.table')).toBe('ventas');
    expect(openedNow()).toBe('table file ventas');
    await write('Nombre', 'vacia');
    expect(openedNow()).toBe('table file ventas');
    expect(undoSteps()).toBe(1);
  });

  it('goes from one box to another, or to none, in one step', async () => {
    open();
    const where = (): HTMLElement => screen.getByLabelText('Se ve en');
    expect(where()).toHaveProperty('value', 'a');
    await userEvent.selectOptions(where(), 'Bodega');
    expect(getAt(docNow(), 'nodes')).toEqual([{ id: 'a', title: 'Ventas' }, { id: 'b', title: 'Bodega', table: 'pedidos' }]);
    expect(undoSteps()).toBe(1);
    await userEvent.selectOptions(where(), '');
    expect(getAt(docNow(), 'nodes.1')).toEqual({ id: 'b', title: 'Bodega' });
  });

  it('in several boxes gets one more', async () => {
    open('pedidos', { ...DOC, nodes: [{ id: 'a', table: 'pedidos' }, { id: 'b', table: 'pedidos' }, { id: 'c' }] });
    expect(screen.getByLabelText('Se ve en').textContent).toContain('2 cajas');
    await userEvent.selectOptions(screen.getByLabelText('Se ve en'), 'c');
    expect(getAt(docNow(), 'nodes')).toEqual(['a', 'b', 'c'].map((id) => ({ id, table: 'pedidos' })));
  });

  it('is not deleted while the diagram uses it, unless the person insists', async () => {
    open();
    await press('Quitar pedidos');
    expect(getAt(docNow(), 'datasets.pedidos')).toBeDefined();
    expect(screen.getByRole('group', { name: /en uso/ }).textContent).toContain('La tabla pedidos está en uso en 1 lugar: Ventas');
    await press('Eliminar y quitarla de ahí');
    expect(getAt(docNow(), 'datasets.pedidos')).toBeUndefined();
    expect(getAt(docNow(), 'nodes.0.table')).toBeUndefined();
    expect(openedNow()).toBeUndefined();
  });

  it('that feeds a chart says why it stays, without a button that cannot work', async () => {
    open('pedidos', { ...DOC, shapes: [{ id: 'g', kind: 'chart', x: 0, y: 0, w: 200, h: 100, chart: 'bar', data: { from: 'pedidos', by: 'producto', sum: 'total' } }] });
    await press('Quitar pedidos');
    const ask = screen.getByRole('group', { name: /en uso/ });
    expect(ask.textContent).toContain('2 lugares: Ventas, un gráfico');
    expect(ask.textContent).toContain('cambia o borra eso primero');
    expect(within(ask).getAllByRole('button').map((button) => button.textContent)).toEqual(['Cancelar']);
  });
});
