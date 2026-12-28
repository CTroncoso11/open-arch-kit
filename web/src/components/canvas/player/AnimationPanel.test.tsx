// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnimateSpec, AnimateStep } from 'oak-format/engine/motion/types.js';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { currentDoc, currentFileDoc, setComparing, useDoc } from '../../../store/doc';
import { usePreview } from '../../../store/preview';
import { useSelection } from '../../../store/selection';
import { setupDom } from '../../../test/setup-dom';
import { docNow } from '../../inspector/parts/test-utils';
import { stage, type Stage } from '../canvas-fixture';
import { AnimationPanel } from './AnimationPanel';
import { animateOf } from './step-elements';
import { useAnimationPanel, usePlayer } from './store';
import { useTimeline } from './timeline-store';
import { openTrace } from '../../cases/trace-edit';
import { ARCH, openTab } from '../../cases/cases-fixture';

setupDom();

const STEPS: AnimateStep[] = [
  { ids: ['a'], label: 'Uno' },
  { ids: ['a', 'b'], edges: [{ from: 'a', to: 'b' }], holdMs: 2500 },
  { ids: ['c'] },
];

const flow = (animate?: AnimateSpec): JsonObject => ({
  type: 'flow',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Revisar' },
    { id: 'c', label: 'Cerrar' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
  ...(animate ? { animate: structuredClone(animate) as JsonObject } : {}),
});

const node = (id: string, x: number): string =>
  `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="100" data-h="50"><rect x="${x}" y="0" width="100" height="50"/></g>`;
const link = (index: number, from: string, to: string, d: string): string =>
  `<g class="oak-edge" data-index="${index}" data-from="${from}" data-to="${to}"><path class="oak-hit" d="${d}"/><path d="${d}"/></g>`;
const DRAWN = node('a', 0) + node('b', 200) + node('c', 400) + link(0, 'a', 'b', 'M100 25H200') + link(1, 'b', 'c', 'M300 25H400');

function open(animate?: AnimateSpec): Stage {
  const st = stage(flow(animate), DRAWN);
  usePreview.setState({ html: st.svg.outerHTML });
  render(<AnimationPanel />);
  return st;
}

const animation = (): AnimateSpec => animateOf(docNow().animate);
const order = (): string[] => (animation().steps ?? []).map((s) => (s.ids ?? []).join('+'));
const undoSteps = (): number => useDoc.getState().past.length;
const rows = (): HTMLElement[] => within(screen.getByRole('list', { name: 'Pasos' })).getAllByRole('listitem');
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
/** Opens a step, whose fields are only there then. */
const openStep = (n: number): Promise<void> => userEvent.click(button(new RegExp(`^Paso ${n}: `)));
const time = (name: string): string | null => screen.getByRole('spinbutton', { name }).getAttribute('aria-valuetext');
const outlined = (st: Stage): number => st.svg.querySelectorAll('.ov-drop .tgt').length;

describe('AnimationPanel', () => {
  beforeEach(() => {
    usePlayer.getState().close();
    useAnimationPanel.setState({ open: false, tab: 'steps' });
    openTrace(undefined);
  });

  it('muestra cada paso con sus elementos, su texto y su tiempo; se abre uno a la vez', async () => {
    open({ steps: STEPS });
    expect(rows()).toHaveLength(3);
    expect(button('Paso 1: Recibir')).toBeTruthy();
    expect(button('Paso 2: Recibir → Revisar')).toBeTruthy();
    expect(rows().map((row) => row.textContent)).toEqual(['1RecibirUno2,6 s', '2Recibir → Revisar2,5 s', '3Cerrar1,7 s']);
    await openStep(1);
    expect(screen.getByLabelText('Texto del paso 1')).toHaveProperty('value', 'Uno');
    await openStep(2);
    expect(time('Pausa')).toBe('2,5 s');
    expect(screen.queryByLabelText('Texto del paso 1')).toBeNull();
    await openStep(2);
    expect(screen.queryByRole('spinbutton', { name: 'Pausa' })).toBeNull();
    expect(screen.getByLabelText('Tiempo total (s)')).toHaveProperty('placeholder', '6,8');
  });

  it('con una medición abierta no están ni la cuenta ni las pestañas, como en un caso', async () => {
    await openTab({ ...structuredClone(ARCH), traces: [{ title: 'Una', calls: [{ from: 'web', to: 'api' }] }] }, 'times');
    expect(screen.getByRole('tablist')).toBeTruthy();
    expect(screen.getByText('1 medición')).toBeTruthy();
    act(() => openTrace(0));
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByText('1 medición')).toBeNull();
  });

  it('avisa de un elemento que ya no existe', () => {
    open({ steps: [{ ids: ['zz', 'a'] }] });
    expect(button('Paso 1: zz (no existe), Recibir')).toBeTruthy();
  });

  it('sube y baja con botones, cada movimiento es un paso de deshacer y el foco sigue al paso', async () => {
    const user = userEvent.setup();
    open({ steps: STEPS });
    await openStep(3);
    expect(button('Bajar el paso 3')).toHaveProperty('disabled', true);
    await openStep(1);
    expect(button('Subir el paso 1')).toHaveProperty('disabled', true);
    button('Bajar el paso 1').focus();
    await user.keyboard('{Enter}');
    expect(order()).toEqual(['a+b', 'a', 'c']);
    expect(document.activeElement).toBe(button('Bajar el paso 2'));
    expect(screen.getByRole('status').textContent).toBe('El paso 1 ahora es el 2.');
    await user.keyboard('{Enter}');
    expect(order()).toEqual(['a+b', 'c', 'a']);
    expect(document.activeElement).toBe(button('Subir el paso 3'));
    expect(undoSteps()).toBe(2);
    useDoc.getState().undo();
    expect(order()).toEqual(['a+b', 'a', 'c']);
  });

  it('se reordena arrastrando; Esc y soltar en el mismo lugar no cambian nada', () => {
    open({ steps: STEPS });
    Element.prototype.setPointerCapture = vi.fn();
    rows().forEach((row, i) => vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, i * 60, 200, 60)));
    const handle = (i: number): Element => {
      const el = rows()[i]?.querySelector('[data-handle]');
      if (!el) throw new Error(`step ${i + 1} has no handle`);
      return el;
    };
    fireEvent.pointerDown(handle(0), { button: 0, clientY: 20 });
    fireEvent.pointerMove(handle(0), { clientY: 170 });
    expect(document.querySelector('[data-drop="after"]')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(handle(0), { clientY: 170 });
    expect(undoSteps()).toBe(0);

    fireEvent.pointerDown(handle(0), { button: 0, clientY: 20 });
    fireEvent.pointerMove(handle(0), { clientY: 40 });
    fireEvent.pointerUp(handle(0), { clientY: 40 });
    expect(undoSteps()).toBe(0);

    fireEvent.pointerDown(handle(0), { button: 0, clientY: 20 });
    fireEvent.pointerMove(handle(0), { clientY: 100 });
    fireEvent.pointerUp(handle(0), { clientY: 100 });
    expect(order()).toEqual(['a+b', 'a', 'c']);
    fireEvent.pointerDown(handle(2), { button: 0, clientY: 150 });
    fireEvent.pointerMove(handle(2), { clientY: 5 });
    fireEvent.pointerUp(handle(2), { clientY: 5 });
    expect(order()).toEqual(['c', 'a+b', 'a']);
    expect(undoSteps()).toBe(2);
  });

  it('cambia el texto al salir del campo, y vacío lo quita', async () => {
    const user = userEvent.setup();
    open({ steps: STEPS });
    await openStep(3);
    await user.type(screen.getByLabelText('Texto del paso 3'), 'Se cierra');
    await user.tab();
    expect(animation().steps?.[2]).toEqual({ ids: ['c'], label: 'Se cierra' });
    await openStep(1);
    await user.clear(screen.getByLabelText('Texto del paso 1'));
    await user.tab();
    expect(animation().steps?.[0]).toEqual({ ids: ['a'] });
    expect(undoSteps()).toBe(2);
  });

  it('la pausa sube y baja de a una décima, y una pulsación larga es un solo paso de deshacer', async () => {
    open({ steps: STEPS });
    await openStep(2);
    await userEvent.click(button('Menos pausa'));
    expect(animation().steps?.[1]?.holdMs).toBe(2400);
    vi.useFakeTimers();
    fireEvent.pointerDown(button('Más pausa'), { button: 0 });
    act(() => vi.advanceTimersByTime(600));
    fireEvent.pointerUp(button('Más pausa'));
    vi.useRealTimers();
    expect(animation().steps?.[1]?.holdMs).toBeGreaterThan(2600);
    expect(undoSteps()).toBe(2);
    act(() => useDoc.getState().undo());
    expect(animation().steps?.[1]?.holdMs).toBe(2400);
  });

  it('en una escena el viaje pone el paquete, con lo que falte en el archivo, y en cero lo saca', async () => {
    open({ preset: 'scene', steps: [{ ids: ['a'] }, { ids: ['b'], holdMs: 600 }] });
    await openStep(1);
    expect(screen.queryByRole('spinbutton', { name: 'Viaje' })).toBeNull();
    await openStep(2);
    expect(time('Viaje')).toBe('0 s');
    await userEvent.click(button('Más viaje'));
    expect(animation().steps?.[1]).toEqual({ ids: ['b'], holdMs: 1500, actions: [{ do: 'send', packet: 'paquete', path: ['a', 'b'] }] });
    expect(docNow().packets).toBeTruthy();
    expect([time('Viaje'), time('Pausa')]).toEqual(['0,9 s', '0,6 s']);
    expect(undoSteps()).toBe(1);
    screen.getByRole('spinbutton', { name: 'Viaje' }).focus();
    await userEvent.keyboard('{ArrowDown>9/}');
    expect(animation().steps?.[1]).toEqual({ ids: ['b'], holdMs: 600 });
  });

  it('un botón deja todos los pasos iguales, y se deshace de una vez', async () => {
    open({ steps: STEPS });
    await openStep(2);
    await userEvent.click(button('Igual en todos'));
    expect(animation().steps?.map(({ holdMs }) => holdMs)).toEqual([2500, 2500, 2500]);
    expect(undoSteps()).toBe(1);
  });

  it('un tiempo total de cero o menos no se guarda', async () => {
    open({ steps: STEPS });
    await userEvent.type(screen.getByLabelText('Tiempo total (s)'), '-3{Enter}');
    expect(undoSteps()).toBe(0);
  });

  it('elimina un paso', async () => {
    open({ steps: STEPS });
    await openStep(2);
    await userEvent.click(button('Eliminar el paso 2'));
    expect(order()).toEqual(['a', 'c']);
  });

  it('agrega la selección: nodos o una conexión', async () => {
    open();
    expect(screen.queryByRole('button', { name: 'Agregar la selección como paso' })).toBeNull();
    const { select } = useSelection.getState();
    act(() => select({ kind: 'node', ids: ['c', 'a'] }));
    await userEvent.click(button('Agregar la selección como paso'));
    act(() => select({ kind: 'edge', index: 0 }));
    await userEvent.click(button('Agregar la selección como paso'));
    expect(animation().steps).toEqual([{ ids: ['c', 'a'] }, { ids: ['a', 'b'], edges: [{ from: 'a', to: 'b' }] }]);
    expect(useSelection.getState().selection).toEqual({ kind: 'edge', index: 0 });
  });

  it('sin pasos, reproducir los pide en el dibujo; con un tipo elegido reproduce el orden automático', async () => {
    open();
    await userEvent.click(button('Reproducir'));
    expect(useTimeline.getState().pick).toEqual({ want: 'steps' });
    act(() => useTimeline.getState().ask(undefined));
    await userEvent.click(screen.getByRole('radio', { name: 'Construir' }));
    await userEvent.click(button('Reproducir'));
    expect(usePlayer.getState()).toMatchObject({ preset: 'build' });
  });

  it('empieza desde el orden automático y quita la animación', async () => {
    open();
    expect(screen.getByText(/orden automático\.$/)).toBeTruthy();
    await userEvent.click(button('Empezar desde el orden automático'));
    expect(order()).toHaveLength(3);
    expect(rows()).toHaveLength(3);
    expect(undoSteps()).toBe(1);
    await userEvent.click(button('Quitar la animación'));
    expect(docNow().animate).toBeUndefined();
  });

  it('cambia el tipo, el tiempo total y la repetición', async () => {
    const user = userEvent.setup();
    open({ steps: STEPS });
    await user.click(screen.getByRole('radio', { name: 'Construir' }));
    await user.type(screen.getByLabelText('Tiempo total (s)'), '9{Enter}');
    await user.click(screen.getByLabelText('Repetir sin parar'));
    expect(animation()).toMatchObject({ preset: 'build', durationMs: 9000, loop: false });
    await user.click(screen.getByLabelText('Repetir sin parar'));
    expect(animation().loop).toBeUndefined();
    expect(order()).toEqual(['a', 'a+b', 'c']);
  });

  it('señalar un paso, con el puntero o el teclado, contorna en el lienzo lo que muestra', async () => {
    const user = userEvent.setup();
    const st = open({ steps: STEPS });
    await user.hover(button('Paso 2: Recibir → Revisar'));
    expect(outlined(st)).toBe(3);
    await user.unhover(button('Paso 2: Recibir → Revisar'));
    expect(outlined(st)).toBe(0);
    button('Paso 1: Recibir').focus();
    expect(await screen.findByRole('button', { name: 'Paso 1: Recibir' })).toBe(document.activeElement);
    expect(outlined(st)).toBe(1);
  });

  it('mientras se eligen piezas en el lienzo no se contorna lo que se señala', async () => {
    const st = open({ steps: STEPS });
    await userEvent.hover(button('Paso 2: Recibir → Revisar'));
    act(() => useTimeline.getState().ask({ want: 'one', onDone: () => undefined }));
    expect(outlined(st)).toBe(0);
    act(() => useTimeline.getState().ask(undefined));
    expect(outlined(st)).toBe(3);
  });

  it('elegir un paso selecciona sus elementos y los trae a la vista', async () => {
    const st = open({ steps: STEPS });
    await userEvent.click(button('Paso 2: Recibir → Revisar'));
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a', 'b'] });
    expect(st.followed).toEqual([['a', 'b']]);
    expect(button('Paso 2: Recibir → Revisar').getAttribute('aria-expanded')).toBe('true');
  });

  it('reproduce entero o desde un paso; el pulso no tiene punto de inicio', async () => {
    open({ steps: STEPS, preset: 'build' });
    await openStep(3);
    await userEvent.click(button('Reproducir desde el paso 3'));
    expect(usePlayer.getState()).toMatchObject({ preset: 'build', from: 2 });
    await userEvent.click(button('Reproducir'));
    expect(usePlayer.getState()).toMatchObject({ preset: 'build', from: undefined });
    await userEvent.click(screen.getByRole('radio', { name: 'Pulso' }));
    expect(screen.queryByRole('button', { name: 'Reproducir desde el paso 3' })).toBeNull();
    expect(screen.queryByRole('spinbutton', { name: 'Pausa' })).toBeNull();
  });

  it('solo lectura: dice la razón, no deja editar y sí reproducir y seleccionar', async () => {
    const st = stage(flow({ steps: STEPS }), DRAWN);
    usePreview.setState({ html: st.svg.outerHTML });
    setComparing(true);
    render(<AnimationPanel />);
    expect(screen.getByText(/Solo lectura mientras comparas/)).toBeTruthy();
    await openStep(1);
    expect(button('Empezar desde el orden automático').matches(':disabled')).toBe(true);
    for (const name of ['Bajar el paso 1', 'Eliminar el paso 1', 'Igual en todos', 'Agregar pasos']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(button('Más pausa').matches(':disabled')).toBe(true);
    expect(screen.getByLabelText('Texto del paso 1').matches(':disabled')).toBe(true);
    expect(document.querySelector('[data-handle]')).toBeNull();
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a'] });
    expect(button('Reproducir desde el paso 1').matches(':disabled')).toBe(false);
    setComparing(false);
  });

  it('un archivo importado dice cómo tener una copia editable', () => {
    stage(flow(), DRAWN);
    useDoc.setState({ file: 'x.mmd', text: 'flowchart LR\n a --> b\n' });
    render(<AnimationPanel />);
    expect(screen.getByText(/Archivo importado, solo lectura/)).toBeTruthy();
    expect(button('Empezar desde el orden automático').matches(':disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Agregar pasos' })).toBeNull();
  });

  it('una página que vive en otro archivo dice cuál es y no muestra pasos', () => {
    stage({ type: 'pages', pages: [{ id: 'p1', name: 'Plan', diagram: { file: 'plan.json' } }] }, DRAWN);
    render(<AnimationPanel />);
    expect(screen.getByText('Plan')).toBeTruthy();
    expect(screen.getByText('plan.json')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Empezar desde el orden automático' })).toBeNull();
  });

  it('en un documento con páginas cambia solo la página del lienzo', async () => {
    const st = stage({ type: 'pages', pages: [{ id: 'p1', name: 'Uno', diagram: flow({ steps: STEPS }) }, { id: 'p2', name: 'Dos', diagram: flow({ steps: STEPS }) }] }, DRAWN);
    usePreview.setState({ html: st.svg.outerHTML });
    useDoc.getState().setPage('p2');
    render(<AnimationPanel />);
    await openStep(1);
    await userEvent.click(button('Bajar el paso 1'));
    expect(currentDoc()).toMatchObject({ animate: { steps: [STEPS[1], STEPS[0], STEPS[2]] } });
    const pages = currentFileDoc()?.pages;
    const first = Array.isArray(pages) && isObject(pages[0]) ? pages[0].diagram : undefined;
    expect(first).toMatchObject({ animate: { steps: STEPS } });
  });
});
