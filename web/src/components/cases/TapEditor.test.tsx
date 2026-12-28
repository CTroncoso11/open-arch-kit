// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { setComparing } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { editTap } from '../canvas/player/edited-case';
import { PickBar } from '../canvas/player/PickBar';
import { Timeline } from '../canvas/player/Timeline';
import { useTimeline } from '../canvas/player/timeline-store';
import { docNow } from '../inspector/parts/test-utils';
import { openTab, STEPS, undo, undoSteps, withSteps } from './cases-fixture';

setupDom();

const SEND: JsonObject = { do: 'send', packet: 'pedido', path: ['web', 'api'] };
const HIDE: JsonObject = { do: 'hide', on: ['db'] };
const DOC: JsonObject = { ...withSteps(STEPS), taps: [{ on: 'web', hint: 'hand', actions: [SEND, HIDE] }, { on: 'db', actions: [HIDE] }] };
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const taps = (): JsonObject[] => (docNow().taps ?? []) as JsonObject[];
const openWeb = (user: ReturnType<typeof userEvent.setup>): Promise<void> => user.click(button('Editar lo que pasa al tocar Tienda'));

describe('TapEditor', () => {
  it('opens a tap from the list and goes back', async () => {
    const user = userEvent.setup();
    await openTab(DOC, 'cases');
    expect(within(screen.getByRole('list', { name: 'Piezas que se tocan' })).getAllByRole('button')).toHaveLength(2);
    await openWeb(user);
    expect(screen.getByRole('heading', { name: 'Al tocar Tienda' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Acciones al tocar' })).toBeTruthy();
    await user.click(button('Volver a los casos'));
    expect(screen.getByRole('list', { name: 'Piezas que se tocan' })).toBeTruthy();
  });

  it('edits, moves and takes off actions of the tap only, one undo step each', async () => {
    const user = userEvent.setup();
    await openTab(DOC, 'cases');
    await openWeb(user);
    await user.click(button(/Ocultar.*Base/));
    await user.click(button('Subir la acción'));
    expect(taps()[0]).toMatchObject({ on: 'web', hint: 'hand', actions: [{ do: 'hide' }, { do: 'send' }] });
    expect(undoSteps()).toBe(1);
    expect(screen.getByText('La acción ahora es la 1.')).toBeTruthy();
    undo();
    expect(taps()[0]?.actions).toEqual([SEND, HIDE]);
    expect(docNow().animate).toEqual({ steps: STEPS });
    expect(taps()[1]?.actions).toEqual([HIDE]);
  });

  it('adds an action with the piece that is touched on the drawing', async () => {
    const user = userEvent.setup();
    await openTab(DOC, 'cases');
    act(() => editTap('db'));
    render(<PickBar />);
    await user.click(within(screen.getByRole('group', { name: 'Agregar una acción' })).getByRole('button', { name: /mostrar/i }));
    act(() => useSelection.getState().select({ kind: 'node', ids: ['api'] }));
    await user.click(button('Listo'));
    expect(taps()[1]?.actions).toMatchObject([{ do: 'hide' }, { do: 'show', on: ['api'] }]);
    expect(useTimeline.getState().chosen).toEqual({ step: 0, path: [1] });
  });

  it('shows its own timeline, whose only step has no length to change', async () => {
    await openTab(DOC, 'cases');
    act(() => editTap('web'));
    render(<Timeline />);
    expect(screen.getByTitle('Al tocar')).toBeTruthy();
    expect(document.querySelectorAll('[data-row]')).toHaveLength(2);
    expect(document.querySelector('[data-step] button')).toBeNull();
  });

  it('is only read when the file cannot be changed', async () => {
    const user = userEvent.setup();
    await openTab(DOC, 'cases');
    act(() => setComparing(true));
    await openWeb(user);
    expect(screen.queryByRole('group', { name: 'Agregar una acción' })).toBeNull();
    act(() => setComparing(false));
  });
});
