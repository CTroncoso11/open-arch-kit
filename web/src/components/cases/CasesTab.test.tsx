// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setComparing } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { PickBar } from '../canvas/player/PickBar';
import { usePlayer } from '../canvas/player/store';
import { useUi } from '../../store/ui';
import { useSelection } from '../../store/selection';
import { useTimeline } from '../canvas/player/timeline-store';
import { docNow } from '../inspector/parts/test-utils';
import { readExpect, idFrom } from './case-edit';
import { ARCH_SVG, openTab, STEPS, undo, undoSteps, withSteps } from './cases-fixture';

setupDom();

const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const scenarios = (): JsonObject[] => (docNow().scenarios ?? []) as JsonObject[];
const ids = (): unknown[] => scenarios().map(({ id }) => id);
const TWO: JsonObject = {
  ...withSteps(STEPS),
  scenarios: [
    { id: 'buena', title: 'Compra buena', expect: 201, steps: structuredClone(STEPS) },
    { id: 'mala', title: 'Compra mala', expect: 402, steps: structuredClone(STEPS) },
  ],
};

describe('CasesTab', () => {
  beforeEach(() => usePlayer.getState().close());

  it('copies the animation, names the case and says what it answers; each edit is one undo step', async () => {
    const user = userEvent.setup();
    await openTab(withSteps(STEPS), 'cases');
    await user.click(button('Copiar de la animación'));
    expect(scenarios()).toMatchObject([{ id: 'caso-1', title: 'Caso 1', steps: STEPS }]);
    const name = screen.getByLabelText('Nombre');
    await user.clear(name);
    await user.type(name, 'Compra feliz{Enter}');
    expect(ids()).toEqual(['compra-feliz']);
    expect(undoSteps()).toBe(2);
    expect(screen.getByLabelText('Nombre')).toHaveProperty('value', 'Compra feliz');
    await user.click(button('Qué espera'));
    expect(screen.queryByRole('list', { name: 'Pasos' })).toBeNull();
    await user.click(button('201'));
    expect(scenarios()[0]?.expect).toBe(201);
    expect(screen.getByText(/Responde 201/)).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: 'Qué respuesta esperas' }), '409{Enter}');
    expect(scenarios()[0]?.expect).toBe(409);
    await user.click(button('200'));
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(button(/^Espera.*200$/));
    expect(screen.getByRole('list', { name: 'Pasos' })).toBeTruthy();
  });

  it('a case made only by touch can end as expected: one button changes the packet that answers, in one undo step', async () => {
    const user = userEvent.setup();
    const { packets: _none, ...bare } = withSteps([]);
    await openTab(bare, 'cases', ARCH_SVG);
    render(<PickBar />);
    await user.click(button('Caso nuevo'));
    await user.click(button('Agregar pasos'));
    for (const id of ['web', 'api', 'db', 'api', 'web']) act(() => useSelection.getState().select({ kind: 'node', ids: [id] }));
    act(() => useTimeline.getState().ask(undefined));
    await user.click(button('Qué espera'));
    expect(screen.queryByRole('button', { name: /^Responder/ })).toBeNull();
    await user.click(button('201'));
    expect(screen.getByText('Responde paquete. No es lo esperado.')).toBeTruthy();
    expect(Object.keys(docNow().packets ?? {})).toEqual(['paquete']);

    const before = undoSteps();
    await user.click(button('Responder 201'));
    const sent = (): unknown[] => (scenarios()[0]?.steps as JsonObject[]).flatMap(({ actions }) => ((actions ?? []) as JsonObject[]).map(({ packet }) => packet));
    expect(sent()).toEqual(['paquete', 'paquete', 'paquete', 'respuesta-201']);
    expect(docNow().packets).toMatchObject({ 'respuesta-201': { label: '201' } });
    expect(undoSteps()).toBe(before + 1);
    expect(screen.getByText('Responde 201. Como se esperaba.')).toBe(document.activeElement);
    expect(screen.queryByRole('button', { name: /^Responder/ })).toBeNull();
    undo();
    expect(sent()).toEqual(['paquete', 'paquete', 'paquete', 'paquete']);
    expect(Object.keys(docNow().packets ?? {})).toEqual(['paquete']);
  });

  it('answers with the packet of the file that has that text, wherever the answer is, and never in read-only mode', async () => {
    const user = userEvent.setup();
    const LAST: JsonObject = { do: 'send', packet: 'pedido', path: ['api', 'db'] };
    const BACK: JsonObject = { do: 'send', packet: 'pedido', path: ['api', 'web'] };
    const nested = [{ actions: [{ ...(STEPS[0]?.actions as JsonObject[])[0], then: [BACK] }] }, { actions: [LAST] }];
    await openTab({ ...withSteps(STEPS), scenarios: [{ id: 'buena', title: 'Compra buena', expect: 201, steps: nested }] }, 'cases');
    await user.click(button('Editar Compra buena'));
    await user.click(button(/^Espera/));
    act(() => setComparing(true));
    expect(screen.queryByRole('button', { name: /^Responder/ })).toBeNull();
    act(() => setComparing(false));
    await user.click(button('Responder 201'));
    expect(scenarios()[0]?.steps).toMatchObject([{ actions: [{ packet: 'pedido', then: [{ packet: 'creado' }] }] }, { actions: [LAST] }]);
    expect(Object.keys(docNow().packets ?? {})).toEqual(['pedido', 'creado']);
  });

  it('Escape goes back one level: the name, what is expected, the case; from the list it is for the panel', async () => {
    const user = userEvent.setup();
    await openTab(TWO, 'cases');
    const escape = (from: Element | null = document.activeElement): boolean => fireEvent.keyDown(from ?? document.body, { key: 'Escape' });
    await user.click(button('Editar Compra mala'));
    act(() => screen.getByLabelText('Nombre').focus());
    expect(escape()).toBe(false);
    expect(screen.getByLabelText('Nombre')).toHaveProperty('value', 'Compra mala');
    await user.click(button(/^Espera/));
    act(() => screen.getByRole('textbox', { name: 'Qué respuesta esperas' }).focus());
    expect(escape()).toBe(false);
    expect(button(/^Espera/).getAttribute('aria-expanded')).toBe('true');
    expect(escape()).toBe(false);
    expect(document.activeElement).toBe(button(/^Espera/));
    expect(escape()).toBe(false);
    expect(document.activeElement).toBe(button('Editar Compra mala'));
    expect(escape()).toBe(true);
  });

  it('on a phone Escape closes what is open also when nothing has the keyboard, and it is of the boxes while they are asked', async () => {
    const user = userEvent.setup();
    await openTab(TWO, 'cases');
    act(() => useUi.setState({ viewport: 390, viewportHeight: 844 }));
    await user.click(button('Editar Compra mala'));
    await user.click(button(/^Espera/));
    act(() => (document.activeElement as HTMLElement).blur());
    act(() => useTimeline.getState().ask({ want: 'steps' }));
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
    act(() => useTimeline.getState().ask(undefined));
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(button(/^Espera/).getAttribute('aria-expanded')).toBe('false');
  });

  it('edits the steps of the case and leaves the animation as it was', async () => {
    const user = userEvent.setup();
    await openTab(TWO, 'cases');
    await user.click(button('Editar Compra mala'));
    expect(screen.queryByRole('tablist')).toBeNull();
    await user.click(button(/^Paso 2/));
    await user.click(button('Eliminar el paso 2'));
    expect(scenarios()[1]?.steps).toHaveLength(1);
    expect(scenarios()[0]?.steps).toHaveLength(2);
    expect((docNow().animate as JsonObject).steps).toHaveLength(2);
    await user.click(button(/^Espera/));
    expect(screen.getByText(/Ningún paquete vuelve/)).toBeTruthy();
    undo();
    expect(scenarios()[1]?.steps).toHaveLength(2);
  });

  it('a case without steps asks for them in the drawing, also with its play button', async () => {
    const user = userEvent.setup();
    await openTab(withSteps(STEPS), 'cases');
    await user.click(button('Caso nuevo'));
    for (const name of ['Agregar pasos', 'Ver este caso']) {
      await user.click(button(name));
      expect(useTimeline.getState().pick).toEqual({ want: 'steps' });
      act(() => useTimeline.getState().ask(undefined));
    }
  });

  it('writes, renames and takes off what the case starts with', async () => {
    const user = userEvent.setup();
    await openTab(TWO, 'cases');
    await user.click(button('Editar Compra buena'));
    await user.click(button('Datos'));
    await user.click(button('Agregar un valor'));
    const data = within(screen.getByRole('group', { name: 'Con qué datos empieza' }));
    await user.clear(data.getByLabelText('Nombre'));
    await user.type(data.getByLabelText('Nombre'), 'stock{Enter}');
    const value = data.getByLabelText('Empieza en');
    await user.clear(value);
    await user.type(value, '3{Enter}');
    expect(scenarios()[0]?.data).toEqual({ stock: 3 });
    await user.click(button('Quitar stock'));
    expect(scenarios()[0]).not.toHaveProperty('data');
  });

  it('orders, copies and deletes', async () => {
    const user = userEvent.setup();
    await openTab(TWO, 'cases');
    await user.click(button('Más de Compra buena'));
    await user.click(button('Bajar Compra buena'));
    expect(ids()).toEqual(['mala', 'buena']);
    await user.click(button('Más de Compra mala'));
    await user.click(button('Copiar Compra mala'));
    expect(scenarios()[1]).toMatchObject({ id: 'mala-2', title: 'Compra mala (copia)', expect: 402, steps: STEPS });
    await user.click(button('Más de Compra buena'));
    await user.click(button('Borrar Compra buena'));
    expect(ids()).toEqual(['mala', 'mala-2']);
  });

  it('runs all of them in a small table and can show them in the drawing', async () => {
    const user = userEvent.setup();
    await openTab(TWO, 'cases');
    const seen = vi.spyOn(Element.prototype, 'scrollIntoView');
    await user.click(button('Correr todos'));
    expect(seen.mock.contexts.some((el) => el instanceof Element && el.querySelector('table') !== null)).toBe(true);
    const rows = within(screen.getByRole('table', { name: 'Resultado de los casos' })).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent))).toEqual([
      ['201', expect.stringMatching(/201$/)],
      ['402', expect.stringMatching(/201$/)],
    ]);
    expect(screen.getByText('1 de 2 como esperabas')).toBeTruthy();
    await user.click(button('Verlos en el dibujo'));
    expect(usePlayer.getState()).toMatchObject({ first: 'all' });
  });

  it('shows but does not change anything in read-only mode', async () => {
    await openTab(TWO, 'cases');
    setComparing(true);
    expect(await screen.findByRole('button', { name: 'Editar Compra buena' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Más de Compra buena' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Caso nuevo' })).toBeNull();
    setComparing(false);
  });

  it('reads the answer and the name as a person writes them', () => {
    expect([readExpect(' 201 '), readExpect('503 Sin servicio'), readExpect('007'), readExpect('')]).toEqual([201, '503 Sin servicio', '007', null]);
    expect([idFrom('Base caída!'), idFrom('¿?')]).toEqual(['base-caida', undefined]);
  });
});
