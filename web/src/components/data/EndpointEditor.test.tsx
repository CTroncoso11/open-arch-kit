// @vitest-environment jsdom
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { openDatum, openedNow, press, undoSteps, write } from './editor-fixture';
import { useDataPanel } from './store';

setupDom();

const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  bodies: { pedido: { format: 'json', text: '{}' } },
  nodes: [
    { id: 'api', title: 'API', endpoints: [{ id: 'ver', method: 'GET', path: '/pedidos', status: 200, note: 'lento' }, { id: 'crear', method: 'POST', path: '/pedidos' }] },
    { id: 'base', title: 'Base', endpoints: [{ id: 'ver', method: 'GET', path: '/x' }] },
  ],
  edges: [{ from: 'base', to: 'api.ver' }],
};
const open = (id = 'ver', box = 'api'): void => openDatum(DOC, { kind: 'endpoint', box, id });
const rowsOf = (node: number): JsonObject[] => objects(getAt(docNow(), `nodes.${node}.endpoints`));
const ids = (node: number): unknown[] => rowsOf(node).map((row) => row.id);

describe('an endpoint', () => {
  it('changes its method, its route, what it answers and its body', async () => {
    open('crear');
    await userEvent.selectOptions(screen.getByLabelText('Método'), 'PUT');
    await write('Ruta', '/compras');
    await write('Responde', '201');
    await userEvent.selectOptions(screen.getByLabelText('Cuerpo'), 'pedido');
    expect(rowsOf(0)[1]).toEqual({ id: 'crear', method: 'PUT', path: '/compras', status: 201, body: 'pedido' });
    expect(undoSteps()).toBe(4);
    await userEvent.clear(screen.getByLabelText('Responde'));
    await userEvent.tab();
    expect(rowsOf(0)[1]).not.toHaveProperty('status');
  });

  it('leads to the bodies of the file', async () => {
    open();
    await press('Ver los cuerpos');
    expect(useDataPanel.getState()).toMatchObject({ open: true, kind: 'body' });
  });

  it('changes of id in what names it', async () => {
    open();
    await write('Id', 'listar');
    expect(ids(0)).toEqual(['listar', 'crear']);
    expect(getAt(docNow(), 'edges.0.to')).toBe('api.listar');
    expect(openedNow()).toBe('endpoint api listar');
    await write('Id', 'crear');
    expect(openedNow()).toBe('endpoint api listar');
  });

  it('goes to another box in one step, with a free id there', async () => {
    open();
    const where = screen.getByLabelText('Está en');
    expect([...where.querySelectorAll('option')].map((option) => option.textContent)).toEqual(['API', 'Base']);
    await userEvent.selectOptions(where, 'Base');
    expect(ids(0)).toEqual(['crear']);
    expect(rowsOf(1)[1]).toEqual({ id: 'ver-2', method: 'GET', path: '/pedidos', status: 200, note: 'lento' });
    expect(openedNow()).toBe('endpoint base ver-2');
    expect(undoSteps()).toBe(1);
  });

  it('says that a box can be pressed, but not where a press puts nothing', () => {
    open();
    expect(screen.queryByText('También puedes tocar la caja en el dibujo.')).toBeNull();
    act(() => useDataPanel.setState({ open: true }));
    expect(screen.queryByText('También puedes tocar la caja en el dibujo.')).not.toBeNull();
  });

  it('goes up and down in its box, and goes away', async () => {
    open();
    expect(screen.getByRole('button', { name: 'Subir GET /pedidos' }).matches(':disabled')).toBe(true);
    await press('Bajar GET /pedidos');
    expect(ids(0)).toEqual(['crear', 'ver']);
    await press('Subir GET /pedidos');
    expect(ids(0)).toEqual(['ver', 'crear']);
    await press('Quitar GET /pedidos');
    expect(ids(0)).toEqual(['ver', 'crear']);
    expect(screen.getByRole('group', { name: /en uso/ }).textContent).toContain('El endpoint GET /pedidos está en uso en 1 lugar: Base → GET /pedidosSus conexiones pasan a la caja.');
    await press('Eliminar y quitarlo de ahí');
    expect(ids(0)).toEqual(['crear']);
    expect(getAt(docNow(), 'edges.0.to')).toBe('api');
    expect(openedNow()).toBeUndefined();
  });
});
