// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { ErKeyField } from './ErKeyField';
import { Inspector } from './Inspector';
import { openPartDoc } from './parts/test-utils';

const { runUiMock } = vi.hoisted(() => ({ runUiMock: vi.fn() }));

vi.mock('../../commands/run', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../commands/run')>();
  return { ...actual, runUi: runUiMock };
});

setupDom();

const CLIENTE: JsonObject = {
  id: 'cliente',
  columns: [
    { name: 'nombre', type: 'text' },
    { name: 'id', type: 'uuid', key: 'pk' },
  ],
};

const PEDIDO: JsonObject = {
  id: 'pedido',
  columns: [
    { name: 'id', type: 'uuid', key: 'pk' },
    { name: 'cliente_id', type: 'uuid', key: 'fk' },
    { name: 'total', type: 'numeric' },
  ],
};

const er = (relations: JsonObject[]): JsonObject => ({ type: 'er', entities: [CLIENTE, PEDIDO], relations });

const BOUND_CHILD_TO = er([
  {
    from: 'cliente',
    to: 'pedido',
    fromCard: 'one',
    toCard: 'zero-many',
    fromColumns: ['id'],
    toColumns: ['cliente_id'],
  },
]);

function show(doc: JsonObject): void {
  openPartDoc(doc, 'er');
  render(<ErKeyField doc={doc} index={0} />);
}

beforeEach(() => {
  runUiMock.mockReset();
  runUiMock.mockReturnValue({ changed: true, refused: undefined, result: undefined });
});

describe('ErKeyField', () => {
  it('explica que una relación N:N no lleva columnas de clave', () => {
    show(er([{ from: 'cliente', to: 'pedido', fromCard: 'many', toCard: 'many' }]));
    expect(screen.getByText('Relación N:N: el SQL crea una tabla de unión.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Vincular automáticamente' })).toBeNull();
  });

  it('muestra el texto sin columnas y Vincula automáticamente', async () => {
    show(er([{ from: 'cliente', to: 'pedido' }]));
    expect(screen.getByText('«pedido» guarda la clave → «cliente»')).toBeTruthy();
    expect(screen.getByText('Sin columnas: el SQL las deduce por el nombre.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Quitar vínculo' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Vincular automáticamente' }));
    expect(runUiMock).toHaveBeenLastCalledWith('relation_key', { id: 'relations.0', action: 'auto' });
  });

  it('muestra las filas por rol cuando el hijo es el destino', async () => {
    show(BOUND_CHILD_TO);
    expect(screen.getByText('«pedido» guarda la clave → «cliente»')).toBeTruthy();
    const child = screen.getByLabelText('Columna hija 1') as HTMLSelectElement;
    const parent = screen.getByLabelText('Columna referenciada 1') as HTMLSelectElement;
    expect(child.value).toBe('cliente_id');
    expect(parent.value).toBe('id');
    expect(within(parent).getAllByRole('option').map((option) => option.textContent)).toEqual(['id', 'nombre']);
    await userEvent.selectOptions(child, 'total');
    expect(runUiMock).toHaveBeenLastCalledWith('relation_key', {
      id: 'relations.0',
      action: 'set',
      fromColumns: ['id'],
      toColumns: ['total'],
    });
    await userEvent.selectOptions(parent, 'nombre');
    expect(runUiMock).toHaveBeenLastCalledWith('relation_key', {
      id: 'relations.0',
      action: 'set',
      fromColumns: ['nombre'],
      toColumns: ['cliente_id'],
    });
  });

  it('intercambia las columnas guardadas cuando el hijo es el origen', async () => {
    show(
      er([
        {
          from: 'pedido',
          to: 'cliente',
          fromCard: 'many',
          toCard: 'one',
          fromColumns: ['cliente_id'],
          toColumns: ['id'],
        },
      ]),
    );
    expect(screen.getByText('«pedido» guarda la clave → «cliente»')).toBeTruthy();
    const child = screen.getByLabelText('Columna hija 1') as HTMLSelectElement;
    const parent = screen.getByLabelText('Columna referenciada 1') as HTMLSelectElement;
    expect(child.value).toBe('cliente_id');
    expect(parent.value).toBe('id');
    await userEvent.selectOptions(child, 'total');
    expect(runUiMock).toHaveBeenLastCalledWith('relation_key', {
      id: 'relations.0',
      action: 'set',
      fromColumns: ['total'],
      toColumns: ['id'],
    });
  });

  it('agrega una columna con «Columna» y quita una con su botón', async () => {
    show(BOUND_CHILD_TO);
    expect((screen.getByRole('button', { name: 'Quitar columna 1' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Columna' }));
    expect(runUiMock).toHaveBeenLastCalledWith('relation_key', {
      id: 'relations.0',
      action: 'set',
      fromColumns: ['id', 'nombre'],
      toColumns: ['cliente_id', 'id'],
    });

    const two = er([
      {
        from: 'cliente',
        to: 'pedido',
        fromCard: 'one',
        toCard: 'zero-many',
        fromColumns: ['id', 'nombre'],
        toColumns: ['cliente_id', 'id'],
      },
    ]);
    openPartDoc(two, 'er');
    const { unmount } = render(<ErKeyField doc={two} index={0} />);
    const remove = screen.getByRole('button', { name: 'Quitar columna 2' }) as HTMLButtonElement;
    expect(remove.disabled).toBe(false);
    await userEvent.click(remove);
    expect(runUiMock).toHaveBeenLastCalledWith('relation_key', {
      id: 'relations.0',
      action: 'set',
      fromColumns: ['id'],
      toColumns: ['cliente_id'],
    });
    unmount();
  });

  it('muestra como «(no existe)» una columna guardada que ya no está', () => {
    show(
      er([
        {
          from: 'cliente',
          to: 'pedido',
          fromCard: 'one',
          toCard: 'zero-many',
          fromColumns: ['id'],
          toColumns: ['fantasma'],
        },
      ]),
    );
    const child = screen.getByLabelText('Columna hija 1') as HTMLSelectElement;
    expect(child.value).toBe('fantasma');
    expect(within(child).getByRole('option', { name: 'fantasma (no existe)' })).toBeTruthy();
  });

  it('quita el vínculo con Quitar vínculo', async () => {
    show(BOUND_CHILD_TO);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar vínculo' }));
    expect(runUiMock).toHaveBeenLastCalledWith('relation_key', { id: 'relations.0', action: 'clear' });
  });

  it('se muestra en el inspector de una relación ER', () => {
    openPartDoc(BOUND_CHILD_TO, 'er');
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<Inspector />);
    expect(screen.getByRole('group', { name: 'Clave foránea' })).toBeTruthy();
    expect(screen.getByText('«pedido» guarda la clave → «cliente»')).toBeTruthy();
  });
});
