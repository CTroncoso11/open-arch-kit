// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { runUi } from '../../commands/run';
import { currentFileDoc, setComparing, useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { pressPiece } from '../canvas/canvas-fixture';
import { DOUBLE_TAP_MS } from '../canvas/touch';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { PanelFrame } from '../shell/panels/PanelHeader';
import { DataPanel } from './DataPanel';
import type { DatumKey } from './kinds';
import { openData, useDataPanel } from './store';

setupDom();

const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  packets: { pedido: { label: 'POST /pedidos', body: 'compra' }, ok: { label: '201' } },
  bodies: { compra: { format: 'json', text: '{"id":1}' } },
  datasets: { productos: { columns: [{ name: 'id', type: 'number' }], rows: [[1], [2]] } },
  nodes: [
    { id: 'api', title: 'API', endpoints: [{ id: 'crear', method: 'POST', path: '/pedidos', status: 201 }] },
    { id: 'inv', title: 'Inventario', table: 'productos' },
    { id: 'mail', title: 'Correos' },
  ],
  edges: [{ from: 'api', to: 'inv', carry: 'pedido' }],
  scenarios: [{ id: 'normal', title: 'Compra normal', data: { stock: 3, total: 46 }, seen: { stock: { on: 'inv' } }, steps: [] }],
};
const ORDER: DatumKey = { kind: 'packet', name: 'pedido', level: 'file' };

function open(doc: JsonObject = DOC, kind: 'architecture' | 'flow' | 'pages' = 'architecture'): void {
  openPartDoc(structuredClone(doc), kind);
  render(
    <div data-panel="styles" tabIndex={-1}>
      <PanelFrame title="Biblioteca" onClose={() => undefined}>
        <DataPanel />
      </PanelFrame>
    </div>,
  );
}

const list = (): HTMLElement => screen.getByRole('list', { name: 'Lista de datos' });
const rowsNow = (): (string | null)[] => [...document.querySelectorAll('[data-edit] [data-name]')].map((name) => name.textContent);
const row = (name: RegExp): HTMLElement => within(list()).getByRole('button', { name, expanded: false });
const openRows = (): HTMLElement[] => screen.queryAllByRole('button', { expanded: true }).filter((button) => button.dataset.edit !== undefined);
const chip = (name: RegExp): HTMLElement => within(screen.getByRole('group', { name: 'Tipo de dato' })).getByRole('button', { name });
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const steps = (): number => useDoc.getState().past.length;

beforeEach(() => useDataPanel.setState(useDataPanel.getInitialState()));

describe('the list of all the data', () => {
  it('has the five kinds, where each one is used and what a value is', () => {
    open();
    expect(rowsNow()).toEqual(['stock', 'total', 'pedido', 'ok', 'compra', 'productos', 'POST /pedidos']);
    expect(row(/^stock/).textContent).toBe('stockCompra normal, en Inventario3');
    expect([...document.querySelectorAll('[data-edit] [data-kind]')].map((icon) => icon.getAttribute('data-kind'))).toEqual(['value', 'value', 'packet', 'packet', 'body', 'table', 'endpoint']);
    expect(screen.getByText('7 datos')).toBeTruthy();
  });

  it('says so when there are none', () => {
    open({ type: 'flow', nodes: [], edges: [] }, 'flow');
    expect(screen.getByText(/^Todavía no hay datos\./)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Lista de datos' })).toBeNull();
  });

  it('shows one kind, with how many there are of each one', async () => {
    open();
    expect(['Todos', 'Valores', 'Paquetes', 'Cuerpos', 'Tablas', 'Endpoints'].map((name) => chip(new RegExp(`^${name}`)).textContent)).toEqual(['Todos 7', 'Valores 2', 'Paquetes 2', 'Cuerpos 1', 'Tablas 1', 'Endpoints 1']);
    await userEvent.click(chip(/^Paquetes/));
    expect(chip(/^Paquetes/).getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(chip(/^Paquetes/));
    expect(rowsNow()).toEqual(['pedido', 'ok']);
    await userEvent.click(chip(/^Todos/));
    expect(rowsNow()).toHaveLength(7);
  });

  it('has the own icons of the file under the packets, and only there', async () => {
    open();
    expect(screen.queryByText('Íconos propios')).toBeNull();
    await userEvent.click(chip(/^Paquetes/));
    expect(screen.getByRole('heading', { name: 'Íconos propios' })).toBeTruthy();
  });

  it('has only what is in the box that is selected, until the chip of the box is pressed', async () => {
    open();
    act(() => useSelection.getState().select({ kind: 'node', ids: ['inv'] }));
    expect(rowsNow()).toEqual(['stock', 'pedido', 'compra', 'productos']);
    expect(chip(/^Todos/).textContent).toBe('Todos 4');
    const group = screen.getByRole('group', { name: 'Tipo de dato' });
    const first = within(group).getAllByRole('button')[0];
    expect(first?.textContent).toBe('Inventario');
    await userEvent.click(chip(/^Endpoints/));
    expect(screen.getByText('Inventario no tiene endpoints todavía.')).toBeTruthy();
    await userEvent.click(button('Dejar de ver solo Inventario'));
    expect(useSelection.getState().selection).toEqual({ kind: 'none' });
    expect(document.activeElement).toBe(chip(/^Todos/));
    expect(rowsNow()).toEqual(['POST /pedidos']);
  });

  it('a chip that is pressed with the sheet folded shows the list', async () => {
    open();
    act(() => useUi.setState({ sheet: 'peek' }));
    await userEvent.click(chip(/^Tablas/));
    expect(useUi.getState().sheet).toBe('half');
  });

  it('of an imported file says how to have them, and offers nothing', () => {
    openPartDoc({ type: 'flow' }, 'flow', [], 'demo.mmd');
    render(<DataPanel />);
    expect(screen.queryByRole('button', { name: 'Agregar dato' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Tipo de dato' })).toBeNull();
  });
});

describe('a datum in its row', () => {
  it('opens in its place, one at a time, and there is no «Agregar dato» meanwhile', async () => {
    open();
    expect(button('Agregar dato')).toBeTruthy();
    await userEvent.click(row(/^stock/));
    expect(screen.getByLabelText('Empieza en')).toHaveProperty('value', '3');
    expect(screen.queryByRole('button', { name: 'Agregar dato' })).toBeNull();
    await userEvent.click(row(/^compra/));
    expect(openRows().map(({ dataset }) => dataset.edit)).toEqual(['body file compra']);
    expect(screen.queryByLabelText('Empieza en')).toBeNull();
    await userEvent.click(openRows()[0] ?? document.body);
    expect(openRows()).toEqual([]);
    expect(document.activeElement).toBe(row(/^compra/));
    expect(button('Agregar dato')).toBeTruthy();
  });

  it('stays open, with the keyboard where it was, over a new name', async () => {
    open();
    await userEvent.click(row(/^stock/));
    await userEvent.type(screen.getByLabelText('Nombre'), 's{Tab}');
    expect(getAt(docNow(), 'scenarios.0.data')).toEqual({ stocks: 3, total: 46 });
    expect(openRows()[0]?.dataset.edit).toBe('value normal stocks');
    expect(document.activeElement).toBe(screen.getByLabelText('Empieza en'));
    act(() => useDoc.getState().undo());
    expect(openRows()[0]?.dataset.edit).toBe('value normal stock');
  });

  it('what is deleted gives the keyboard to the list', async () => {
    open();
    await userEvent.click(row(/^total/));
    await userEvent.click(button(/^(Quitar|Borrar) .*total/));
    expect(getAt(docNow(), 'scenarios.0.data')).toEqual({ stock: 3 });
    expect(document.activeElement).toBe(list().parentElement);
  });

  it('closes with Escape, first out of the field', async () => {
    open();
    await userEvent.click(row(/^stock/));
    await userEvent.click(screen.getByLabelText('Empieza en'));
    await userEvent.keyboard('{Escape}');
    expect(openRows()).toHaveLength(1);
    expect(document.activeElement).toBe(openRows()[0]);
    await userEvent.keyboard('{Escape}');
    expect(openRows()).toEqual([]);
  });

  it('closes with Escape also after Enter has left the field, and the panel stays', async () => {
    open();
    await userEvent.click(row(/^stock/));
    await userEvent.type(screen.getByLabelText('Empieza en'), '7{Enter}');
    expect(document.activeElement).toBe(document.querySelector('[data-panel]'));
    await userEvent.keyboard('{Escape}');
    expect(openRows()).toEqual([]);
    expect(document.activeElement).toBe(row(/^stock/));
  });

  it('of a kind that has a place goes to the box that is pressed, and the list is still about the same', () => {
    vi.useFakeTimers();
    open();
    act(() => openData({ kind: 'value', caseId: 'normal', name: 'total' }));
    act(() => pressPiece({ kind: 'node', ids: ['mail'] }));
    act(() => void vi.advanceTimersByTime(DOUBLE_TAP_MS));
    vi.useRealTimers();
    expect(getAt(docNow(), 'scenarios.0.seen.total')).toEqual({ on: 'mail' });
    expect(steps()).toBe(1);
    expect(rowsNow()).toHaveLength(7);
    expect(openRows()).toHaveLength(1);
  });

  it('stays in the list when the list is about something else', () => {
    open();
    act(() => openData(ORDER));
    act(() => useSelection.getState().select({ kind: 'node', ids: ['mail'] }));
    expect(rowsNow()).toEqual(['pedido']);
    expect(openRows()).toHaveLength(1);
  });

  it('has how each packet looks at the end of its row, and only there', () => {
    open();
    expect([...document.querySelectorAll('[data-edit]')].filter((button) => button.querySelector('svg[data-moving]')).map((button) => button.getAttribute('data-edit'))).toEqual(['packet file pedido', 'packet file ok']);
  });

  it.each<[string, DatumKey, string, Record<string, unknown>, string]>([
    ['case of a value', { kind: 'value', caseId: 'normal', name: 'stock' }, 'scenario_edit', { action: 'rename', id: 'normal', to: 'compra' }, 'value compra stock'],
    ['box of an endpoint', { kind: 'endpoint', box: 'api', id: 'crear' }, 'rename', { id: 'api', to: 'servicio' }, 'endpoint servicio crear'],
  ])('stays open when another person gives the %s a new id', (_, key, command, args, now) => {
    open();
    act(() => openData(key));
    act(() => void runUi(command, args, { keepSelection: true }));
    expect(openRows().map(({ dataset }) => dataset.edit)).toEqual([now]);
    expect(useUi.getState().toast).toBeUndefined();
    act(() => useDoc.getState().undo());
    expect(openRows()).toHaveLength(1);
  });

  it('does not say that a moved endpoint has a new name when the move is undone', () => {
    open();
    act(() => openData({ kind: 'endpoint', box: 'api', id: 'crear' }));
    act(() => void runUi('endpoint_edit', { action: 'move', box: 'api', id: 'crear', to: 'mail' }, { keepSelection: true }));
    act(() => useUi.setState({ toast: undefined }));
    act(() => useDoc.getState().undo());
    expect(openRows().map(({ dataset }) => dataset.edit)).toEqual(['endpoint api crear']);
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('can be read but not changed in a file that is only to look at', async () => {
    open();
    act(() => setComparing(true));
    expect(screen.queryByRole('button', { name: 'Agregar dato' })).toBeNull();
    await userEvent.click(row(/^stock/));
    expect(screen.getByLabelText('Empieza en').matches(':disabled')).toBe(true);
    // The read-only note is over the list: the list does not go up into it.
    expect(list().parentElement?.className).not.toMatch(/(^| )-mt-/);
    act(() => setComparing(false));
  });
});

describe('«Agregar dato»', () => {
  it('asks for the type, and makes it at once with its name ready to be written over', async () => {
    open();
    await userEvent.click(chip(/^Tablas/));
    await userEvent.click(button('Agregar dato'));
    expect(screen.getByRole('heading', { name: 'Qué tipo de dato' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Tipo de dato' })).toBeNull();
    expect(document.activeElement).toBe(button('Volver a los datos'));
    await userEvent.click(button(/^Valor /));
    expect(steps()).toBe(1);
    expect(openRows()).toHaveLength(1);
    const name = screen.getByLabelText<HTMLInputElement>('Nombre');
    expect(document.activeElement).toBe(name);
    await userEvent.keyboard('precio{Enter}');
    expect(getAt(docNow(), 'scenarios.0.data')).toEqual({ stock: 3, total: 46, precio: 1 });
    expect(chip(/^Todos/).getAttribute('aria-pressed')).toBe('true');
  });

  it.each([
    [/^Paquete /, 'packets'],
    [/^Cuerpo /, 'bodies'],
    [/^Tabla /, 'datasets'],
  ])('makes one of %s', async (type, key) => {
    open({ type: 'architecture', format: 3, nodes: [{ id: 'api' }], edges: [] });
    await userEvent.click(button('Agregar dato'));
    await userEvent.click(button(type));
    expect(Object.keys(getAt(docNow(), key) as JsonObject)).toHaveLength(1);
    expect(openRows()).toHaveLength(1);
    expect(steps()).toBe(1);
  });

  it('puts it in the box that is selected', async () => {
    open();
    act(() => useSelection.getState().select({ kind: 'node', ids: ['mail'] }));
    await userEvent.click(button('Agregar dato'));
    await userEvent.click(button(/^Endpoint /));
    expect(getAt(docNow(), 'nodes.2.endpoints')).toHaveLength(1);
    expect(rowsNow()).toHaveLength(1);
  });

  it.each([/^Paquete /, /^Cuerpo /])('with a box selected, clears the selection so that %s stays in the list', async (type) => {
    open();
    act(() => useSelection.getState().select({ kind: 'node', ids: ['mail'] }));
    await userEvent.click(button('Agregar dato'));
    await userEvent.click(button(type));
    expect(useSelection.getState().selection).toEqual({ kind: 'none' });
    await userEvent.click(openRows()[0] ?? document.body);
    expect(rowsNow()).toHaveLength(8);
  });

  it('goes back to the list, and its button has the keyboard again', async () => {
    open();
    await userEvent.click(button('Agregar dato'));
    await userEvent.click(button('Volver a los datos'));
    expect(document.activeElement).toBe(button('Agregar dato'));
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(button('Agregar dato'));
  });

  it('says why a type cannot be in this diagram', async () => {
    open({ type: 'flow', format: 3, nodes: [{ id: 'a' }], edges: [] }, 'flow');
    await userEvent.click(button('Agregar dato'));
    const card = button(/^Endpoint /);
    expect(card.matches(':disabled')).toBe(true);
    expect(card.textContent).toContain('diagrama de arquitectura');
  });

  it('in a file with pages asks where, and the page is the first choice', async () => {
    open({ type: 'pages', format: 3, pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: [{ id: 'a' }], edges: [] } }] }, 'pages');
    await userEvent.click(button('Agregar dato'));
    expect(screen.getByRole('radio', { name: 'Solo esta página', checked: true })).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Todas las páginas' }));
    await userEvent.click(button(/^Paquete /));
    expect(Object.keys(currentFileDoc()?.packets as JsonObject)).toHaveLength(1);
  });
});
