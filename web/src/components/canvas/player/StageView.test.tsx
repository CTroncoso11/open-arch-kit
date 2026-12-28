// @vitest-environment jsdom
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { parseDiagram, renderDiagram } from 'oak-format/engine/render/index.js';
import { formatOf } from '../../../spec/codec';
import { useDoc } from '../../../store/doc';
import { useWorkspace } from '../../../store/workspace';
import { liveFile, setupDom } from '../../../test/setup-dom';
import { ActionsProvider } from '../../shell/actions/catalog';
import { PlayerDock } from './PlayerDock';
import { PlayerStage } from './PlayerStage';
import { usePlayer } from './store';

interface SheetRequest {
  file: string;
  text: string;
  format: string;
}
const sheetMock = vi.hoisted(() => vi.fn<(request: SheetRequest) => Promise<{ kind: 'sheet'; html: string; svg: string; name: string; loopMs: number }>>());
vi.mock('../../../drawing/index', () => ({ drawing: { preview: vi.fn(), convert: vi.fn(), sheet: sheetMock, start: vi.fn() } }));
const exportMock = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('../../../export/actions', async (original) => ({ ...(await original<typeof import('../../../export/actions')>()), downloadExport: exportMock }));

setupDom();
configure({ asyncUtilTimeout: 8000 });

const send = (packet: string, ...path: string[]): JsonObject => ({ do: 'send', packet, path, overMs: 100 });
const DOC: JsonObject = {
  type: 'architecture',
  format: 3,
  packets: { va: { label: 'Va' }, ok: { label: '201' } },
  nodes: [{ id: 'a', title: 'Ana' }, { id: 'b', title: 'Bea' }],
  edges: [{ from: 'a', to: 'b' }],
  taps: [{ on: 'a', actions: [{ do: 'write', on: 'b', part: 'title', text: 'Tocada', overMs: 50 }] }],
  scenarios: [
    { id: 'bien', title: 'Todo bien', expect: 201, data: { clave: 'abc', stock: 3 }, steps: [{ actions: [send('va', 'a', 'b')] }, { actions: [send('ok', 'b', 'a')] }] },
    { id: 'mal', title: 'Todo mal', expect: 500, steps: [{ actions: [send('va', 'a', 'b')] }, { actions: [send('ok', 'b', 'a')] }] },
  ],
};

const load = (doc: JsonObject): void => {
  const text = JSON.stringify(doc);
  useWorkspace.setState({ files: [liveFile('plano.json', 'architecture', formatOf('plano.json'))], current: 'plano.json' });
  useDoc.setState({ file: 'plano.json', text, saved: text, saveState: 'saved', page: undefined });
};
const Player = () => {
  const isPlaying = usePlayer((s) => s.preset !== undefined);
  return (
    <ActionsProvider>
      <PlayerStage />
      {isPlaying && <PlayerDock />}
    </ActionsProvider>
  );
};
const stage = () => within(screen.getByRole('region', { name: 'Reproductor' }));
const drawing = (): ShadowRoot => {
  const host = [...document.querySelectorAll('[data-player=stage] div')].find((el) => el.shadowRoot);
  if (!host?.shadowRoot) throw new Error('no stage');
  return host.shadowRoot;
};
const piece = async (id: string): Promise<Element> =>
  waitFor(() => {
    const found = drawing().querySelector(`[data-oak-tap="${id}"]`);
    if (!found) throw new Error(`no ${id}`);
    return found;
  });

describe('a diagram that a person can touch', { timeout: 20_000 }, () => {
  beforeEach(() => {
    usePlayer.getState().close();
    exportMock.mockClear();
    sheetMock.mockReset();
    sheetMock.mockImplementation(async ({ text }) => ({ kind: 'sheet', html: '', svg: (await renderDiagram(parseDiagram(JSON.parse(text)))).svg, name: 'plano', loopMs: 0 }));
    load(DOC);
  });

  it('opens still, and its button is there only when there is something to touch', async () => {
    const user = userEvent.setup();
    act(() => usePlayer.getState().play('walkthrough'));
    render(<Player />);
    await user.click(await screen.findByRole('button', { name: 'Probar tocando' }));
    const button = await piece('a');
    expect([button.getAttribute('role'), button.getAttribute('aria-label')]).toEqual(['button', 'Ana: tócalo para ver qué pasa']);
    expect(stage().getByRole('status').textContent).toBe('Toca un elemento marcado para ver qué pasa');
    expect(usePlayer.getState().playback).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Probar tocando' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Escena' }).getAttribute('aria-pressed')).toBe('false');
    act(() => usePlayer.getState().close());

    const { taps: _taps, scenarios: _scenarios, ...plain } = DOC;
    act(() => load(plain));
    act(() => usePlayer.getState().play('walkthrough'));
    expect(screen.queryByRole('button', { name: 'Probar tocando' })).toBeNull();
  });

  it('plays the first case that is asked for, and another one while it plays', async () => {
    act(() => usePlayer.getState().tryOut({ caseId: 'bien' }));
    render(<Player />);
    await waitFor(() => expect(stage().getByRole('button', { name: 'Todo bien' }).getAttribute('aria-pressed')).toBe('true'));
    act(() => usePlayer.getState().tryOut({ caseId: 'mal' }));
    await waitFor(() => expect(stage().getByRole('button', { name: 'Todo mal' }).getAttribute('aria-pressed')).toBe('true'));
  });

  it('does what a touch does without the touch, and says what is on screen', async () => {
    act(() => usePlayer.getState().tryOut({ tap: 'a' }));
    render(<Player />);
    await waitFor(() => expect(usePlayer.getState().played).toMatchObject({ isOwn: false, showing: { kind: 'tap', id: 'a' } }));
    act(() => usePlayer.getState().tryOut({ caseId: 'mal', from: 1 }));
    await waitFor(() => expect(usePlayer.getState().played?.showing).toEqual({ kind: 'case', id: 'mal' }));
    expect(usePlayer.getState().playback?.now).toBeGreaterThanOrEqual(100);
  });

  it('plays one animation of the file by itself, and goes back to the whole one', async () => {
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: () => 'blob:oak-player' });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: () => undefined });
    load({ ...DOC, motions: { late: { durationMs: 400, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.2 }] } }, nodes: [{ id: 'a', title: 'Ana' }, { id: 'b', title: 'Bea', motion: 'late' }] });
    act(() => usePlayer.getState().playMotion('late'));
    render(<Player />);
    await screen.findByTitle('Reproducción: Escena');
    expect(JSON.parse(sheetMock.mock.calls[0]?.[0].text ?? '')).toMatchObject({ animate: { loop: false, steps: [{ actions: [{ do: 'play', motion: 'late', on: 'b', times: 3 }] }] }, nodes: [{ id: 'a' }, { id: 'b', motion: 'none' }] });
    act(() => usePlayer.getState().tryOut());
    await piece('a');
    expect(screen.queryByTitle('Reproducción: Escena')).toBeNull();
  });

  it('has a card that folds, and nothing to fold when there is nothing to choose', async () => {
    const user = userEvent.setup();
    act(() => usePlayer.getState().tryOut());
    render(<Player />);
    await piece('a');
    await user.click(stage().getByRole('button', { name: 'Ocultar las opciones' }));
    expect(stage().queryByRole('button', { name: 'Correr todos' })).toBeNull();
    expect(stage().getByRole('status')).toBeTruthy();
    await user.click(stage().getByRole('button', { name: 'Mostrar las opciones' }));
    expect(stage().getByRole('button', { name: 'Correr todos' })).toBeTruthy();
    act(() => usePlayer.getState().close());

    const { scenarios: _scenarios, ...plain } = DOC;
    act(() => load(plain));
    act(() => usePlayer.getState().tryOut());
    await piece('a');
    expect(stage().getByRole('status')).toBeTruthy();
    expect(stage().queryByRole('button', { name: /las opciones/ })).toBeNull();
  });

  it('answers to a key once, also while it is held down', async () => {
    act(() => usePlayer.getState().tryOut());
    render(<Player />);
    fireEvent.keyDown(await piece('a'), { key: 'Enter' });
    fireEvent.keyDown(await piece('a'), { key: 'Enter', repeat: true });
    await waitFor(() => expect(drawing().textContent).toContain('Tocada'));
    expect(stage().getByRole('status').textContent).toBe('Ana');
  });

  it('swallows the click that comes after a finger, and lets that of a screen reader in', async () => {
    act(() => usePlayer.getState().tryOut());
    render(<Player />);
    const seen: unknown[] = [];
    const stop = usePlayer.subscribe((s) => s.playback && seen.push(s.playback));
    const target = await piece('a');
    fireEvent.pointerDown(target, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(document, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.click(await piece('a'));
    await waitFor(() => expect(usePlayer.getState().playback?.playing).toBe(false));
    expect(new Set(seen).size).toBe(1);
    fireEvent.click(await piece('a'));
    await waitFor(() => expect(new Set(seen).size).toBe(2));
    fireEvent.pointerDown(await piece('a'), { button: 0, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(document, { button: 0, clientX: 5, clientY: 80 });
    expect(new Set(seen).size).toBe(2);
    stop();
  });

  it('plays all its cases and marks each one', async () => {
    const user = userEvent.setup();
    act(() => usePlayer.getState().tryOut());
    render(<Player />);
    await piece('a');
    await user.click(stage().getByRole('button', { name: 'Correr todos' }));
    await waitFor(() => expect(stage().getByRole('status').textContent).toBe('No es lo esperado: respondió 201 y se esperaba 500 · 1 de 2 como se esperaba'), { timeout: 15_000 });
    expect(stage().getByRole('button', { name: 'Todo bien. Como se esperaba' })).toBeTruthy();
    expect(stage().getByRole('button', { name: 'Todo mal. No es lo esperado' }).getAttribute('aria-pressed')).toBe('true');
    expect(stage().getByRole('option', { name: 'Todo bien (Como se esperaba)' })).toBeTruthy();
    await user.click(stage().getByRole('button', { name: 'Volver al comienzo' }));
    expect(stage().getByRole('status').textContent).toBe('Toca un elemento marcado para ver qué pasa');
  });

  it('hides a private value of a case until somebody asks, and exports the case on screen', async () => {
    const user = userEvent.setup();
    act(() => usePlayer.getState().tryOut());
    render(<Player />);
    await piece('a');
    await user.click(stage().getByRole('button', { name: 'Todo bien' }));
    expect(screen.queryByText('clave: abc')).toBeNull();
    await user.click(stage().getByRole('button', { name: 'Mostrar clave' }));
    expect(screen.getByText('clave: abc')).toBeTruthy();
    await user.click(stage().getByRole('button', { name: 'Exportar' }));
    expect(exportMock).toHaveBeenCalledWith(expect.objectContaining({ format: 'gif' }), undefined, { scenario: 'bien' });
  });

  it('asks for the drawing of the hour that is chosen', async () => {
    load({
      type: 'flow',
      format: 3,
      datasets: { t: { columns: [{ name: 'id', type: 'number' }, { name: 'que', type: 'text' }, { name: 'ms', type: 'number' }, { name: 'hora', type: 'number' }], rows: [[1, 'a', 10, 9], [2, 'a', 70, 18]] } },
      heat: { metric: 'ms', data: 't', on: 'que', time: 'hora' },
      nodes: [{ id: 'a', label: 'Api' }, { id: 'b', label: 'Base' }],
      edges: [{ from: 'a', to: 'b' }],
    });
    act(() => usePlayer.getState().tryOut());
    render(<Player />);
    await waitFor(() => expect(drawing().textContent).toContain('ms: 70'));
    fireEvent.change(stage().getByRole('slider', { name: 'Momento (hora)' }), { target: { value: '0' } });
    await waitFor(() => expect(drawing().textContent).toContain('ms: 10'));
    expect(sheetMock).toHaveBeenCalledTimes(2);
  });
});
