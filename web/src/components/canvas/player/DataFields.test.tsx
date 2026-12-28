// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { usePreview } from '../../../store/preview';
import { useSelection } from '../../../store/selection';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { docNow } from '../../inspector/parts/test-utils';
import { stage } from '../canvas-fixture';
import { AnimationPanel } from './AnimationPanel';
import { PickBar } from './PickBar';
import { animateOf } from './step-elements';
import { useTimeline } from './timeline-store';

setupDom();

const architecture = (actions: readonly Action[]): JsonObject => ({
  type: 'architecture',
  format: 3,
  packets: { pedido: { label: 'Pedido', fields: [{ name: 'total', value: 10 }, { name: 'estado', value: 'nuevo' }] } },
  datasets: { ventas: { title: 'Ventas', columns: [{ name: 'id', type: 'number' }, { name: 'estado', type: 'text' }, { name: 'vip', type: 'bool' }], rows: [[1, 'creado', false], [2, 'pagado', true]] } },
  nodes: [{ id: 'a', title: '120 pedidos', meter: 'cpu', value: 40 }, { id: 'b', title: 'Base' }],
  edges: [{ from: 'a', to: 'b' }],
  animate: { steps: [{ ids: ['a'], actions: structuredClone(actions) as unknown as JsonObject[] }] },
});

const node = (id: string, x: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="100" data-h="50"><rect x="${x}" y="0" width="100" height="50"/></g>`;
const DRAWN = `${node('a', 0)}${node('b', 200)}<g class="oak-edge" data-index="0" data-from="a" data-to="b"><path class="oak-hit" d="M100 25H200"/><path d="M100 25H200"/></g>`;

function open(...actions: Action[]) {
  const st = stage(architecture(actions), DRAWN);
  usePreview.setState({ html: st.svg.outerHTML });
  useTimeline.setState({ chosen: undefined, pick: undefined });
  render(
    <>
      <AnimationPanel />
      <PickBar />
    </>,
  );
  if (actions.length > 0) act(() => useTimeline.getState().choose({ step: 0, path: [0] }));
  return userEvent.setup();
}
const first = (): Action | undefined => animateOf(docNow().animate).steps?.[0]?.actions?.[0];
const addButtons = (): string[] => within(screen.getByRole('group', { name: 'Agregar una acción al paso 1' })).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? '');
const adding = (kind: string): HTMLElement => within(screen.getByRole('group', { name: 'Agregar una acción al paso 1' })).getByRole('button', { name: `Agregar: ${kind}` });
const write = (name: string | RegExp, text: string): void => {
  const input = screen.getByLabelText(name);
  fireEvent.change(input, { target: { value: text } });
  fireEvent.blur(input);
};

describe('the actions of format 3 in the panel', () => {
  it('offers all of them when the file has what they need', () => {
    open();
    expect(addButtons()).toHaveLength(13);
  });

  it('adds one about the data without asking for a piece', async () => {
    const user = open();
    const kind = addButtons().find((name) => /fila/i.test(name)) ?? '';
    await user.click(screen.getByRole('button', { name: kind }));
    expect(first()).toMatchObject({ data: 'ventas' });
    expect(screen.queryByRole('region', { name: 'Elegir en el lienzo' })).toBeNull();
  });

  it('adds a count to the box that is chosen, up to the number that it has', async () => {
    const user = open();
    act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
    await user.click(adding('Contar'));
    expect(first()).toEqual({ do: 'count', on: 'a', from: 0, to: 120 });
  });

  it('count: numbers, words around them and the way', async () => {
    const notify = vi.fn();
    useUi.setState({ notify });
    const user = open({ do: 'count', on: 'a', from: 0, to: 10 });
    write('Hasta', '2.5');
    write('Antes del número', '$');
    expect(first()).toEqual({ do: 'count', on: 'a', from: 0, to: 2.5, before: '$' });
    write('Antes del número', '');
    write('Hasta', '');
    expect(first()).toEqual({ do: 'count', on: 'a', from: 0, to: 2.5 });
    expect(notify).toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Cómo cambia'), 'wheel');
    expect(first()).toMatchObject({ with: 'wheel' });
  });

  it('write: the title or the subtitle', async () => {
    const user = open({ do: 'write', on: 'a', text: 'x' });
    write('Texto nuevo', '<b>hola</b>');
    await user.selectOptions(screen.getByLabelText('Qué texto'), 'title');
    expect(first()).toEqual({ do: 'write', on: 'a', text: '<b>hola</b>', part: 'title' });
  });

  it('camera: a cut has no length, and a packet is followed without one', async () => {
    const user = open({ do: 'camera', to: 'a', overMs: 900 }, { do: 'send', packet: 'pedido', path: ['a', 'b'] });
    await user.click(screen.getByRole('checkbox', { name: 'Cambia de golpe' }));
    expect(first()).toEqual({ do: 'camera', to: 'a', cut: true });
    await user.selectOptions(screen.getByLabelText('La vista'), 'follow');
    expect(first()).toEqual({ do: 'camera', follow: 'pedido' });
    await user.selectOptions(screen.getByLabelText('La vista'), 'all');
    expect(first()).toEqual({ do: 'camera' });
  });

  it('camera: does not offer to follow a packet that nothing sends', () => {
    open({ do: 'camera', to: 'a' });
    expect(within(screen.getByLabelText('La vista')).getAllByRole('option').map((option) => option.getAttribute('value'))).toEqual(['all', 'to']);
  });

  it('rows: each cell keeps the type of its column', async () => {
    const user = open({ do: 'insert', data: 'ventas', row: [3, 'creado', null] });
    write('id', '12');
    write('estado', '007');
    await user.selectOptions(screen.getByLabelText('vip'), 'true');
    expect(first()).toEqual({ do: 'insert', data: 'ventas', row: [12, '007', true] });
    write('estado', '');
    expect(first()).toMatchObject({ row: [12, null, true] });
  });

  it('the data of a packet: a field changes, comes and goes', async () => {
    const user = open({ do: 'data', packet: 'pedido', fields: { total: 10 } });
    write('Valor', '20');
    expect(first()).toEqual({ do: 'data', packet: 'pedido', fields: { total: 20 } });
    await user.click(screen.getByRole('checkbox', { name: 'Quitarlo' }));
    expect(first()).toEqual({ do: 'data', packet: 'pedido', fields: { total: null } });
  });

  it('set: the meter of the box, and back to its look only', () => {
    open({ do: 'set', on: 'a', look: { opacity: 1 } });
    write(/cpu/, '90');
    expect(first()).toEqual({ do: 'set', on: 'a', look: { opacity: 1 }, metrics: { cpu: 90 } });
    write(/cpu/, '');
    expect(first()).toEqual({ do: 'set', on: 'a', look: { opacity: 1 } });
  });
});
