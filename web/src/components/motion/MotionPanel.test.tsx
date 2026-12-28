// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FRAME_KEYS } from 'oak-format/engine/model/look/animated.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import type { MotionDefinition } from 'oak-format/engine/model/scene/data.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { EXAMPLES } from './examples';
import { useReady } from '../ready/store';
import { MotionPanel } from './MotionPanel';
import { useMotionPanel } from './store';

setupDom();

const LATIDO: MotionDefinition = { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1, ease: 'out', fill: 'marca' }, { at: 100, scale: 1 }] };
const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  colors: { marca: '#c33c00' },
  motions: { latido: LATIDO, giro: { durationMs: 1000, frames: [{ at: 0, rotate: 0 }, { at: 100, rotate: 360 }] } },
  nodes: [{ id: 'a', label: 'A', motion: 'latido' }, { id: 'b', label: 'B' }],
  edges: [{ from: 'a', to: 'b' }],
  animate: { preset: 'scene', steps: [{ label: 'uno', actions: [{ do: 'play', motion: 'latido', on: 'b' }] }] },
};
const PAGES: JsonObject = {
  type: 'pages',
  format: 2,
  colors: { marca: '#c33c00' },
  motions: { comun: LATIDO, doble: LATIDO },
  pages: [
    { id: 'uno', name: 'Uno', diagram: { type: 'flow', motions: { doble: { ...LATIDO, durationMs: 900 } }, nodes: [{ id: 'a', motion: 'comun' }], edges: [] } },
    { id: 'dos', name: 'Dos', diagram: { type: 'flow', nodes: [{ id: 'b', motion: 'comun' }], edges: [] } },
  ],
};

function open(doc: JsonObject = FLOW, kind: 'flow' | 'pages' = 'flow', edit?: string): void {
  openPartDoc(doc, kind);
  render(<MotionPanel />);
  if (edit !== undefined) act(() => useMotionPanel.getState().edit({ name: edit, level: 'file' }));
}
const steps = (): number => useDoc.getState().past.length;
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const rows = (list = 'Lista de animaciones'): HTMLElement[] => within(screen.getByRole('list', { name: list })).getAllByRole('listitem');
const names = (list?: string): string[] => rows(list).map((row) => row.querySelector('[data-name]')?.textContent ?? '');
const motion = (name = 'latido'): unknown => getAt(docNow(), `motions.${name}`);
const points = (): HTMLElement[] => within(screen.getByRole('group', { name: 'Puntos de la animación' })).getAllByRole('button');
const sample = (): Element => screen.getByRole('img', { name: /^Muestra de/ });
const commit = async (label: string, text: string): Promise<void> => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  await userEvent.type(field, `${text}{Enter}`);
};

beforeEach(() => {
  useMotionPanel.setState({ open: false, editing: undefined });
  useReady.setState(useReady.getInitialState());
  let held = false;
  Element.prototype.setPointerCapture = vi.fn(() => void (held = true));
  Element.prototype.hasPointerCapture = vi.fn(() => held);
});

describe('the list of animations', () => {
  it('says how long each one is and in how many places it is', () => {
    open();
    expect(names()).toEqual(['latido', 'giro']);
    expect(rows().map((row) => row.querySelector('[data-uses]')?.textContent)).toEqual(['600 ms · 3 puntos · 2 lugares', '1000 ms · 2 puntos · sin uso']);
    expect(screen.getByText('2 animaciones')).toBeTruthy();
  });

  it('plays every sample by itself, and never with reduced motion', () => {
    open();
    const row = button('Cambiar la animación latido');
    const plays = (): string | null | undefined => row.querySelector('svg')?.getAttribute('data-playing');
    expect(plays()).toBe('true');
    expect(row.querySelector('style')?.textContent).toMatch(/fill:#c33c00/i);
    act(() => useUi.setState({ motion: 'reduced' }));
    expect(plays()).toBe('false');
    expect(row.querySelector('style')).toBeNull();
  });

  it('makes one with a name, and opens it', async () => {
    open({ type: 'flow', nodes: [], edges: [] });
    await userEvent.click(screen.getByRole('radio', { name: 'Mías' }));
    await userEvent.click(button('Nueva animación'));
    await userEvent.type(screen.getByLabelText('Nombre de la animación'), 'Mi salto{Enter}');
    expect(motion('mi-salto')).toMatchObject({ durationMs: 600 });
    expect(docNow().format).toBe(2);
    expect(steps()).toBe(1);
    expect(screen.getByLabelText('Nombre de la animación')).toHaveProperty('value', 'mi-salto');
  });

  it('does not take the name of a movement of Oak nor one that is there', async () => {
    open();
    await userEvent.click(button('Nueva animación'));
    const name = screen.getByLabelText('Nombre de la animación');
    for (const taken of ['glow', 'latido']) {
      await userEvent.clear(name);
      await userEvent.type(name, `${taken}{Enter}`);
      expect(screen.getByRole('alert').textContent).toContain(taken);
    }
    expect(steps()).toBe(0);
  });

  it('starts from any of the ready ones, with another name when its own is taken', async () => {
    open();
    for (const { name, about } of EXAMPLES) {
      await userEvent.click(button('Nueva animación'));
      await userEvent.click(button(new RegExp(`^Empezar con ${name}: ${about}`, 'i')));
      await userEvent.click(button('Volver a la lista de animaciones'));
    }
    expect(names()).toEqual(['latido', 'giro', 'latido-2', 'sacudida', 'respiro', 'entrada', 'alarma']);
    expect(motion('alarma')).toEqual(EXAMPLES.at(-1)?.motion);
  });

  it('duplicates one, and the keyboard goes to the copy', async () => {
    open();
    await userEvent.click(button('Duplicar latido'));
    expect(motion('latido-2')).toEqual(LATIDO);
    expect(document.activeElement).toBe(button('Cambiar la animación latido-2'));
    expect(screen.getByRole('status').textContent).toBe('latido-2 es una copia de latido');
    await userEvent.click(button('Duplicar latido-2'));
    expect(names()).toContain('latido-3');
  });

  it('removes one that nobody uses at once, and asks for one in use, saying where', async () => {
    open();
    await userEvent.click(button('Eliminar giro'));
    expect(names()).toEqual(['latido']);
    await userEvent.click(button('Eliminar latido'));
    expect(steps()).toBe(1);
    const ask = screen.getByRole('group', { name: /^latido está en uso en 2 lugares/ });
    expect(ask.textContent).toMatch(/a, .*1/);
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancelar' }));
    expect(document.activeElement).toBe(button('Eliminar latido'));
    await userEvent.click(button('Eliminar latido'));
    await userEvent.click(button('Eliminar y quitarlo de ahí'));
    expect(docNow().motions).toBeUndefined();
    expect(getAt(docNow(), 'nodes.0.motion')).toBeUndefined();
    expect(steps()).toBe(2);
  });

  it('says the level of each one in a file with pages, and puts a new one in the page', async () => {
    open(PAGES, 'pages');
    expect(names('De todas las páginas')).toEqual(['comun', 'doble']);
    expect(names('Solo de esta página')).toEqual(['doble']);
    expect(rows('De todas las páginas')[1]?.textContent).toContain('Esta página tiene el suyo con el mismo nombre');
    await userEvent.click(button('Nueva animación'));
    await userEvent.type(screen.getByLabelText('Nombre de la animación'), 'z{Enter}');
    expect(getAt(currentFileDoc() ?? {}, 'pages.0.diagram.motions')).toHaveProperty('z');
    await userEvent.click(button('Volver a la lista de animaciones'));
    await userEvent.click(within(rows('De todas las páginas')[1] as HTMLElement).getByRole('button', { name: 'Cambiar la animación doble' }));
    await commit('Duración', '1500');
    expect(currentFileDoc()).toMatchObject({ motions: { doble: { durationMs: 1500 } }, pages: [{ diagram: { motions: { doble: { durationMs: 900 } } } }, {}] });
  });

  it('can be looked at but not changed when the file is locked', () => {
    openPartDoc(FLOW, 'flow');
    useDoc.setState({ access: 'view' });
    render(<MotionPanel />);
    expect(names()).toHaveLength(2);
    expect(button('Nueva animación').matches(':disabled')).toBe(true);
    expect(button('Eliminar latido').matches(':disabled')).toBe(true);
  });
});

describe('one animation', () => {
  it('goes back to its row with the keyboard', async () => {
    open();
    await userEvent.click(button('Cambiar la animación giro'));
    expect(document.activeElement).toBe(button('Volver a la lista de animaciones'));
    await userEvent.click(button('Volver a la lista de animaciones'));
    expect(document.activeElement).toBe(button('Cambiar la animación giro'));
  });

  it('changes its name in every place that uses it, and its duration inside the range', async () => {
    open(FLOW, 'flow', 'latido');
    await commit('Nombre de la animación', 'Pulso');
    expect(getAt(docNow(), 'nodes.0.motion')).toBe('pulso');
    expect(getAt(docNow(), 'animate.steps.0.actions.0.motion')).toBe('pulso');
    await commit('Duración', '20');
    expect(motion('pulso')).toMatchObject({ durationMs: 100 });
    expect(screen.getByLabelText('Nombre de la animación')).toHaveProperty('value', 'pulso');
  });

  it('says where it is used', () => {
    open(FLOW, 'flow', 'latido');
    expect(screen.getByRole('heading', { name: 'Se usa en' }).closest('details')?.textContent).toMatch(/a, .*1/);
  });

  it('plays all the time, and stopped it shows the chosen point', async () => {
    useUi.setState({ motion: 'full' });
    open(FLOW, 'flow', 'latido');
    expect(sample().getAttribute('data-playing')).toBe('true');
    await userEvent.click(button('Detener la muestra en el punto elegido'));
    fireEvent.click(points()[1] as HTMLElement);
    expect(sample().getAttribute('data-playing')).toBe('false');
    expect(sample().getAttribute('data-at')).toBe('50');
    expect(sample().querySelector('style')?.textContent).toMatch(/animation-play-state:paused!important;animation-delay:-299\.97ms/);
  });

  it('waits to be played with reduced motion', async () => {
    useUi.setState({ motion: 'reduced' });
    open(FLOW, 'flow', 'latido');
    expect(sample().getAttribute('data-playing')).toBe('false');
    await userEvent.click(button('Reproducir la muestra'));
    expect(sample().getAttribute('data-playing')).toBe('true');
  });

  it('moves a point with the keyboard, also past another one, and the focus goes with it', async () => {
    open(FLOW, 'flow', 'latido');
    const [, middle] = points();
    act(() => middle?.focus());
    await userEvent.keyboard('{Enter}{ArrowRight}');
    expect(motion()).toMatchObject({ frames: [{ at: 0 }, { at: 51 }, { at: 100 }] });
    await userEvent.keyboard('{PageDown}{PageDown}{PageDown}{PageDown}{PageDown}');
    expect(motion()).toMatchObject({ frames: [{ at: 0 }, { at: 1, ease: 'out' }, { at: 100 }] });
    act(() => points()[0]?.focus());
    await userEvent.keyboard('{Enter}{ArrowRight}');
    expect(motion()).toMatchObject({ frames: [{ at: 1, ease: 'out' }, { at: 2 }, { at: 100 }] });
    expect(document.activeElement).toBe(points()[1]);
    expect(points()[1]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('moves a point by dragging in one undo step, and Esc leaves it as it was', () => {
    open(FLOW, 'flow', 'latido');
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 20));
    const [, middle] = points();
    if (!middle) throw new Error('sin punto');
    const drag = (...to: number[]): void => {
      fireEvent.pointerDown(middle, { button: 0, pointerId: 1 });
      for (const clientX of to) fireEvent.pointerMove(middle, { clientX, pointerId: 1 });
    };
    drag(120, 140);
    expect(points()[1]?.getAttribute('aria-label')).toBe('Punto en 70 %');
    expect(steps()).toBe(0);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(middle, { pointerId: 1 });
    expect(points()[1]?.getAttribute('aria-label')).toBe('Punto en 50 %');
    expect(steps()).toBe(0);
    drag(120, 160, 150);
    fireEvent.pointerUp(middle, { pointerId: 1 });
    expect(motion()).toMatchObject({ frames: [{ at: 0 }, { at: 75 }, { at: 100 }] });
    expect(steps()).toBe(1);
  });

  it('puts a point in a moment by its number, and says when there is one there', async () => {
    open(FLOW, 'flow', 'latido');
    await userEvent.click(button('Punto siguiente'));
    expect(screen.getByText('Punto 2 de 3')).toBeTruthy();
    await commit('Momento (%)', '100');
    expect(useUi.getState().toast).toContain('100 %');
    expect(steps()).toBe(0);
    await commit('Momento (%)', '33.5');
    expect(motion()).toMatchObject({ frames: [{ at: 0 }, { at: 33.5 }, { at: 100 }] });
  });

  it('adds a point after the chosen one, and takes it out', async () => {
    open(FLOW, 'flow', 'latido');
    await userEvent.click(button('Agregar un punto'));
    expect(motion()).toMatchObject({ frames: [{ at: 0 }, { at: 25, scale: 1.05, fill: 'marca' }, { at: 50 }, { at: 100 }] });
    expect(screen.getByText('Punto 2 de 4')).toBeTruthy();
    await userEvent.click(button('Quitar este punto'));
    expect(motion()).toEqual(LATIDO);
  });

  it('changes a property of the chosen point, and fixes or frees it there', async () => {
    open(FLOW, 'flow', 'latido');
    await commit('Tamaño', '1.5');
    expect(motion()).toMatchObject({ frames: [{ at: 0, scale: 1.5 }, { scale: 1.1 }, { scale: 1 }] });
    await userEvent.click(button('Quitar Tamaño'));
    expect(getAt(docNow(), 'motions.latido.frames.0')).toEqual({ at: 0 });
    expect(document.activeElement).toBe(button('Fijar Tamaño en este punto'));
    await userEvent.click(button('Fijar Tamaño en este punto'));
    expect(getAt(docNow(), 'motions.latido.frames.0')).toEqual({ at: 0, scale: 1.1 });
  });

  it('can change every property that an animation takes, each one with its control', async () => {
    open({ ...FLOW, motions: { latido: { durationMs: 600, frames: [{ at: 0 }] } } }, 'flow', 'latido');
    expect(screen.getByText(/Aún no cambia nada/)).toBeTruthy();
    for (const _ of FRAME_KEYS) {
      await userEvent.click(button('Cambiar otra cosa'));
      const [next] = screen.getAllByRole('button', { name: /^Cambiar (?!la animación|otra)/ });
      if (!next) throw new Error('sin propiedades');
      await userEvent.click(next);
      expect(document.activeElement?.closest('[data-row]')).not.toBeNull();
    }
    expect(Object.keys(getAt(docNow(), 'motions.latido.frames.0') ?? {}).sort()).toEqual(['at', ...FRAME_KEYS].sort());
    expect(screen.queryByRole('button', { name: 'Cambiar otra cosa' })).toBeNull();
    for (const key of FRAME_KEYS) expect(document.querySelector(`[data-row="${key}"] input`), key).not.toBeNull();
  });

  it('says on which pieces each property works', async () => {
    open(FLOW, 'flow', 'latido');
    await userEvent.click(button('Cambiar otra cosa'));
    expect(within(screen.getByRole('group', { name: 'En cajas' })).getByRole('button', { name: 'Cambiar Borde' })).toBeTruthy();
    expect(within(screen.getByRole('group', { name: 'En cajas, formas libres y conexiones' })).getAllByRole('button')).toHaveLength(2);
  });
});

describe('how a change arrives', () => {
  const handle = (n: number): Element => {
    const found = document.querySelector(`[data-handle="${n}"]`);
    if (!found) throw new Error('sin tirador');
    return found;
  };

  it('is asked for every point but the start', async () => {
    open(FLOW, 'flow', 'latido');
    expect(screen.queryByLabelText('Cómo llega a este punto')).toBeNull();
    await userEvent.click(button('Punto siguiente'));
    await userEvent.selectOptions(screen.getByLabelText('Cómo llega a este punto'), 'back');
    expect(motion()).toMatchObject({ frames: [{}, { ease: 'back' }, {}] });
    await userEvent.selectOptions(screen.getByLabelText('Cómo llega a este punto'), 'smooth');
    expect(getAt(docNow(), 'motions.latido.frames.1.ease')).toBeUndefined();
  });

  it('gets its own curve by dragging a handle, once', async () => {
    open({ ...FLOW, motions: { latido: { durationMs: 600, frames: [{ at: 0, x: 0 }, { at: 100, x: 9, ease: 'linear' }] } } }, 'flow', 'latido');
    await userEvent.click(button('Punto siguiente'));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 120, 210));
    fireEvent.pointerDown(handle(0), { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle(0), { clientX: 60, clientY: 90, pointerId: 1 });
    expect(steps()).toBe(0);
    expect(screen.getByLabelText('Tiempo 1')).toHaveProperty('value', '0.5');
    fireEvent.pointerMove(handle(0), { clientX: 900, clientY: -900, pointerId: 1 });
    fireEvent.pointerUp(handle(0), { pointerId: 1 });
    expect(motion()).toMatchObject({ frames: [{}, { ease: [1, 1.6, 1, 1] }] });
    expect(steps()).toBe(1);
  });

  it('leaves the curve as it was when the drag is cancelled', async () => {
    open(FLOW, 'flow', 'latido');
    await userEvent.click(button('Punto siguiente'));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 120, 210));
    fireEvent.pointerDown(handle(1), { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle(1), { clientX: 60, clientY: 90, pointerId: 1 });
    fireEvent.pointerCancel(handle(1), { pointerId: 1 });
    expect(steps()).toBe(0);
    expect(screen.getByLabelText('Cómo llega a este punto')).toHaveProperty('value', 'out');
  });
});
