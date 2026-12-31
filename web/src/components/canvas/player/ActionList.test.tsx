// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { useDoc } from '../../../store/doc';
import { usePreview } from '../../../store/preview';
import { useSelection } from '../../../store/selection';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { docNow } from '../../inspector/parts/test-utils';
import { stage, type Stage } from '../canvas-fixture';
import { AnimationPanel } from './AnimationPanel';
import { PickBar } from './PickBar';
import { animateOf } from './step-elements';
import { useTimeline } from './timeline-store';

setupDom();

const SEND: Action = { do: 'send', packet: 'pedido', path: ['a', 'b'] };
const PLAY: Action = { do: 'play', motion: 'latido', on: 'b' };
const HIDE: Action = { do: 'hide', on: ['c'] };

const flow = (steps: AnimateStep[], more: JsonObject = {}): JsonObject => ({
  type: 'flow',
  format: 2,
  packets: { pedido: { shape: 'pill', label: 'Pedido' } },
  motions: { latido: { durationMs: 900, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.1 }] } },
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Revisar' },
    { id: 'c', label: 'Cerrar' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
  animate: { steps: structuredClone(steps) as unknown as JsonObject[] },
  ...more,
});

const node = (id: string, x: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="100" data-h="50"><rect x="${x}" y="0" width="100" height="50"/></g>`;
const link = (index: number, from: string, to: string, d: string): string => `<g class="oak-edge" data-index="${index}" data-from="${from}" data-to="${to}"><path class="oak-hit" d="${d}"/><path d="${d}"/></g>`;
const DRAWN = node('a', 0) + node('b', 200) + node('c', 400) + link(0, 'a', 'b', 'M100 25H200') + link(1, 'b', 'c', 'M300 25H400');

const open = (...steps: AnimateStep[]): Stage => openWith({}, ...steps);

function openWith(more: JsonObject, ...steps: AnimateStep[]): Stage {
  const st = stage(flow(steps, more), DRAWN);
  usePreview.setState({ html: st.svg.outerHTML });
  useTimeline.setState({ chosen: undefined, pick: undefined });
  render(
    <>
      <AnimationPanel />
      <PickBar />
    </>,
  );
  return st;
}

const actions = (step = 0): readonly Action[] => animateOf(docNow().animate).steps?.[step]?.actions ?? [];
const undoSteps = (): number => useDoc.getState().past.length;
const list = (step = 1): HTMLElement => screen.getByRole('list', { name: `Acciones del paso ${step}` });
const row = (name: RegExp): HTMLElement => within(screen.getByRole('list', { name: 'Pasos' })).getByRole('button', { name });
const adding = (kind: string, step = 1): HTMLElement => within(screen.getByRole('group', { name: `Agregar una acción al paso ${step}` })).getByRole('button', { name: `Agregar: ${kind}` });
const press = (id: string): void => act(() => useSelection.getState().select({ kind: 'node', ids: [id] }));

describe('las acciones de un paso', () => {
  it('se leen con su tipo, lo que hacen y su nivel', () => {
    open({ ids: ['a'], actions: [{ ...SEND, then: [PLAY] }, HIDE] });
    expect(within(list()).getAllByRole('button').filter((b) => b.dataset.actionMain !== undefined).map((b) => b.textContent)).toEqual(['Enviar: Recibir → Revisar (Pedido)', 'Animar: latido en Revisar', 'Ocultar: Cerrar']);
    expect(list().querySelector<HTMLElement>('[data-action="0.0"]')?.style.marginLeft).toBe('14px');
  });

  it('un paso que solo tiene acciones se llama por su texto o su número', () => {
    open({ actions: [HIDE] }, { label: 'El pago', actions: [PLAY] });
    expect(screen.getByRole('button', { name: 'Paso 1: Paso 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Paso 2: El pago' })).toBeTruthy();
  });

  it('agrega un paso vacío, que luego recibe sus acciones', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'] });
    await user.click(screen.getByRole('button', { name: 'Agregar un paso vacío' }));
    expect(animateOf(docNow().animate).steps?.[1]).toEqual({ label: 'Paso 2' });
    press('c');
    await user.click(adding('Ocultar', 2));
    expect(actions(1)).toEqual([HIDE]);
  });

  it('se agrega con lo que hay seleccionado, en un solo paso de deshacer', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'] });
    press('c');
    await user.click(adding('Mostrar'));
    expect(actions()).toEqual([{ do: 'show', on: ['c'] }]);
    expect(undoSteps()).toBe(1);
    expect(useTimeline.getState().chosen).toEqual({ step: 0, path: [0] });
  });

  it('pide los elementos en el lienzo cuando no hay nada seleccionado, y el envío sigue las conexiones', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'] });
    await user.click(adding('Enviar'));
    const bar = screen.getByRole('region', { name: 'Elegir en el lienzo' });
    expect(within(bar).getByRole('button', { name: 'Listo' })).toHaveProperty('disabled', true);
    press('a');
    press('c');
    expect(within(bar).getByRole('status').textContent).toContain('Recibir');
    expect(within(bar).getByRole('status').textContent).not.toContain('Cerrar');
    press('b');
    press('c');
    await user.keyboard('{Enter}');
    expect(actions()).toEqual([{ do: 'send', packet: 'pedido', path: ['a', 'b', 'c'] }]);
    expect(undoSteps()).toBe(1);
    expect(screen.queryByRole('region', { name: 'Elegir en el lienzo' })).toBeNull();
  });

  it('con el teclado se elige de la lista, y Esc no agrega nada', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'] });
    await user.click(adding('Animar'));
    await user.keyboard('{Escape}');
    expect(undoSteps()).toBe(0);
    await user.click(adding('Animar'));
    await user.selectOptions(screen.getByRole('combobox', { name: 'O elige de la lista…' }), 'Cerrar · c');
    expect(actions()).toEqual([{ do: 'play', motion: 'latido', on: 'c' }]);
  });

  it('cambia sus opciones, y vacía la opción vuelve a lo normal', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'], actions: [SEND] });
    await user.click(row(/^Enviar/));
    const over = screen.getByLabelText('Viaje (s)');
    await user.type(over, '1.5');
    await user.tab();
    expect(actions()).toEqual([{ ...SEND, overMs: 1500 }]);
    await user.clear(screen.getByLabelText('Viaje (s)'));
    await user.tab();
    expect(actions()).toEqual([SEND]);
    expect(undoSteps()).toBe(2);
  });

  it('un tiempo que no puede ser se dice con el nombre del campo y en segundos, y no se escribe', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'], actions: [SEND] });
    await user.click(row(/^Enviar/));
    for (const wrong of ['0', '61']) {
      await user.type(screen.getByLabelText('Viaje (s)'), wrong);
      await user.tab();
      expect(useUi.getState().toast).toBe('Viaje (s): de 0,001 a 60 s.');
    }
    expect(actions()).toEqual([SEND]);
  });

  it('con Alt y las flechas cambia de orden y de nivel; Supr la quita con lo que la espera', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'], actions: [SEND, PLAY] });
    act(() => row(/^Animar/).focus());
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    expect(actions()).toEqual([{ ...SEND, then: [PLAY] }]);
    expect(document.activeElement).toBe(row(/^Animar/));
    await user.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(actions()).toEqual([SEND, PLAY]);
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(actions()).toEqual([PLAY, SEND]);
    expect(document.activeElement).toBe(row(/^Animar/));
    await user.keyboard('{Delete}');
    expect(actions()).toEqual([SEND]);
    expect(undoSteps()).toBe(4);
  });

  it('se quita sola y lo que la esperaba queda en su lugar', async () => {
    const user = userEvent.setup();
    open({ ids: ['a'], actions: [{ ...SEND, then: [PLAY] }] });
    await user.click(row(/^Enviar/));
    await user.click(screen.getByRole('button', { name: 'Quitar solo esta acción' }));
    expect(actions()).toEqual([PLAY]);
  });

  it('se arrastra a otro nivel y a otro paso, que se abre; Esc la deja donde estaba', async () => {
    open({ ids: ['a'], actions: [SEND, PLAY] }, { ids: ['c'], actions: [HIDE] });
    await userEvent.click(screen.getByRole('button', { name: 'Paso 1: Recibir' }));
    Element.prototype.setPointerCapture = vi.fn();
    const boxes = (): void => {
      document.querySelectorAll('[data-action-list]').forEach((el) => {
        const top = Number(el.getAttribute('data-action-list')) * 200;
        vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 200, 60));
        el.querySelectorAll('[data-action]').forEach((el, i) => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top + i * 30, 200, 30)));
      });
    };
    const drag = (step: number, path: string, x: number, y: number, end: 'drop' | 'escape' = 'drop'): void => {
      boxes();
      const handle = list(step).querySelector(`[data-action="${path}"] [data-action-handle]`);
      if (!handle) throw new Error(`no handle in ${path}`);
      fireEvent.pointerDown(handle, { button: 0, clientX: 10, clientY: 45 });
      fireEvent.pointerMove(handle, { clientX: 10 + x, clientY: y });
      if (end === 'escape') fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.pointerUp(handle);
    };
    drag(1, '1', 14, 45, 'escape');
    expect(undoSteps()).toBe(0);
    drag(1, '1', 14, 45);
    expect(actions()).toEqual([{ ...SEND, then: [PLAY] }]);
    drag(1, '0.0', -14, 202);
    expect(actions(0)).toEqual([SEND]);
    expect(actions(1)).toEqual([HIDE, PLAY]);
    expect(document.activeElement).toBe(within(list(2)).getByRole('button', { name: /^Animar/ }));
    expect(undoSteps()).toBe(2);
  });

  it('dibuja en el lienzo lo que nombra la acción a la que se apunta', () => {
    const st = open({ ids: ['a'], actions: [HIDE] });
    act(() => row(/^Ocultar/).focus());
    expect(st.svg.querySelectorAll('.ov-drop .tgt')).toHaveLength(1);
  });
});

describe('the effects and the transitions of the file in a step', () => {
  const FOUR: JsonObject = {
    format: 4,
    transitions: { caida: { durationMs: 400, frames: [{ at: 0, opacity: 0 }, { at: 100, opacity: 1 }] } },
    effects: { alerta: { actions: [{ ...PLAY, on: 'target' }] }, aviso: { actions: [{ ...PLAY, on: 'target' }] } },
  };

  it('offers to run an effect only when there is one', () => {
    open({ actions: [HIDE] });
    expect(within(screen.getByRole('group', { name: 'Agregar una acción al paso 1' })).queryByRole('button', { name: 'Agregar: Ejecutar' })).toBeNull();
  });

  it('chooses the effect that is run and the transition that a piece comes in with, each in one step', async () => {
    openWith(FOUR, { actions: [{ do: 'run', effect: 'alerta', on: 'a' }, { do: 'show', on: ['b'], with: 'fade' }] });
    expect(adding('Ejecutar')).toBeTruthy();
    await userEvent.click(within(list()).getByRole('button', { name: /^Ejecutar/ }));
    await userEvent.selectOptions(screen.getByLabelText('Efecto'), 'aviso');
    expect(actions()[0]).toMatchObject({ do: 'run', effect: 'aviso', on: 'a' });
    expect(undoSteps()).toBe(1);
    await userEvent.click(within(list()).getByRole('button', { name: /^Mostrar/ }));
    const select = screen.getAllByRole<HTMLSelectElement>('combobox').find((one) => [...one.options].some(({ value }) => value === 'caida'));
    if (!select) throw new Error('sin transiciones');
    await userEvent.selectOptions(select, 'caida');
    expect(actions()[1]).toMatchObject({ with: 'caida' });
    expect(undoSteps()).toBe(2);
  });

  it('marks a transition that is gone, and never one of Oak', () => {
    openWith(FOUR, { actions: [{ do: 'show', on: ['a'], with: 'nada' }, { do: 'show', on: ['b'], with: 'fade' }] });
    const [gone, known] = [...list().querySelectorAll('[data-action]')];
    expect(gone?.querySelector('.text-risk')).toBeTruthy();
    expect(known?.querySelector('.text-risk')).toBeNull();
  });
});
