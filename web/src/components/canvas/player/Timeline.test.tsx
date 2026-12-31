// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnimateSpec } from 'oak-format/engine/motion/types.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { drawing } from '../../../drawing/index';
import { useDoc } from '../../../store/doc';
import { usePreview } from '../../../store/preview';
import { setupDom } from '../../../test/setup-dom';
import { docNow } from '../../inspector/parts/test-utils';
import { stage } from '../canvas-fixture';
import { barOf } from './bars';
import { roundOf } from './round';
import { animateOf } from './step-elements';
import { Timeline } from './Timeline';
import { useTimeline } from './timeline-store';

vi.mock('./round', { spy: true });
vi.mock('./bars', { spy: true });
setupDom();

const SEND: Action = { do: 'send', packet: 'pedido', path: ['a', 'b'], overMs: 1000 };
const PLAY: Action = { do: 'play', motion: 'latido', on: 'b' };
const node = (id: string, x: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="100" data-h="50"><rect x="${x}" y="0" width="100" height="50"/></g>`;
const DRAWN = `${node('a', 0)}${node('b', 200)}<g class="oak-edge" data-index="0" data-from="a" data-to="b"><path class="oak-hit" d="M100 25H200"/><path d="M100 25H200"/></g>`;

function open(animate: AnimateSpec): void {
  const doc: JsonObject = {
    type: 'flow',
    format: 2,
    packets: { pedido: { shape: 'pill' } },
    motions: { latido: { durationMs: 1000, frames: [{ at: 0, scale: 1 }, { at: 100, scale: 1.1 }] } },
    nodes: [{ id: 'a', label: 'Recibir' }, { id: 'b', label: 'Revisar' }],
    edges: [{ from: 'a', to: 'b' }],
    animate: structuredClone(animate) as unknown as JsonObject,
  };
  const st = stage(doc, DRAWN);
  usePreview.setState({ html: st.svg.outerHTML });
  render(<Timeline />);
}

/** Every track is as wide as its time: a pixel is ten milliseconds. */
function measured(spanMs: number): void {
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.hasPointerCapture = () => true;
  for (const el of document.querySelectorAll('[data-track], [role=slider]')) vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, spanMs / 10, 28));
}

const bar = (name: RegExp): HTMLElement => screen.getByRole('button', { name });
const edge = (name: RegExp): Element => bar(name).querySelector('[data-edge]') ?? bar(name);
const actionsNow = (): readonly Action[] => animateOf(docNow().animate).steps?.[0]?.actions ?? [];
const undoSteps = (): number => useDoc.getState().past.length;
function drag(el: Element, from: number, to: number, init: { altKey?: boolean; escape?: boolean } = {}): void {
  fireEvent.pointerDown(el, { button: 0, clientX: from });
  fireEvent.pointerMove(el, { clientX: (from + to) / 2, altKey: init.altKey });
  fireEvent.pointerMove(el, { clientX: to, altKey: init.altKey });
  if (init.escape) fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.pointerUp(el, { clientX: to });
}

describe('la línea de tiempo', () => {
  beforeEach(() => {
    useTimeline.setState({ open: true, atMs: undefined, playing: false, zoom: 1, snap: true, chosen: undefined, pick: undefined });
    vi.spyOn(drawing, 'sheet').mockReturnValue(new Promise(() => undefined));
  });

  it('tiene una fila por acción, y lo que espera a otra empieza cuando esa termina', () => {
    open({ steps: [{ label: 'Envío', actions: [{ ...SEND, then: [PLAY] }] }] });
    expect(bar(/^Enviar: .*Empieza en 0 s y dura 1 s/)).toBeTruthy();
    expect(bar(/^Animar: .*Empieza en 1 s y dura 1 s/)).toBeTruthy();
    expect(screen.getByText('1. Envío')).toBeTruthy();
  });

  it('llama a un paso sin texto como la lista de pasos: por sus elementos, o por su número', () => {
    open({ steps: [{ ids: ['a'], actions: [SEND] }, { actions: [{ ...PLAY }] }] });
    expect(screen.getByText('1. Recibir')).toBeTruthy();
    expect(screen.getByText('2. Paso 2')).toBeTruthy();
    expect(screen.getByTitle('Recibir → Revisar (pedido)')).toBeTruthy();
  });

  it('mover una barra cambia su espera al soltar, en un solo paso de deshacer', () => {
    open({ steps: [{ actions: [SEND, { ...PLAY }] }] });
    measured(1400);
    drag(bar(/^Animar/), 20, 41);
    expect(actionsNow()).toEqual([SEND, { ...PLAY, delayMs: 200 }]);
    expect(undoSteps()).toBe(1);
    expect(bar(/^Animar: .*Empieza en 0,2 s/)).toBeTruthy();
  });

  it('se ve cómo queda mientras se arrastra, y Esc no cambia nada', async () => {
    open({ steps: [{ actions: [SEND] }] });
    measured(1400);
    fireEvent.pointerDown(bar(/^Enviar/), { button: 0, clientX: 20 });
    fireEvent.pointerMove(bar(/^Enviar/), { clientX: 70 });
    await waitFor(() => expect(bar(/^Enviar: .*Empieza en 0,5 s/)).toBeTruthy());
    expect(undoSteps()).toBe(0);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(bar(/^Enviar/));
    expect(undoSteps()).toBe(0);
    expect(bar(/^Enviar: .*Empieza en 0 s/)).toBeTruthy();
  });

  it('draws again only the step that changes', async () => {
    open({ steps: [{ actions: [SEND] }, { actions: [{ ...PLAY }] }] });
    measured(3000);
    vi.mocked(barOf).mockClear();
    const el = bar(/^Animar/);
    fireEvent.pointerDown(el, { button: 0, clientX: 120 });
    fireEvent.pointerMove(el, { clientX: 150 });
    const left = el.style.left;
    await waitFor(() => expect(bar(/^Animar/).style.left).not.toBe(left));
    expect(vi.mocked(barOf).mock.calls.map(([action]) => action.do)).not.toContain('send');
    fireEvent.pointerUp(el, { clientX: 150 });
    expect(undoSteps()).toBe(1);
  });

  it('counts the round once for each display frame, and writes the last place even before it is seen', () => {
    let paint: FrameRequestCallback | undefined;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((work) => {
      paint = work;
      return 1;
    });
    open({ steps: [{ actions: [SEND, { ...PLAY }] }] });
    measured(1400);
    const el = bar(/^Animar/);
    fireEvent.pointerDown(el, { button: 0, clientX: 20 });
    vi.mocked(roundOf).mockClear();
    for (let x = 21; x <= 30; x++) fireEvent.pointerMove(el, { clientX: x });
    expect(roundOf).not.toHaveBeenCalled();
    act(() => paint?.(0));
    expect(bar(/^Animar: .*Empieza en 0,1 s/)).toBeTruthy();
    expect(vi.mocked(roundOf).mock.calls.length).toBeLessThanOrEqual(2);
    fireEvent.pointerMove(el, { clientX: 41 });
    fireEvent.pointerUp(el, { clientX: 41 });
    expect(actionsNow()).toEqual([SEND, { ...PLAY, delayMs: 200 }]);
    expect(undoSteps()).toBe(1);
  });

  it('estirar el borde cambia cuánto dura; se pega a las demás barras y con Alt va libre', () => {
    open({ steps: [{ actions: [SEND, { ...PLAY, delayMs: 320 }] }] });
    measured(1720);
    drag(edge(/^Enviar/), 100, 129);
    expect(actionsNow()[0]).toEqual({ ...SEND, overMs: 1320 });
    act(() => useDoc.getState().undo());
    drag(edge(/^Enviar/), 100, 129, { altKey: true });
    expect(actionsNow()[0]).toEqual({ ...SEND, overMs: 1290 });
  });

  it('el final del paso le da un tiempo propio, y no menos que sus acciones', () => {
    open({ steps: [{ actions: [SEND] }] });
    measured(1400);
    const end = (): HTMLElement => screen.getByRole('button', { name: /^Duración del paso 1/ });
    drag(end(), 100, 150);
    expect(end().getAttribute('aria-label')).toBe('Duración del paso 1: 1,5 s');
    expect(animateOf(docNow().animate).steps?.[0]?.holdMs).toBe(1500);
    measured(1900);
    drag(end(), 150, 40);
    expect(animateOf(docNow().animate).steps?.[0]?.holdMs).toBeUndefined();
  });

  it('con el teclado: flechas para la espera y Mayús para la duración', async () => {
    const user = userEvent.setup();
    open({ steps: [{ actions: [SEND] }] });
    act(() => bar(/^Enviar/).focus());
    await user.keyboard('{ArrowRight}{ArrowRight}{Shift>}{ArrowRight}{/Shift}');
    expect(actionsNow()).toEqual([{ ...SEND, delayMs: 100, overMs: 1050 }]);
  });

  it('el cursor va al instante que se toca y se mueve con las flechas, sin tocar el archivo', async () => {
    const user = userEvent.setup();
    open({ steps: [{ actions: [SEND] }, { actions: [SEND] }] });
    measured(2400);
    const time = screen.getByRole('slider', { name: 'Tiempo' });
    fireEvent.pointerDown(time, { button: 0, clientX: 50 });
    expect(useTimeline.getState().atMs).toBe(500);
    act(() => time.focus());
    await user.keyboard('{ArrowRight}');
    expect(time.getAttribute('aria-valuetext')).toBe('0,55 s');
    await user.keyboard('{End}');
    expect(useTimeline.getState().atMs).toBe(Number(time.getAttribute('aria-valuemax')));
    expect(undoSteps()).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Volver al dibujo quieto' }));
    expect(useTimeline.getState().atMs).toBeUndefined();
  });

  it.each([
    [true, 999],
    [false, 1001],
  ])('al final de una vuelta con loop %s el dibujo está como en los archivos', async (loop, shownMs) => {
    const animation = { currentTime: 0, pause: vi.fn() };
    Object.defineProperty(ShadowRoot.prototype, 'getAnimations', { configurable: true, value: () => [animation] });
    vi.spyOn(drawing, 'sheet').mockResolvedValue({ kind: 'sheet', html: '', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 50"/>', name: 'plano', loopMs: 1000 });
    const user = userEvent.setup();
    open({ loop, steps: [{ actions: [SEND] }] });
    act(() => screen.getByRole('slider', { name: 'Tiempo' }).focus());
    await user.keyboard('{End}');
    await waitFor(() => expect(animation.currentTime).toBe(shownMs));
    expect(useTimeline.getState().atMs).toBe(1000);
    act(() => useTimeline.getState().seek(400));
    expect(animation.currentTime).toBe(400);
    act(() => useTimeline.getState().seek(1000));
    expect(animation.currentTime).toBe(shownMs);
    Reflect.deleteProperty(ShadowRoot.prototype, 'getAnimations');
  });

  it('reproduce y pausa; acerca y vuelve a ver toda la vuelta', async () => {
    const user = userEvent.setup();
    open({ steps: [{ actions: [SEND] }] });
    await user.click(screen.getByRole('button', { name: 'Reproducir aquí' }));
    await waitFor(() => expect(useTimeline.getState().atMs).toBeGreaterThan(0));
    await user.click(screen.getByRole('button', { name: 'Pausar' }));
    const at = useTimeline.getState().atMs;
    await new Promise((done) => setTimeout(done, 40));
    expect(useTimeline.getState().atMs).toBe(at);
    await user.click(screen.getByRole('button', { name: 'Acercar el tiempo' }));
    expect(useTimeline.getState().zoom).toBe(1.5);
    await user.click(screen.getByRole('button', { name: 'Ver toda la vuelta' }));
    expect(useTimeline.getState().zoom).toBe(1);
  });

  it('deja su lugar mientras se eligen elementos en el lienzo', () => {
    open({ steps: [{ actions: [SEND] }] });
    act(() => useTimeline.getState().ask({ want: 'one', onDone: () => undefined }));
    expect(screen.queryByRole('region', { name: 'Línea de tiempo' })).toBeNull();
    act(() => useTimeline.getState().ask(undefined));
    expect(screen.getByRole('region', { name: 'Línea de tiempo' })).toBeTruthy();
  });

  it('no está cuando no hay pasos ni con el pulso', () => {
    open({ preset: 'pulse', steps: [{ ids: ['a'] }] });
    expect(screen.queryByRole('region', { name: 'Línea de tiempo' })).toBeNull();
  });
});
