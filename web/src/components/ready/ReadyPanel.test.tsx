// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { drawing } from '../../drawing/index';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { stage } from '../canvas/canvas-fixture';
import { docNow } from '../inspector/parts/test-utils';
import { MotionPanel } from '../motion/MotionPanel';
import { useMotionPanel } from '../motion/store';
import { openReady, useReady } from './store';

setupDom();

const SHOP: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'Cliente' }, { id: 'b', label: 'API' }, { id: 'c', label: 'Pagos' }],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
};
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const group = (name: string): HTMLElement => screen.getByRole('radio', { name });
const undo = (): number => useDoc.getState().past.length;
const press = (ids: string[]): void => act(() => useSelection.getState().select({ kind: 'node', ids }));
const steps = (): unknown[] => (getAt(docNow(), 'animate.steps') as unknown[] | undefined) ?? [];
const asked = (): JsonObject => JSON.parse(vi.mocked(drawing.sheet).mock.lastCall?.[0].text ?? '{}') as JsonObject;

function open(doc: JsonObject = SHOP): void {
  stage(doc);
  render(<MotionPanel />);
}

beforeEach(() => {
  useMotionPanel.setState({ open: false, editing: undefined });
  useUi.getState().setViewport(1440);
  useReady.setState(useReady.getInitialState());
  vi.spyOn(drawing, 'sheet').mockReturnValue(new Promise(() => undefined));
});

describe('the gallery', () => {
  it('opens first in a file without animations, and is one press away in the others', async () => {
    open();
    expect(button(/^Rebote: /)).toBeTruthy();
    await userEvent.click(group('Mías'));
    expect(button('Nueva animación')).toBeTruthy();
    act(() => openReady('case'));
    expect(button(/^Reintentos: /)).toBeTruthy();
  });

  it('moves every card by itself, and none with reduced motion', async () => {
    useUi.setState({ motion: 'full' });
    open();
    await userEvent.click(group('Escenas'));
    const card = button(/^Pago aprobado: /);
    const plays = (): string | null | undefined => card.querySelector('svg')?.getAttribute('data-playing');
    expect(plays()).toBe('true');
    act(() => useUi.setState({ motion: 'reduced' }));
    expect(plays()).toBe('false');
  });

  it('plays the chosen one on the drawing without a change in the file, and adds it in one undo step', async () => {
    open();
    const before = useDoc.getState().text;
    await userEvent.click(button(/^Rebote: /));
    await waitFor(() => expect(drawing.sheet).toHaveBeenCalledTimes(1));
    expect(asked()).toMatchObject({ animate: { steps: [{ actions: [{ do: 'play', motion: 'rebote', on: 'c' }] }] } });
    expect(useDoc.getState().text).toBe(before);
    await userEvent.click(button('Agregar'));
    expect(undo()).toBe(1);
    expect(docNow()).toMatchObject({ motions: { rebote: {} }, animate: { steps: [{ actions: [{ do: 'play', motion: 'rebote', on: 'c' }] }] } });
    expect(useUi.getState().toast).toBe('Rebote: agregado');
  });

  it('takes the pieces that are pressed on the drawing, and those of the list', async () => {
    open();
    await userEvent.click(button(/^Giro: /));
    press(['a']);
    expect(button('Quitar Cliente')).toBeTruthy();
    expect(useSelection.getState().selection.kind).toBe('none');
    await userEvent.selectOptions(screen.getByLabelText('Qué se anima'), 'b');
    await userEvent.click(button('Quitar Cliente'));
    await userEvent.click(button('Agregar'));
    expect(getAt(docNow(), 'animate.steps.0.actions')).toMatchObject([{ on: 'b' }]);
  });

  it('starts with what was selected', async () => {
    open();
    press(['a', 'b']);
    await userEvent.click(button(/^Giro: /));
    expect(screen.getAllByRole('button', { name: /^Quitar / })).toHaveLength(2);
  });

  it('asks a case for its boxes, and one is chosen by touching it', async () => {
    open();
    await userEvent.click(group('Casos'));
    await userEvent.click(button(/^Reintentos: /));
    expect(['Quién llama', 'Quién recibe', 'Quién falla'].map((name) => screen.getByLabelText<HTMLSelectElement>(name).value)).toEqual(['a', 'b', 'c']);
    press(['a']);
    expect(screen.getByLabelText<HTMLSelectElement>('Quién falla').value).toBe('c');
    act(() => useSelection.getState().clear());
    await userEvent.click(button('Quién falla: elegir tocando el dibujo'));
    expect(screen.getByRole('status').textContent).toMatch(/Toca una caja del dibujo: quién falla/);
    press(['b']);
    expect(screen.getByLabelText<HTMLSelectElement>('Quién falla').value).toBe('b');
    expect(screen.getByLabelText<HTMLSelectElement>('Quién recibe').value).toBe('c');
    expect(within(screen.getByRole('list', { name: 'Pasos que escribe' })).getAllByRole('listitem')).toHaveLength(5);
  });

  it('says the line that is missing and adds it too', async () => {
    open({ ...SHOP, edges: [{ from: 'a', to: 'b' }] });
    await userEvent.click(group('Casos'));
    await userEvent.click(button(/^Reintentos: /));
    expect(screen.getByText('Falta la línea: API → Pagos.')).toBeTruthy();
    await userEvent.click(button('Agregar con la línea'));
    expect(docNow().edges).toHaveLength(2);
    expect(undo()).toBe(1);
  });

  it('goes at the end, in place of the steps that are there, or apart', async () => {
    open({ ...SHOP, animate: { steps: [{ label: 'uno' }, { label: 'dos' }] } });
    await userEvent.click(group('En cadena'));
    await userEvent.click(button(/^Gelatina: /));
    expect(screen.getByText('Va después de los 2 pasos que ya hay.')).toBeTruthy();
    await userEvent.click(button('Agregar'));
    expect(steps()).toHaveLength(3);
    await userEvent.click(group('Caso aparte'));
    await userEvent.click(button('Agregar'));
    expect(steps()).toHaveLength(3);
    expect(docNow().scenarios).toMatchObject([{ id: 'gelatina', title: 'Gelatina' }]);
    await userEvent.click(group('Reemplazar'));
    await userEvent.click(button('Agregar'));
    expect(steps()).toHaveLength(1);
    expect(undo()).toBe(3);
  });

  it('can be tried but not added in a file that is only to look at', async () => {
    stage(SHOP);
    useDoc.setState({ access: 'view' });
    render(<MotionPanel />);
    await userEvent.click(button(/^Rebote: /));
    await waitFor(() => expect(drawing.sheet).toHaveBeenCalled());
    expect(button('Agregar').matches(':disabled')).toBe(true);
  });

  it('says that there is nothing to animate', async () => {
    open({ type: 'flow', nodes: [], edges: [] });
    expect(screen.getByText(/no tiene cajas que animar/)).toBeTruthy();
    await userEvent.click(button(/^Rebote: /));
    expect(button('Agregar').matches(':disabled')).toBe(true);
    expect(drawing.sheet).not.toHaveBeenCalled();
  });
});

describe('on a phone', () => {
  it('leaves the drawing free while a piece plays, with a bar to go back or to add it', async () => {
    stage(SHOP);
    useUi.getState().setViewport(390);
    const { container } = render(
      <div data-sheet="">
        <div role="dialog">
          <MotionPanel />
        </div>
      </div>,
    );
    const sheet = container.querySelector<HTMLElement>('[data-sheet]');
    await userEvent.click(button(/^Rebote: /));
    expect(sheet?.hidden).toBe(true);
    const bar = screen.getByRole('region', { name: 'Vista previa' });
    await userEvent.click(within(bar).getByRole('button', { name: 'Ajustar' }));
    expect(sheet?.hidden).toBe(false);
    expect(document.activeElement).toBe(button(/^Rebote: /));
    await userEvent.click(button(/^Rebote: /));
    await userEvent.click(within(screen.getByRole('region', { name: 'Vista previa' })).getByRole('button', { name: 'Agregar' }));
    expect(steps()).toHaveLength(1);
  });
});
