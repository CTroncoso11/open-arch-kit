// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setupDom } from '../../test/setup-dom';
import { TableRowsField } from './TableRowsField';

const { runUiMock } = vi.hoisted(() => ({ runUiMock: vi.fn() }));

vi.mock('../../commands/run', () => ({ runUi: runUiMock }));

setupDom();

const TABLE: JsonObject = {
  id: 't1',
  kind: 'table',
  x: 0,
  y: 0,
  rows: [
    ['Encabezado 1', 'Encabezado 2'],
    ['A', 'B'],
  ],
  header: true,
};

describe('TableRowsField', () => {
  beforeEach(() => {
    runUiMock.mockReset();
    runUiMock.mockReturnValue({ changed: true, refused: undefined, result: undefined });
  });

  it('renders one input per cell and marks the header row', () => {
    const { container } = render(<TableRowsField shapeId="t1" shape={TABLE} />);
    const inputs = screen.getAllByRole('textbox') as HTMLInputElement[];
    expect(inputs.map((input) => input.value)).toEqual(['Encabezado 1', 'Encabezado 2', 'A', 'B']);
    expect(screen.getByLabelText('Encabezado, columna 1')).toBeTruthy();
    expect(screen.getByLabelText('Fila 2, columna 1')).toBeTruthy();
    expect(container.querySelectorAll('[data-header="true"]')).toHaveLength(1);
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Agregar fila',
      'Agregar columna',
      'Quitar fila',
      'Quitar columna',
    ]);
  });

  it('runs table_edit when a cell changes', async () => {
    render(<TableRowsField shapeId="t1" shape={TABLE} />);
    const input = screen.getByLabelText('Fila 2, columna 1');
    await userEvent.clear(input);
    await userEvent.type(input, 'Nuevo');
    expect(runUiMock).toHaveBeenLastCalledWith('table_edit', { id: 't1', op: 'set-cell', row: 1, col: 0, text: 'Nuevo' });
  });

  it('runs table_edit for each row and column button', async () => {
    render(<TableRowsField shapeId="t1" shape={TABLE} />);
    await userEvent.click(screen.getByRole('button', { name: 'Agregar fila' }));
    expect(runUiMock).toHaveBeenLastCalledWith('table_edit', { id: 't1', op: 'add-row' });
    await userEvent.click(screen.getByRole('button', { name: 'Agregar columna' }));
    expect(runUiMock).toHaveBeenLastCalledWith('table_edit', { id: 't1', op: 'add-column' });
    await userEvent.click(screen.getByRole('button', { name: 'Quitar fila' }));
    expect(runUiMock).toHaveBeenLastCalledWith('table_edit', { id: 't1', op: 'remove-row', at: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Quitar columna' }));
    expect(runUiMock).toHaveBeenLastCalledWith('table_edit', { id: 't1', op: 'remove-column', at: 1 });
  });

  it('disables removing the last row or column', () => {
    render(<TableRowsField shapeId="l1" shape={{ id: 'l1', kind: 'list', x: 0, y: 0, rows: [['Único']] }} />);
    expect((screen.getByRole('button', { name: 'Quitar fila' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Quitar columna' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
