// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { drawing } from '../../drawing/index';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { PickBar } from '../canvas/player/PickBar';
import { useTimeline } from '../canvas/player/timeline-store';
import { docNow } from '../inspector/parts/test-utils';
import { ARCH, openTab, undo, undoSteps } from './cases-fixture';
import { widthMs } from './trace-bars';
import { useTraceRun } from './trace-play-run';
import { connectionsIn } from './trace-tree';

vi.mock('./trace-tree', { spy: true });
setupDom();

const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const traces = (): JsonObject[] => (docNow().traces ?? []) as JsonObject[];
const edge = (index: number): void => act(() => useSelection.getState().select({ kind: 'edge', index }));
const box = (id: string): void => act(() => useSelection.getState().select({ kind: 'node', ids: [id] }));
const ms = (at: number): unknown => (docNow().edges as JsonObject[])[at]?.latencyMs;
const WEB = { from: 'web', to: 'api' };
const DB = { from: 'api', to: 'db' };
const ONE: JsonObject = { ...ARCH, traces: [{ title: 'Inicio', limitMs: 100, calls: [{ ...WEB, calls: [DB] }] }] };

const list = (): HTMLElement => screen.getByRole('combobox', { name: 'Elegir de una lista' });
const labels = (): [string | null, boolean][] => [...document.querySelectorAll('.oak-ov .ov-times > g')].map((g) => [g.textContent, g.hasAttribute('data-decides')]);
const bar = (key: string): CSSStyleDeclaration | undefined => document.querySelector<HTMLElement>(`[data-bar="${key}"]`)?.style;
const end = (name: string): HTMLElement => screen.getByRole('slider', { name: `Tiempo de ${name}` });

describe('TracesTab', () => {
  it('builds a trace by touching connections or boxes, after and at the same time', async () => {
    const user = userEvent.setup();
    await openTab(ARCH, 'times');
    render(<PickBar />);
    await user.click(button('Nueva medición'));
    expect(useUi.getState().picking).toBe(true);
    edge(0);
    expect(traces()).toEqual([{ title: 'Medición 1', calls: [WEB] }]);
    expect(undoSteps()).toBe(1);
    box('api');
    box('db');
    expect(traces()[0]?.calls).toEqual([{ ...WEB, calls: [DB] }]);
    expect(screen.getByRole('region', { name: 'Elegir las llamadas en el dibujo' }).textContent).toContain('2 llamadas. Después de API a Base');
    await user.click(button('A la vez'));
    edge(1);
    expect(traces()[0]?.calls).toEqual([{ ...WEB, calls: [DB, DB] }]);
    await user.keyboard('{Escape}');
    expect(useTimeline.getState().pick).toBeUndefined();
    expect(useUi.getState().picking).toBe(false);
  });

  it('the list says the total and the margin in words', async () => {
    await openTab({ ...ONE, traces: [{ title: 'Inicio', limitMs: 100, calls: [{ ...WEB, calls: [DB] }] }, { title: 'Libre', calls: [WEB] }, { title: 'Justa', limitMs: 20, calls: [WEB] }] }, 'times');
    expect(screen.getByRole('list', { name: 'Lista de mediciones' }).textContent).toBe('Inicio120 msse pasa por 20 msLibre20 msJusta20 msjusto en el límite');
  });

  it('a call opens in its place, and its time moves the bars, the total and the drawing', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    expect(screen.getByRole('status').textContent).toBe('120 msse pasa por 20 ms');
    expect(labels()).toEqual([
      ['20 ms', true],
      ['100 ms', true],
    ]);
    await user.click(button('API a Base, 100 ms'));
    await user.click(button('Menos tiempo para API a Base'));
    expect(ms(1)).toBe(95);
    expect(undoSteps()).toBe(1);
    expect(screen.getByRole('status').textContent).toBe('115 msse pasa por 15 ms');
    expect(parseFloat(bar('0.0')?.left ?? '')).toBeCloseTo(parseFloat(bar('0')?.width ?? ''));
  });

  it('a row says who is called first, and who calls under it', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    expect(button('API a Base, 100 ms').textContent).toBe('Basedesde API');
  });

  it('Escape goes back one level: the field, the call, the trace', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    await user.click(button('API a Base, 100 ms'));
    await user.click(button('Menos tiempo para API a Base'));
    screen.getByRole('textbox', { name: 'Nombre' }).focus();
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).toBe(false);
    expect(button('API a Base, 95 ms').getAttribute('aria-expanded')).toBe('true');
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).toBe(false);
    expect(document.activeElement).toBe(button('API a Base, 95 ms'));
    expect(button('API a Base, 95 ms').getAttribute('aria-expanded')).toBe('false');
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).toBe(false);
    expect(document.activeElement).toBe(button('Editar Inicio'));
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).toBe(true);
  });

  it('the end of a bar is pulled: the numbers follow, the scale stays, and it is one step to undo', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    const first = bar('0')?.width;
    const pixel = widthMs(120, 100);
    fireEvent.pointerDown(end('API a Base'), { button: 0, clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 100 - 20 / pixel });
    fireEvent.pointerMove(window, { clientX: 100 - 41 / pixel });
    expect(ms(1)).toBe(100);
    expect(screen.getByRole('status').textContent).toBe('80 msquedan 20 ms');
    expect(bar('0')?.width).toBe(first);
    fireEvent.pointerUp(window, { clientX: 100 - 41 / pixel });
    expect(ms(1)).toBe(60);
    expect(undoSteps()).toBe(1);
    fireEvent.pointerDown(end('API a Base'), { button: 0, clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 130 });
    await user.keyboard('{Escape}');
    fireEvent.pointerUp(window, { clientX: 130 });
    expect([ms(1), undoSteps()]).toEqual([60, 1]);
  });

  it('a pulled end writes on its own connection, wherever others left it, or nowhere when it is gone', async () => {
    const user = userEvent.setup();
    const change = (edges: (now: JsonObject[]) => JsonObject[]): void => {
      const doc = docNow();
      act(() => useDoc.getState().setText(JSON.stringify({ ...doc, edges: edges(doc.edges as JsonObject[]) })));
    };
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    const pixel = widthMs(120, 100);
    fireEvent.pointerDown(end('API a Base'), { button: 0, clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 100 - 41 / pixel });
    change((now) => [{ from: 'db', to: 'web', latencyMs: 7 }, ...now]);
    expect(screen.getByRole('status').textContent).toBe('80 msquedan 20 ms');
    fireEvent.pointerUp(window, { clientX: 100 - 41 / pixel });
    expect([ms(0), ms(1), ms(2)]).toEqual([7, 20, 60]);
    fireEvent.pointerDown(end('API a Base'), { button: 0, clientX: 100 });
    fireEvent.pointerMove(window, { clientX: 130 });
    change((now) => now.slice(0, 2));
    fireEvent.pointerUp(window, { clientX: 130 });
    expect([ms(0), ms(1), ms(2)]).toEqual([7, 20, undefined]);
  });

  it('reads the connections once for each document, not for each move', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    fireEvent.pointerDown(end('API a Base'), { button: 0, clientX: 100 });
    vi.mocked(connectionsIn).mockClear();
    for (let x = 90; x > 60; x -= 5) fireEvent.pointerMove(window, { clientX: x });
    expect(connectionsIn).not.toHaveBeenCalled();
    fireEvent.pointerUp(window, { clientX: 65 });
    expect(ms(1)).not.toBe(100);
  });

  it('the keyboard moves the end of a bar too', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    end('Tienda a API').focus();
    await user.keyboard('{ArrowRight}');
    expect(ms(0)).toBe(25);
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(ms(0)).toBe(15);
  });

  it('a connection without a time says it and takes one', async () => {
    const user = userEvent.setup();
    await openTab({ ...ONE, edges: [WEB, { ...DB, latencyMs: 100 }] }, 'times');
    await user.click(button('Editar Inicio'));
    expect(screen.getByText(/^Falta el tiempo de una conexión/)).toBeTruthy();
    await user.click(button('Tienda a API, sin tiempo'));
    await user.click(button('Más tiempo para Tienda a API'));
    expect(ms(0)).toBe(5);
    expect(screen.queryByText(/^Falta el tiempo/)).toBeNull();
  });

  it('the limit goes up and down by 10, and can be taken away and given again', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    await user.click(button('Subir el límite'));
    expect(traces()[0]?.limitMs).toBe(110);
    await user.click(button('Quitar el límite'));
    expect(traces()[0]).not.toHaveProperty('limitMs');
    // Its place stays, so + does not move when the limit comes back.
    const kept = screen.getByRole('button', { name: 'Quitar el límite', hidden: true });
    expect([kept.hasAttribute('disabled'), kept.classList.contains('invisible')]).toEqual([true, true]);
    expect(document.querySelector('[data-limit]')).toBeNull();
    await user.click(button('Subir el límite'));
    expect(traces()[0]?.limitMs).toBe(130);
  });

  it('changes when a call starts and takes it out, without the drawing', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Editar Inicio'));
    await user.click(button('API a Base, 100 ms'));
    const starts = (): HTMLElement => screen.getByRole('combobox', { name: 'Empieza: API a Base' });
    await user.selectOptions(starts(), 'Al principio');
    expect(traces()[0]?.calls).toEqual([WEB, DB]);
    await user.selectOptions(starts(), 'Después de Tienda a API');
    expect(traces()[0]?.calls).toEqual([{ ...WEB, calls: [DB] }]);
    await user.click(button('Quitar API a Base'));
    expect(traces()[0]?.calls).toEqual([WEB]);
  });

  it('the list of the connections does it all without the drawing', async () => {
    const user = userEvent.setup();
    await openTab(ARCH, 'times');
    render(<PickBar />);
    await user.click(button('Nueva medición'));
    await user.selectOptions(list(), 'Tienda a API');
    await user.selectOptions(list(), 'API a Base');
    expect(traces()).toEqual([{ title: 'Medición 1', calls: [{ ...WEB, calls: [DB] }] }]);
    await user.click(button('Listo'));
    expect(useUi.getState().picking).toBe(false);
  });

  it('with reduced motion the play only says how it ends', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    useUi.setState({ motion: 'reduced' });
    await user.click(button('Editar Inicio'));
    await user.click(button('Ver las llamadas'));
    expect(useTraceRun.getState().isOn).toBe(false);
    expect(useUi.getState()).toMatchObject({ toast: '120 ms, se pasa por 20 ms', toastTone: 'bad' });
  });

  it('while it plays the button stops it, and so does a change', async () => {
    const user = userEvent.setup();
    vi.spyOn(drawing, 'sheet').mockReturnValue(new Promise(() => undefined));
    await openTab(ONE, 'times');
    useUi.setState({ motion: 'full' });
    await user.click(button('Editar Inicio'));
    await user.click(button('Ver las llamadas'));
    expect(useTraceRun.getState().isOn).toBe(true);
    await user.click(button('Parar'));
    expect(useTraceRun.getState().isOn).toBe(false);
    await user.click(button('Ver las llamadas'));
    await user.click(button('Subir el límite'));
    expect(useTraceRun.getState().isOn).toBe(false);
    expect(document.querySelector('[data-cursor]')).toBeNull();
  });

  it('deletes a trace, and undo brings it back', async () => {
    const user = userEvent.setup();
    await openTab(ONE, 'times');
    await user.click(button('Borrar Inicio'));
    expect(traces()).toEqual([]);
    undo();
    expect(traces()).toHaveLength(1);
  });
});
