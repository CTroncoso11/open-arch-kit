// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';

setupDom();
afterEach(cleanup);

const ARCH: JsonObject = {
  type: 'architecture',
  format: 3,
  datasets: { pedidos: { columns: [{ name: 'id', type: 'number' }, { name: 'producto', type: 'text' }], rows: [[1, 'a']] } },
  bodies: { pedido: { format: 'json', text: '{}' } },
  nodes: [
    { id: 'api', title: 'API' },
    { id: 'base', title: 'Base' },
  ],
  edges: [{ from: 'api', to: 'base' }],
};

const nodeNow = (): JsonObject => objects(docNow().nodes)[0] ?? {};
const open = (summary: string): Promise<void> => userEvent.click(screen.getByRole('heading', { name: new RegExp(summary) }));

function openNode(): void {
  openPartDoc(ARCH, 'architecture', ['api']);
  render(<Inspector />);
}

describe('Inspector · datos de una caja', () => {
  it('las secciones vacías empiezan cerradas', () => {
    openNode();
    expect(screen.queryByRole('button', { name: 'Agregar medidor' })).toBeNull();
    expect(screen.queryByLabelText('Qué pasa')).toBeNull();
  });

  it('cambia, ordena y borra sus endpoints, cada uno en su fila', async () => {
    const endpoints = [{ id: 'ver', method: 'GET', path: '/pedidos' }, { id: 'borrar', method: 'DELETE', path: '/pedidos' }];
    openPartDoc({ ...ARCH, nodes: [{ id: 'api', title: 'API', endpoints }, { id: 'base', title: 'Base' }] }, 'architecture', ['api']);
    render(<Inspector />);
    const ids = (): unknown[] => objects(nodeNow().endpoints).map((row) => row.id);
    await userEvent.click(await screen.findByRole('button', { name: /^GET \/pedidos/ }));
    const row = within(screen.getByRole('list', { name: 'Datos de esta caja' }));
    await userEvent.selectOptions(row.getByLabelText('Método'), 'POST');
    await userEvent.type(row.getByLabelText('Responde'), '201{Enter}');
    await userEvent.selectOptions(row.getByRole('combobox', { name: /cuerpo/i }), 'pedido');
    expect(objects(nodeNow().endpoints)[0]).toMatchObject({ method: 'POST', status: 201, body: 'pedido' });
    await userEvent.click(row.getByRole('button', { name: /^Bajar/ }));
    expect(ids()).toEqual(['borrar', 'ver']);
    await userEvent.click(row.getByRole('button', { name: 'Quitar POST /pedidos' }));
    expect(ids()).toEqual(['borrar']);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Agregar dato aquí' }));
  });

  it('muestra una tabla viva y elige sus columnas', async () => {
    openNode();
    await open('Tabla viva');
    await userEvent.selectOptions(screen.getByLabelText('Datos que muestra'), 'pedidos');
    expect(nodeNow().table).toBe('pedidos');
    await userEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    expect(nodeNow().show).toEqual(['producto']);
    await userEvent.click(screen.getByRole('checkbox', { name: 'id' }));
    expect(nodeNow().show).toBeUndefined();
    await userEvent.selectOptions(screen.getByLabelText('Datos que muestra'), '');
    expect(nodeNow().table).toBeUndefined();
  });

  it('agrega un medidor, cambia su forma y lo quita', async () => {
    openNode();
    await open('Medidor');
    await userEvent.click(screen.getByRole('button', { name: 'Agregar medidor' }));
    expect(nodeNow()).toMatchObject({ meter: 'cpu', value: 40, unit: '%' });
    await userEvent.click(screen.getByRole('radio', { name: 'Reloj' }));
    expect(nodeNow().meterAs).toBe('dial');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar medidor' }));
    expect(Object.keys(nodeNow())).toEqual(['id', 'title']);
  });

  it('al tocar: elige una respuesta lista en un solo paso, cambia el aviso y sus acciones', async () => {
    openNode();
    await open('Al tocar');
    const past = useDoc.getState().past.length;
    await userEvent.selectOptions(screen.getByLabelText('Qué pasa'), 'falls');
    expect(useDoc.getState().past.length).toBe(past + 1);
    expect(docNow().motions).toHaveProperty('tiembla');
    expect(objects(docNow().taps)[0]).toMatchObject({ on: 'api' });
    await userEvent.click(screen.getByRole('radio', { name: 'Mano' }));
    expect(objects(docNow().taps)[0]?.hint).toBe('hand');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar la acción 1' }));
    expect(objects(objects(docNow().taps)[0]?.actions)).toHaveLength(1);
    await userEvent.selectOptions(screen.getByLabelText('Qué pasa'), 'send:base');
    expect(objects(objects(docNow().taps)[0]?.actions)[0]).toMatchObject({ do: 'send', path: ['api', 'base'] });
    await userEvent.selectOptions(screen.getByLabelText('Qué pasa'), '');
    expect(docNow().taps).toBeUndefined();
  });

  it('la conexión guarda su latencia', async () => {
    openPartDoc(ARCH, 'architecture');
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<Inspector />);
    await open('Tiempo');
    await userEvent.type(screen.getByLabelText(/Cuánto tarda/), '20');
    expect(objects(docNow().edges)[0]?.latencyMs).toBe(20);
  });
});
