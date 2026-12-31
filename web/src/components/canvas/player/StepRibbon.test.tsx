// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { animationTexts } from 'oak-format/engine/i18n/animation.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { drawing } from '../../../drawing/index';
import { useDoc } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { openTab, withSteps } from '../../cases/cases-fixture';
import { docNow } from '../../inspector/parts/test-utils';
import { editPlace } from './edited-case';
import { PickBar } from './PickBar';
import { animateOf } from './step-elements';
import { useTimeline } from './timeline-store';

setupDom();

const STEPS: AnimateStep[] = [
  { ids: ['web'], holdMs: 600 },
  { ids: ['api'], actions: [{ do: 'send', packet: 'pedido', path: ['web', 'api'], overMs: 500 }], holdMs: 1500 },
  { ids: ['web'], actions: [{ do: 'send', packet: 'creado', path: ['api', 'web'], overMs: 500 }], holdMs: 1000 },
];
const raw = (steps: readonly AnimateStep[]): JsonObject[] => structuredClone(steps) as unknown as JsonObject[];
const withCase = (steps: readonly AnimateStep[], expect?: number): JsonObject => ({ ...withSteps([]), animate: { steps: raw(STEPS), loop: false }, scenarios: [{ id: 'buena', title: 'Compra buena', ...(expect ? { expect } : {}), steps: raw(steps) }] });

const steps = (): readonly AnimateStep[] => animateOf({ steps: (docNow().scenarios as JsonObject[])[0]?.steps ?? [] }).steps ?? [];
const undoSteps = (): number => useDoc.getState().past.length;
const ribbon = (): HTMLElement => screen.getByRole('group', { name: 'Pasos en el tiempo' });
const segment = (n: number): HTMLElement => within(ribbon()).getByRole('button', { name: new RegExp(`^Paso ${n}: `) });

async function openCase(own: readonly AnimateStep[], expected?: number): Promise<void> {
  await openTab(withCase(own, expected), 'cases');
  act(() => editPlace({ kind: 'case', id: 'buena' }));
}

beforeEach(() => {
  // The drawing never comes: the instants are set by hand.
  vi.spyOn(drawing, 'sheet').mockReturnValue(new Promise(() => undefined));
  useUi.setState({ viewport: 390, viewportHeight: 844, sheet: 'half', toast: undefined });
  return () => {
    vi.restoreAllMocks();
    useUi.setState({ viewport: 1440, viewportHeight: 900 });
  };
});

describe('the ribbon of the steps on a phone', () => {
  it('has a segment for each step, as wide as its time, with how far its packet goes', async () => {
    await openCase(STEPS);
    const widths = [...ribbon().querySelectorAll<HTMLElement>('[data-segment]')].map(({ style }) => style.width);
    expect(widths).toEqual(['48px', '120px', '80px']);
    expect(segment(1).querySelector('[data-travel]')).toBeNull();
    expect(segment(2).querySelector('[data-travel]')).not.toBeNull();
  });

  it('a press opens the step in the list and selects what it holds', async () => {
    await openCase(STEPS);
    act(() => useUi.getState().setSheet('peek'));
    await userEvent.click(segment(2));
    expect(screen.getByLabelText('Texto del paso 2')).toBeTruthy();
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['api'] });
    expect(useUi.getState().sheet).toBe('half');
  });

  it('its right edge changes the pause by tenths, live, as one undo step; the arrows do the same', async () => {
    await openCase(STEPS);
    Element.prototype.setPointerCapture = vi.fn();
    const track = ribbon().querySelector('[data-track]');
    if (!track) throw new Error('no track');
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 80, 60));
    const edge = (): HTMLElement => within(ribbon()).getByRole('button', { name: new RegExp(`^${animationTexts().timeline.stepEnd(2)}`) });
    fireEvent.pointerDown(edge(), { button: 0, clientX: 100 });
    fireEvent.pointerMove(edge(), { clientX: 121 });
    await waitFor(() => expect(segment(2).getAttribute('aria-label')).toContain('1,8 s'));
    expect(undoSteps()).toBe(0);
    fireEvent.pointerUp(edge(), { clientX: 121 });
    expect(steps()[1]?.holdMs).toBe(1800);
    expect(undoSteps()).toBe(1);
    edge().focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(steps()[1]?.holdMs).toBe(1700);
  });

  it('is not there without steps, and its button asks for more in the drawing', async () => {
    await openCase([]);
    expect(screen.queryByRole('group', { name: 'Pasos en el tiempo' })).toBeNull();
    act(() => editPlace(undefined));
    await openCase(STEPS);
    await userEvent.click(within(ribbon()).getByRole('button', { name: 'Agregar pasos' }));
    expect(useTimeline.getState().pick).toEqual({ want: 'steps' });
  });
});

describe('the names of the steps', () => {
  const send = STEPS[1]?.actions ?? [];
  const list = (): HTMLElement => screen.getByRole('list', { name: 'Pasos' });

  it('a step that only sends a packet says where it goes, and one that comes back, from where', async () => {
    await openCase([{ actions: [...send] }, { actions: [{ do: 'send', packet: 'pedido', path: ['web', 'api', 'web'] }] }, { label: 'Con texto', actions: [...send] }, { actions: [{ do: 'send', packet: 'pedido', path: ['web', 'nada'] }] }]);
    expect(within(list()).getAllByRole('button', { name: /^Paso \d: / }).map((el) => el.getAttribute('aria-label'))).toEqual(['Paso 1: Tienda → API', 'Paso 2: Tienda → API', 'Paso 3: Con texto', 'Paso 4: Tienda → nada (no existe)']);
    expect(segment(1).getAttribute('aria-label')).toMatch(/^Paso 1: Tienda → API, /);
  });

  it('a step that changes a datum says from what and to what', async () => {
    const value = (to: number) => ({ do: 'value', data: 'stock', to }) as const;
    const own = withCase([{ ids: ['web'], actions: [value(2)] }, { actions: [value(1)] }]);
    await openTab({ ...own, scenarios: (own.scenarios as JsonObject[]).map((one) => ({ ...one, data: { stock: 3 } })) }, 'cases');
    act(() => editPlace({ kind: 'case', id: 'buena' }));
    expect(within(list()).getByRole('button', { name: /^Paso 1: / }).textContent).toContain('stock: 3 a 2 · 1 acción');
    expect(within(list()).getByRole('button', { name: /^Paso 2: / }).textContent).toContain('stock: 2 a 1');
  });
});

describe('Escape goes back one level', () => {
  const opened = (n: number): string | null => within(screen.getByRole('list', { name: 'Pasos' })).getByRole('button', { name: new RegExp(`^Paso ${n}: `) }).getAttribute('aria-expanded');

  it('from a field to its action, then to its step, and then to the list', async () => {
    const user = userEvent.setup();
    await openCase(STEPS);
    const step = within(screen.getByRole('list', { name: 'Pasos' })).getByRole('button', { name: /^Paso 2: / });
    await user.click(step);
    const action = screen.getByRole('button', { name: /^Enviar:/ });
    await user.click(action);
    const field = screen.getByLabelText('Espera (s)');
    await user.type(field, '4');
    await user.keyboard('{Escape}');
    expect(undoSteps()).toBe(0);
    expect(document.activeElement).toBe(action);
    expect(action.getAttribute('aria-expanded')).toBe('true');
    await user.keyboard('{Escape}');
    expect(action.getAttribute('aria-expanded')).toBe('false');
    expect(opened(2)).toBe('true');
    await user.keyboard('{Escape}');
    expect(opened(2)).toBe('false');
    expect(document.activeElement).toBe(step);
  });

  it('closes the step that its segment opened', async () => {
    await openCase(STEPS);
    await userEvent.click(segment(2));
    expect(document.activeElement).toBe(segment(2));
    await userEvent.keyboard('{Escape}');
    expect(opened(2)).toBe('false');
    expect(document.activeElement).toBe(segment(2));
  });

  it('from the name of a case to the button that goes back, and the name stays as it was', async () => {
    await openCase(STEPS);
    const heard: boolean[] = [];
    const hear = (e: KeyboardEvent): number => heard.push(e.defaultPrevented);
    document.addEventListener('keydown', hear);
    await userEvent.type(screen.getByLabelText('Nombre'), 'x{Escape}');
    document.removeEventListener('keydown', hear);
    expect(heard.at(-1)).toBe(true);
    expect((docNow().scenarios as JsonObject[])[0]?.title).toBe('Compra buena');
  });
});

describe('playing the steps in the drawing of a phone', () => {
  it('leaves the head of the sheet, lights the step, and says at the end what came back', async () => {
    await openCase(STEPS, 201);
    await userEvent.click(screen.getByRole('button', { name: 'Ver este caso' }));
    expect(useUi.getState().sheet).toBe('peek');
    act(() => useTimeline.setState({ atMs: 700 }));
    expect(segment(2).dataset.lit).toBe('true');
    expect(segment(1).dataset.lit).toBeUndefined();
    act(() => useTimeline.setState({ atMs: 3100, playing: false }));
    expect(useUi.getState()).toMatchObject({ sheet: 'half', toast: 'Salió 201, como esperabas', toastTone: 'good' });
    expect(useTimeline.getState().atMs).toBeUndefined();
  });

  it('gives the sheet its height back on pause, and stays at that instant', async () => {
    await openCase(STEPS, 201);
    act(() => useUi.getState().setSheet('tall'));
    await userEvent.click(screen.getByRole('button', { name: 'Ver este caso' }));
    act(() => useTimeline.setState({ atMs: 700 }));
    await userEvent.click(screen.getByRole('button', { name: 'Pausar' }));
    expect(useUi.getState().sheet).toBe('tall');
    expect(useTimeline.getState()).toMatchObject({ playing: false, atMs: 700 });
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('says when another answer comes back, or nothing', async () => {
    const end = (): void => {
      act(() => useTimeline.getState().play(0));
      act(() => useTimeline.setState({ atMs: 3100, playing: false }));
    };
    await openCase(STEPS, 500);
    end();
    expect(useUi.getState()).toMatchObject({ toast: 'Salió 201 y esperabas 500', toastTone: 'bad' });
    act(() => editPlace(undefined));
    await openCase([{ ids: ['web'], holdMs: 3100 }], 201);
    end();
    expect(useUi.getState()).toMatchObject({ toast: 'No volvió nada y esperabas 201', toastTone: 'bad' });
  });
});

describe('pressing the boxes in order', () => {
  const press = (id: string): void => act(() => useSelection.getState().select({ kind: 'node', ids: [id] }));

  it('each press is a step and an undo step; together go in the same one', async () => {
    await openCase([]);
    render(<PickBar />);
    act(() => useTimeline.getState().ask({ want: 'steps' }));
    const bar = screen.getByRole('region', { name: 'Toca las cajas en orden' });
    expect(within(bar).getByRole('status').textContent).toContain('Cada toque es un paso');
    press('web');
    press('api');
    expect(within(bar).getByRole('status').textContent).toContain('2 pasos');
    expect(steps()).toEqual([
      { ids: ['web'], holdMs: 600 },
      { ids: ['api'], actions: [{ do: 'send', packet: 'pedido', path: ['web', 'api'] }], holdMs: 1500 },
    ]);
    expect(undoSteps()).toBe(2);
    await userEvent.click(within(bar).getByRole('button', { name: 'Juntas' }));
    press('db');
    expect(steps()).toHaveLength(2);
    expect(steps()[1]?.ids).toEqual(['api', 'db']);
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region', { name: 'Toca las cajas en orden' })).toBeNull();
    expect(steps()).toHaveLength(2);
  });

  it('who does not touch the drawing picks from a list', async () => {
    await openCase([]);
    render(<PickBar />);
    act(() => useTimeline.getState().ask({ want: 'steps' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'O elige de la lista…' }), 'Tienda · web');
    expect(steps()).toEqual([{ ids: ['web'], holdMs: 600 }]);
    await userEvent.click(screen.getByRole('button', { name: 'Listo' }));
    expect(useTimeline.getState().pick).toBeUndefined();
  });
});
