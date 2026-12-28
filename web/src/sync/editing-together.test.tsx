// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DOC_ROOT } from 'oak-sync';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { stage } from '../components/canvas/canvas-fixture';
import { AnimationPanel } from '../components/canvas/player/AnimationPanel';
import { PickBar } from '../components/canvas/player/PickBar';
import { Timeline } from '../components/canvas/player/Timeline';
import { useTimeline } from '../components/canvas/player/timeline-store';
import { DataPanel } from '../components/data/DataPanel';
import type { DatumKey } from '../components/data/kinds';
import { openData, useDataPanel } from '../components/data/store';
import { docNow } from '../components/inspector/parts/test-utils';
import { MotionPanel } from '../components/motion/MotionPanel';
import { useMotionPanel } from '../components/motion/store';
import { usePreview } from '../store/preview';
import { useSelection } from '../store/selection';
import { useUi } from '../store/ui';
import { setupDom } from '../test/setup-dom';
import { bindDoc, MAX_SHOW_MS } from './binding';
import { LOST_FIELD_NOTICE } from './focus-guard';
import { sync } from './yjs';

setupDom();

const FIRST: Action = { do: 'send', packet: 'pedido', path: ['a', 'b'] };
const SECOND: Action = { do: 'send', packet: 'pedido', path: ['b', 'c'] };
const HIDE: Action = { do: 'hide', on: ['c'] };
const ORDER: DatumKey = { kind: 'packet', name: 'pedido', level: 'file' };
const FRAMES = [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }, { at: 100, scale: 1 }];
const json = (value: unknown): JsonObject => JSON.parse(JSON.stringify(value));
const fileOf = (steps: { label: string; actions?: Action[] }[]): JsonObject =>
  json({
    type: 'flow',
    format: 2,
    packets: { pedido: { label: 'Pedido' } },
    motions: { latido: { durationMs: 1000, frames: FRAMES } },
    nodes: [{ id: 'a', label: 'App' }, { id: 'b', label: 'API' }, { id: 'c', label: 'Pedidos' }],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
    animate: { steps },
  });
const node = (id: string, x: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="100" data-h="50"><rect x="${x}" y="0" width="100" height="50"/></g>`;
const link = (index: number, from: string, to: string, d: string): string => `<g class="oak-edge" data-index="${index}" data-from="${from}" data-to="${to}"><path class="oak-hit" d="${d}"/><path d="${d}"/></g>`;
const DRAWN = node('a', 0) + node('b', 200) + node('c', 400) + link(0, 'a', 'b', 'M100 25H200') + link(1, 'b', 'c', 'M300 25H400');

const REMOTE = 'remote';
let unbind: (() => void) | undefined;
let ana: Y.Doc;
let beto: Y.Doc;

const send = (from: Y.Doc, to: Y.Doc): void => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), REMOTE);

/** Ana has the editor on screen; Beto is another person with the same file. */
function open(steps: { label: string; actions?: Action[] }[]): void {
  const st = stage(fileOf(steps), DRAWN);
  usePreview.setState({ html: st.svg.outerHTML });
  useTimeline.setState({ open: true, atMs: undefined, playing: false, zoom: 1, snap: true, chosen: undefined, pick: undefined });
  ana = new Y.Doc();
  sync.setDoc(ana, fileOf(steps), REMOTE);
  beto = new Y.Doc();
  send(ana, beto);
  unbind = bindDoc(ana, { file: 'demo.json', access: 'edit', online: () => true });
  useUi.setState({ toast: undefined });
}

/** Beto changes the file, and Ana's editor shows it. */
async function betoWrites(path: string, change: (value: unknown) => unknown): Promise<void> {
  send(ana, beto);
  const now = sync.readDoc(beto);
  const next = structuredClone(now);
  const keys = path.split('.');
  const last = keys.pop() ?? '';
  const holder = keys.length > 0 ? getAt(next, keys.join('.')) : next;
  Object.assign(holder as object, { [last]: change(getAt(now, path)) });
  await act(async () => {
    beto.transact(() => sync.applyChanges(beto.getMap(DOC_ROOT), now, next));
    send(beto, ana);
    await new Promise((done) => setTimeout(done, MAX_SHOW_MS + 20));
  });
}
const without = (at: number) => (list: unknown) => (list as unknown[]).filter((_, i) => i !== at);
const before = (item: unknown) => (list: unknown) => [item, ...(list as unknown[])];
const actions = (step = 0): unknown => getAt(docNow(), `animate.steps.${step}.actions`);
const row = (name: RegExp): HTMLElement => within(screen.getByRole('list', { name: 'Pasos' })).getByRole('button', { name });
const toast = (): string | undefined => useUi.getState().toast;

afterEach(() => {
  unbind?.();
  unbind = undefined;
  useMotionPanel.setState({ open: false, editing: undefined });
  useDataPanel.getState().setOpen(false);
});

describe('una acción abierta mientras otra persona cambia lo que tiene arriba', () => {
  it('sigue siendo la misma, con lo que se está escribiendo', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra', actions: [FIRST, SECOND] }]);
    render(<AnimationPanel />);
    await user.click(row(/API → Pedidos/));
    await user.type(screen.getByLabelText('Viaje (s)'), '3');
    await betoWrites('animate.steps.0.actions', without(0));
    expect(document.activeElement).toBe(screen.getByLabelText('Viaje (s)'));
    await user.tab();
    expect(actions()).toEqual([{ ...SECOND, overMs: 3000 }]);
    expect(toast()).toBeUndefined();
  });

  it('se cierra y se dice cuando la borra, y lo escrito no va a otra', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra', actions: [FIRST, SECOND] }]);
    render(<AnimationPanel />);
    await user.click(row(/App → API/));
    await user.type(screen.getByLabelText('Viaje (s)'), '3');
    await betoWrites('animate.steps.0.actions', without(0));
    expect(screen.queryByLabelText('Viaje (s)')).toBeNull();
    expect(actions()).toEqual([SECOND]);
    expect(toast()).toBe(LOST_FIELD_NOTICE);
  });

  it('guarda lo escrito cuando la lleva a otro paso, sin decir que la borró', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra', actions: [FIRST, SECOND] }, { label: 'Fin' }]);
    render(<AnimationPanel />);
    await user.click(screen.getByRole('button', { name: /^Paso 1/ }));
    await user.click(row(/API → Pedidos/));
    await user.type(screen.getByLabelText('Viaje (s)'), '3');
    await betoWrites('animate.steps', () => [{ label: 'Compra', actions: [FIRST] }, { label: 'Fin', actions: [SECOND] }]);
    expect(actions(1)).toEqual([{ ...SECOND, overMs: 3000 }]);
    expect(actions(0)).toEqual([FIRST]);
    expect(toast()).toBeUndefined();
  });

  it('la que se borra es la abierta', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra', actions: [FIRST, SECOND, HIDE] }]);
    render(<AnimationPanel />);
    await user.click(row(/API → Pedidos/));
    await betoWrites('animate.steps.0.actions', without(0));
    await user.click(screen.getByRole('button', { name: 'Quitar solo esta acción' }));
    expect(actions()).toEqual([HIDE]);
  });

  it('recibe los elementos que se eligen en el lienzo', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra', actions: [FIRST, HIDE] }]);
    render(
      <>
        <AnimationPanel />
        <PickBar />
      </>,
    );
    await user.click(row(/^Ocultar/));
    await user.click(screen.getByRole('button', { name: 'Elegir en el lienzo' }));
    await betoWrites('animate.steps.0.actions', without(0));
    act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
    await user.keyboard('{Enter}');
    expect(actions()).toEqual([{ do: 'hide', on: ['a'] }]);
  });

  it('un paso nuevo arriba no se queda con la acción que se agrega', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra' }]);
    render(
      <>
        <AnimationPanel />
        <PickBar />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Agregar: Ocultar' }));
    await betoWrites('animate.steps', before({ label: 'Antes' }));
    act(() => useSelection.getState().select({ kind: 'node', ids: ['c'] }));
    await user.keyboard('{Enter}');
    expect([actions(0), actions(1)]).toEqual([undefined, [HIDE]]);
  });
});

describe('lo demás que se sigue por su lugar', () => {
  it('el texto de un paso va al mismo paso cuando otra persona borra el de arriba', async () => {
    const user = userEvent.setup();
    open([{ label: 'Sale el pedido' }, { label: 'Vuelve el recibo' }, { label: 'Fin de la compra' }]);
    render(<AnimationPanel />);
    await user.click(screen.getByRole('button', { name: /^Paso 2/ }));
    await user.type(screen.getByLabelText('Texto del paso 2'), ' ya');
    await betoWrites('animate.steps', without(0));
    await user.keyboard(' mismo');
    await user.tab();
    expect(getAt(docNow(), 'animate.steps')).toEqual([{ label: 'Vuelve el recibo ya mismo' }, { label: 'Fin de la compra' }]);
  });

  it('la barra que se arrastra', async () => {
    open([{ label: 'Compra', actions: [FIRST, SECOND] }]);
    render(<Timeline />);
    Element.prototype.setPointerCapture = vi.fn();
    const measure = (): void => document.querySelectorAll('[data-track]').forEach((el) => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 130, 28)));
    measure();
    const bar = screen.getByRole('button', { name: /API → Pedidos/ });
    fireEvent.pointerDown(bar, { button: 0, clientX: 20 });
    fireEvent.pointerMove(bar, { clientX: 40 });
    await betoWrites('animate.steps.0.actions', () => [SECOND, FIRST]);
    fireEvent.pointerUp(window);
    expect(actions()).toEqual([{ ...SECOND, delayMs: 200 }, FIRST]);
  });

  it('el punto de una animación', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra' }]);
    useMotionPanel.setState({ open: true, editing: { name: 'latido', level: 'file' } });
    render(<MotionPanel />);
    await user.click(screen.getByRole('button', { name: 'Punto siguiente' }));
    const place = screen.getByLabelText('Momento (%)');
    await user.clear(place);
    await user.type(place, '60');
    await betoWrites('motions.latido.frames', () => [FRAMES[0], { at: 25, scale: 1.05 }, FRAMES[1], FRAMES[2]]);
    await user.tab();
    expect(getAt(docNow(), 'motions.latido.frames')).toEqual([FRAMES[0], { at: 25, scale: 1.05 }, { at: 60, scale: 1.1 }, FRAMES[2]]);
  });

  it('la animación a la que otra persona le cambia el nombre', async () => {
    const user = userEvent.setup();
    open([{ label: 'Compra' }]);
    useMotionPanel.setState({ open: true, editing: { name: 'latido', level: 'file' } });
    render(<MotionPanel />);
    await user.click(screen.getByRole('button', { name: 'Punto siguiente' }));
    await betoWrites('motions', () => ({ pulso: { durationMs: 1000, frames: FRAMES } }));
    expect(screen.getByLabelText('Nombre de la animación')).toHaveProperty('value', 'pulso');
    expect(screen.getByLabelText('Momento (%)')).toHaveProperty('value', '50');
    expect(toast()).toBe('Esto ahora se llama «pulso»');
  });

  it('el dato abierto al que otra persona le cambia el nombre, con el teclado donde estaba', async () => {
    open([{ label: 'Compra' }]);
    openData(ORDER);
    render(<DataPanel />);
    const label = screen.getByLabelText('Texto');
    label.focus();
    await betoWrites('packets', () => ({ compra: { label: 'Pedido' } }));
    expect(screen.getByRole('button', { name: /^compra/, expanded: true })).toBeTruthy();
    expect(document.activeElement).toBe(label);
    expect(useDataPanel.getState().editing).toEqual({ ...ORDER, name: 'compra' });
    expect(toast()).toBe('Esto ahora se llama «compra»');
  });

  it('el teclado queda en el panel cuando otra persona borra el paquete abierto', async () => {
    open([{ label: 'Compra' }]);
    openData(ORDER);
    render(<DataPanel />);
    within(screen.getByRole('list', { name: 'Lista de datos' })).getAllByRole('textbox')[0]?.focus();
    await betoWrites('packets', () => undefined);
    expect(document.activeElement?.closest('aside')).not.toBeNull();
  });
});
