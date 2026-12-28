// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useMotionPanel } from '../motion/store';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { editedPlace } from '../canvas/player/edited-case';
import { docNow } from '../inspector/parts/test-utils';
import { READY_ITEMS } from '../ready/pieces';
import { useReady } from '../ready/store';
import { ARCH, ARCH_SVG, openTab, STEPS, undo, undoSteps, withSteps } from './cases-fixture';

setupDom();

const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const list = (): HTMLElement | null => screen.queryByRole('list', { name: 'Casos listos' });

async function open(doc: JsonObject): Promise<void> {
  await openTab(doc, 'cases', ARCH_SVG);
  await userEvent.click(button('Casos listos'));
}

describe('the ready cases', () => {
  it('are the six technical cases, and go back to the list with the keyboard on their button', async () => {
    await open(withSteps(STEPS));
    expect(within(list() ?? document.body).getAllByRole('button').map((el) => el.textContent)).toEqual(READY_ITEMS.case.map(({ name, about }) => `${name}${about}`));
    expect(READY_ITEMS.case).toHaveLength(6);
    expect(screen.getByText('Elige uno y sale armado')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Qué se edita' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Caso nuevo' })).toBeNull();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(button('Casos listos'));
    expect(screen.getByRole('tablist', { name: 'Qué se edita' })).toBeTruthy();
  });

  it('add a case with its lines and open it, in one undo step that leaves nothing open', async () => {
    const before: JsonObject = { ...withSteps(STEPS), edges: [{ from: 'web', to: 'api' }] };
    await open(before);
    await userEvent.click(button(/^Reintentos/));
    expect(docNow().scenarios).toMatchObject([{ id: 'reintentos', title: 'Reintentos' }]);
    expect(docNow().animate).toEqual(before.animate);
    expect(editedPlace()).toEqual({ kind: 'case', id: 'reintentos' });
    expect(screen.getByLabelText('Nombre')).toHaveProperty('value', 'Reintentos');
    expect(docNow().edges).toHaveLength(2);
    expect(useUi.getState().toast).toBe('Reintentos: agregado con 1 línea nueva en el dibujo');
    expect(undoSteps()).toBe(1);
    undo();
    expect(docNow()).toEqual(before);
    expect(editedPlace()).toBeUndefined();
    expect(list()).toBeNull();
    expect(button('Caso nuevo')).toBeTruthy();
  });

  it('say why when the drawing has too few boxes, and stay', async () => {
    await open({ ...withSteps(STEPS), nodes: [{ id: 'web', title: 'Tienda' }], edges: [], animate: { steps: [] } });
    await userEvent.click(button(/^Reintentos/));
    expect(useUi.getState().toast).toMatch(/^Necesita \d cajas y el dibujo tiene 1 caja/);
    expect(docNow().scenarios).toBeUndefined();
    expect(undoSteps()).toBe(0);
    expect(list()).toBeTruthy();
  });

  it('go to the gallery to choose the boxes', async () => {
    await open(structuredClone(ARCH));
    await userEvent.click(button('Elegir las cajas'));
    expect(useMotionPanel.getState().open).toBe(true);
    expect(useReady.getState()).toMatchObject({ view: 'ready', group: 'case' });
  });
});
