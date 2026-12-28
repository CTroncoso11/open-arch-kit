// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { runUi } from '../../commands/run';
import { setComparing } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { undo, undoSteps } from '../cases/cases-fixture';
import { Inspector } from '../inspector/Inspector';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { DataPanel } from './DataPanel';
import { useDataPanel } from './store';

setupDom();

const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  datasets: { productos: { columns: [{ name: 'id', type: 'number' }], rows: [[1]] } },
  packets: { pedido: { label: 'POST /pedidos' } },
  nodes: [
    { id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/pedidos' }] },
    { id: 'db', title: 'Base', table: 'productos' },
    { id: 'mail', title: 'Correos' },
  ],
  edges: [{ from: 'api', to: 'db' }],
  scenarios: [{ id: 'buena', title: 'Compra buena', data: { stock: 3 }, seen: { stock: { on: 'db' } }, steps: [] }],
};

const section = (): ReturnType<typeof within> => within(screen.getByRole('heading', { name: 'Datos de esta caja' }).closest('details') ?? document.body);
const row = (name: RegExp): HTMLElement => section().getByRole('button', { name });

async function open(id: string): Promise<void> {
  openPartDoc(structuredClone(DOC), 'architecture', [id]);
  render(<Inspector />);
  await screen.findByRole('heading', { name: 'Datos de esta caja' });
}

describe('the data of a box in its properties', () => {
  it('are only those of that box, and each one is edited in its row', async () => {
    await open('db');
    expect(row(/stock/)).toBeTruthy();
    expect(row(/productos/)).toBeTruthy();
    expect(section().queryByRole('button', { name: /pedidos/ })).toBeNull();
    await userEvent.click(row(/stock/));
    expect(section().queryByText('También puedes tocar la caja en el dibujo.')).toBeNull();
    const value = section().getByLabelText('Empieza en');
    await userEvent.clear(value);
    await userEvent.type(value, '5{Enter}');
    expect((docNow().scenarios as JsonObject[])[0]?.data).toEqual({ stock: 5 });
    const name = section().getByLabelText('Nombre');
    await userEvent.type(name, 's{Enter}');
    expect(section().getByLabelText('Nombre')).toHaveProperty('value', 'stocks');
    expect(undoSteps()).toBe(2);
    undo();
    undo();
    expect(section().getByRole('button', { expanded: true }).getAttribute('data-edit')).toBe('value buena stock');
  });

  it('say that there are none, and a new one is made in the panel with the box still selected', async () => {
    await open('mail');
    expect(section().getByText('Correos no tiene datos todavía.')).toBeTruthy();
    await userEvent.click(section().getByRole('button', { name: 'Agregar dato aquí' }));
    expect(useDataPanel.getState()).toMatchObject({ open: true, isAdding: true });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['mail'] });
  });

  it('keep the open one open when another person gives it a new name', async () => {
    await open('api');
    await userEvent.click(row(/pedidos/));
    act(() => void runUi('endpoint_edit', { action: 'rename', box: 'api', id: 'crear', to: 'alta' }, { keepSelection: true }));
    expect(section().getByRole('button', { expanded: true }).getAttribute('data-edit')).toBe('endpoint api alta');
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('asked for here, a packet and a body cannot be chosen and say where they go', async () => {
    await open('mail');
    await userEvent.click(section().getByRole('button', { name: 'Agregar dato aquí' }));
    render(<DataPanel />);
    const card = (name: RegExp): HTMLElement => screen.getByRole('button', { name });
    expect(card(/^Paquete /).matches(':disabled')).toBe(true);
    expect(card(/^Paquete /).textContent).toContain('Un paquete va en una flecha.');
    expect(card(/^Cuerpo /).matches(':disabled')).toBe(true);
    expect(card(/^Cuerpo /).textContent).toContain('Un cuerpo va en un paquete o en un endpoint.');
    expect(card(/^Tabla /).matches(':disabled')).toBe(false);
  });

  it('cannot be added in a file that is only to look at', async () => {
    await open('api');
    act(() => setComparing(true));
    expect(section().queryByRole('button', { name: 'Agregar dato aquí' })).toBeNull();
    act(() => setComparing(false));
  });
});
