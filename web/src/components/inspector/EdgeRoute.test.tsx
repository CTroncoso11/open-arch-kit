// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { openNextFromSelection } from '../canvas/next-menu';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';

vi.mock('../canvas/next-menu', () => ({ openNextFromSelection: vi.fn(() => true) }));

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a' }, { id: 'b' }],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'a', via: [{ x: 10, y: 20 }], enter: 'top' },
  ],
};

const edgeAt = (i: number): JsonObject => (docNow().edges as JsonObject[])[i] as JsonObject;
const labels = (): string[] => [...document.querySelectorAll('label')].map((l) => l.textContent ?? '');

function openEdge(doc: JsonObject, index: number, kind: 'flow' | 'er' = 'flow'): void {
  openPartDoc(doc, kind);
  useSelection.getState().select({ kind: 'edge', index });
  render(<Inspector />);
}

describe('Inspector · trazado de la conexión', () => {
  beforeEach(() => vi.mocked(openNextFromSelection).mockClear());

  it('fija la salida y la entrada con selects, cada cambio en un paso de deshacer', async () => {
    openEdge(FLOW, 0);
    expect(labels().slice(labels().indexOf('Trazado') + 1, labels().indexOf('Trazado') + 3)).toEqual(['Salida', 'Entrada']);
    const exit = screen.getByLabelText('Salida') as HTMLSelectElement;
    expect(exit.value).toBe('');
    expect(within(exit).getAllByRole('option').map((o) => o.textContent)).toEqual(['Automático', 'Arriba', 'Derecha', 'Abajo', 'Izquierda']);
    const before = useDoc.getState().past.length;
    await userEvent.selectOptions(exit, 'bottom');
    expect(edgeAt(0).exit).toBe('bottom');
    await userEvent.selectOptions(screen.getByLabelText('Entrada'), 'left');
    expect(edgeAt(0).enter).toBe('left');
    expect(useDoc.getState().past.length).toBe(before + 2);
    await userEvent.selectOptions(exit, '');
    expect(edgeAt(0).exit).toBeUndefined();
  });

  it('muestra «Manual» junto al trazado solo con una línea ajustada a mano', () => {
    openEdge(FLOW, 0);
    expect(screen.queryByText('Manual')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Restablecer' })).toBeNull();
  });

  it('restablece la línea en un paso y deja el foco en el selector de trazado', async () => {
    openEdge(FLOW, 1);
    expect(screen.getByText('Manual')).toBeTruthy();
    expect((screen.getByLabelText('Entrada') as HTMLSelectElement).value).toBe('top');
    const before = useDoc.getState().past.length;
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer' }));
    expect(edgeAt(1)).toEqual({ from: 'b', to: 'a' });
    expect(useDoc.getState().past.length).toBe(before + 1);
    expect(screen.queryByText('Manual')).toBeNull();
    const route = screen.getByRole('radiogroup', { name: 'Trazado' });
    expect(document.activeElement).toBe(within(route).getByRole('radio', { name: 'Ortogonal' }));
  });

  it('pone salida y entrada justo después del selector de trazado y antes de los extremos', () => {
    const er: JsonObject = { type: 'er', entities: [{ id: 'x' }, { id: 'y' }], relations: [{ from: 'x', to: 'y', exit: 'right' }] };
    openEdge(er, 0, 'er');
    const all = labels();
    expect(all.indexOf('Salida')).toBe(all.indexOf('Trazado') + 1);
    expect(all.indexOf('Entrada')).toBe(all.indexOf('Trazado') + 2);
    expect(all.indexOf('Entrada')).toBeLessThan(all.indexOf('Desde'));
    expect((screen.getByLabelText('Salida') as HTMLSelectElement).value).toBe('right');
  });
});

describe('Inspector · añadir siguiente', () => {
  beforeEach(() => vi.mocked(openNextFromSelection).mockClear());

  it('abre «Qué sigue» desde el nodo seleccionado', async () => {
    openPartDoc(FLOW, 'flow', ['a']);
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Añadir siguiente…' }));
    expect(openNextFromSelection).toHaveBeenCalledTimes(1);
  });

  it('no lo ofrece con varios nodos ni desde una nota adjunta', () => {
    openPartDoc(FLOW, 'flow', ['a', 'b']);
    const { unmount } = render(<Inspector />);
    expect(screen.queryByRole('button', { name: 'Añadir siguiente…' })).toBeNull();
    unmount();
    openPartDoc({ type: 'state', states: [{ id: 's', note: 'hola' }], transitions: [] }, 'state', ['s__note']);
    render(<Inspector />);
    expect(screen.getByRole('button', { name: 'Duplicar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Añadir siguiente…' })).toBeNull();
  });
});
