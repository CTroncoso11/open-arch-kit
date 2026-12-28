// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleCanvasKey } from '../../hooks/useCanvasKeys';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { usePopups } from '../../store/popup';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { useUi } from '../../store/ui';
import { ActionsProvider } from '../shell/actions/catalog';
import { placeAt } from '../../test/inplace';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { FLOW, stage, type Stage } from './canvas-fixture';
import { useContextMenu } from './context-menu';
import { useLabelEdit } from './label-edit';
import { orderBarVisible, placeBar, relayoutOrderBar, setPressing, useOrderBar } from './order-bar';
import { SelectionBar } from './SelectionBar';
import { SelectionDock } from './SelectionDock';
import { setActiveCanvas } from './registry';
import { stackEntries, stackSelection } from './stack-actions';

setupDom();

const DOC: JsonObject = { ...FLOW, shapes: [{ id: 's', kind: 'rect', x: 0, y: 0, width: 40, height: 20 }] };
const BODY = `<g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="100" data-h="50"><rect/></g>
<g class="oak-node" data-id="b" data-x="200" data-y="0" data-w="100" data-h="50"><rect/></g>
<g class="oak-node" data-id="c" data-x="400" data-y="0" data-w="100" data-h="50"><rect/></g>
<g class="oak-shapes"><g class="oak-shape sh-rect" data-id="s" data-x="0" data-y="0" data-w="40" data-h="20"><rect/></g></g>`;

let st: Stage;
const SIZES = ['clientWidth', 'clientHeight', 'offsetWidth', 'offsetHeight'] as const;
/** jsdom lays nothing out: the stage is 800 × 600 and the bar 120 × 32. */
function measure(): void {
  [800, 600, 120, 32].forEach((value, i) => Object.defineProperty(HTMLElement.prototype, SIZES[i] ?? '', { configurable: true, get: () => value }));
}
const bar = (): void => {
  render(
    <ActionsProvider>
      <SelectionBar />
    </ActionsProvider>,
  );
};
const steps = (): number => useDoc.getState().past.length;
const paint = (): string[] =>
  stackEntries(st.svg, docNow())
    .map((e, i) => ({ ...e, i }))
    .sort((a, b) => a.z - b.z || a.i - b.i)
    .map((e) => e.id);
/** The renderer paints by z: the sheet is re-ordered the way a new render would be. */
function settle(): void {
  const parent = st.svg;
  const groups = new Map([...parent.querySelectorAll('g.oak-node, g.oak-shape')].map((el) => [el.getAttribute('data-id') ?? '', el]));
  for (const id of paint()) {
    const el = groups.get(id);
    if (el) parent.appendChild(el);
  }
}
const run = (command: Parameters<typeof stackSelection>[0]): boolean => {
  const done = stackSelection(command);
  settle();
  return done;
};
const select = (kind: 'node' | 'shape', ...ids: string[]): void => useSelection.getState().select({ kind, ids });
const press = (code: string, init: KeyboardEventInit = {}): boolean =>
  handleCanvasKey(new KeyboardEvent('keydown', { code, key: code.slice(3).toLowerCase(), ctrlKey: true, shiftKey: true, ...init }));

beforeEach(() => {
  st = stage(DOC, BODY);
});

afterEach(() => {
  setActiveCanvas(undefined);
  useSelection.getState().clear();
  useLabelEdit.getState().set(undefined);
  useContextMenu.setState({ menu: undefined });
  useTools.getState().setTool('select');
  setPressing(false);
  useDoc.setState({ access: 'edit' });
  usePopups.getState().show(undefined);
  for (const p of SIZES) Reflect.deleteProperty(HTMLElement.prototype, p);
});

describe('order commands', () => {
  it('lists nodes and shapes in one stack, from back to front', () => {
    expect(stackEntries(st.svg, docNow()).map((e) => e.id)).toEqual(['a', 'b', 'c', 's']);
  });

  it('to front and to back are one undo step each and keep the arrays in order', () => {
    select('node', 'a');
    const before = steps();
    expect(run('front')).toBe(true);
    expect(steps()).toBe(before + 1);
    expect(findNode(docNow(), 'a')?.z).toBe(1);
    expect(paint().at(-1)).toBe('a');
    select('node', 'c');
    run('back');
    expect(findNode(docNow(), 'c')?.z).toBe(-1);
    expect(paint()[0]).toBe('c');
    expect((docNow().nodes as JsonObject[]).map((n) => n.id)).toEqual(['a', 'b', 'c']);
    useDoc.getState().undo();
    expect(findNode(docNow(), 'c')).not.toHaveProperty('z');
    expect(steps()).toBe(before + 1);
  });

  it('a multiple selection moves together and keeps its order', () => {
    select('node', 'a', 'b');
    const before = steps();
    run('front');
    expect(steps()).toBe(before + 1);
    expect(paint()).toEqual(['c', 's', 'a', 'b']);
  });

  it('one step swaps with the next box of the stack, and applies to a single selection only', () => {
    select('node', 'b');
    run('forward');
    expect(paint()).toEqual(['a', 'c', 'b', 's']);
    run('backward');
    expect(paint()).toEqual(['a', 'b', 'c', 's']);
    select('node', 'a', 'b');
    const before = steps();
    expect(run('forward')).toBe(false);
    expect(steps()).toBe(before);
  });

  it('a shape goes behind the nodes and a node over a shape, with no step when already there', () => {
    select('shape', 's');
    run('back');
    expect(findShape(docNow(), 's')?.z).toBe(-1);
    expect(paint()).toEqual(['s', 'a', 'b', 'c']);
    const before = steps();
    expect(run('back')).toBe(true);
    expect(steps()).toBe(before);
    select('node', 'a');
    run('front');
    expect(paint().at(-1)).toBe('a');
  });

  it('does nothing without a selection, for edges or when read only', () => {
    expect(run('front')).toBe(false);
    useSelection.getState().select({ kind: 'edge', index: 0 });
    expect(run('front')).toBe(false);
    select('node', 'a');
    useDoc.setState({ access: 'view' });
    expect(run('front')).toBe(false);
  });
});

describe('order keys', () => {
  it('Ctrl+Shift+F and B go to the front and the back; with Alt one step', () => {
    select('node', 'b');
    expect(press('KeyF')).toBe(true);
    settle();
    expect(paint().at(-1)).toBe('b');
    expect(press('KeyB')).toBe(true);
    settle();
    expect(paint()[0]).toBe('b');
    expect(press('KeyF', { altKey: true })).toBe(true);
    settle();
    expect(paint()).toEqual(['a', 'b', 'c', 's']);
    expect(press('KeyB', { altKey: true })).toBe(true);
    settle();
    expect(paint()[0]).toBe('b');
  });

  it('Cmd works as Ctrl, and Ctrl+Shift+F without a selection still opens the search', () => {
    select('node', 'a');
    expect(press('KeyF', { ctrlKey: false, metaKey: true })).toBe(true);
    expect(paint().at(-1)).toBe('a');
    useSelection.getState().clear();
    expect(press('KeyF')).toBe(true);
    settle();
    expect(useTools.getState().findOpen).toBe(true);
    useTools.getState().setFindOpen(false);
  });
});

describe('selection bar', () => {
  const ctx = { rect: { left: 0, top: 0, width: 10, height: 10 }, pressing: false, usable: true, tool: 'select' as const, selection: { kind: 'node' as const, ids: ['a'] }, busy: false };
  const none = { top: 8, right: 8, bottom: 8, left: 8 };
  const size = { w: 120, h: 32 };
  const stageSize = { w: 800, h: 600 };
  const named = (name: string): HTMLElement => screen.getByRole('button', { name });
  const buttons = (): (string | null)[] => within(screen.getByRole('toolbar')).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
  const nodeFill = (id: string): unknown => findNode(docNow(), id)?.fill;

  it('shows for nodes, shapes and connections, and hides while pressing, editing, busy, only looking or drawing', () => {
    expect(orderBarVisible(ctx)).toBe(true);
    expect(orderBarVisible({ ...ctx, selection: { kind: 'shape', ids: ['s'] } })).toBe(true);
    expect(orderBarVisible({ ...ctx, selection: { kind: 'edge', index: 0 } })).toBe(true);
    expect(orderBarVisible({ ...ctx, selection: { kind: 'zone', id: 'z' } })).toBe(false);
    expect(orderBarVisible({ ...ctx, selection: { kind: 'none' } })).toBe(false);
    expect(orderBarVisible({ ...ctx, pressing: true })).toBe(false);
    expect(orderBarVisible({ ...ctx, busy: true })).toBe(false);
    expect(orderBarVisible({ ...ctx, usable: false })).toBe(false);
    expect(orderBarVisible({ ...ctx, tool: 'rect' })).toBe(false);
    expect(orderBarVisible({ ...ctx, rect: undefined })).toBe(false);
  });

  it('sits centred above the selection, flips below without room, and stays inside the stage', () => {
    const place = (left: number, top: number, width = 100) => placeBar({ left, top, width, height: 50 }, size, stageSize, false, none);
    expect(place(300, 200)).toEqual({ left: 290, top: 124 });
    expect(place(300, 20)).toEqual({ left: 290, top: 114 });
    expect(place(0, 200, 20)?.left).toBe(8);
    expect(place(790, 200, 20)?.left).toBe(672);
    expect(place(2000, 200, 20)).toBeUndefined();
  });

  it('never goes under the islands, the cards, the rail or the dock', () => {
    const insets = { top: 76, right: 300, bottom: 84, left: 284 };
    const place = (left: number, top: number, height = 50) => placeBar({ left, top, width: 100, height }, size, stageSize, false, insets);
    expect(place(100, 100)).toEqual({ left: 284, top: 194 });
    expect(place(700, 300)?.left).toBe(380);
    expect(place(300, 20, 560)?.top).toBe(600 - 84 - 32);
    expect(place(300, 580)?.top).toBe(600 - 84 - 32);
  });

  it('keeps clear of the "+" and turn handles of a lone node', () => {
    const rect = { left: 300, top: 200, width: 100, height: 50 };
    const lone = placeBar(rect, size, stageSize, true, none);
    const many = placeBar(rect, size, stageSize, false, none);
    expect(lone && many && lone.top < many.top - 20).toBe(true);
  });

  it('follows the selection and the zoom, and is a labelled toolbar', () => {
    measure();
    bar();
    expect(screen.queryByRole('toolbar')).toBeNull();
    st.ctm = { a: 1, b: 0, c: 0, d: 1, e: 300, f: 200 };
    act(() => select('node', 'a'));
    expect(screen.getByRole('toolbar', { name: 'Acciones de lo elegido' })).toBeTruthy();
    expect(buttons()).toEqual(['Color', 'Cambiar texto', 'Duplicar', 'Agregar como paso', 'Comentar esto', 'Orden', 'Eliminar']);
    expect(screen.getByRole('toolbar').style.left).toBe('290px');
    expect(screen.getByRole('toolbar').style.top).toBe('98px');
    expect(named('Cambiar texto').getAttribute('data-tip-keys')).toBe('F2');
    st.ctm = { a: 2, b: 0, c: 0, d: 2, e: 300, f: 200 };
    act(() => relayoutOrderBar(st.svg));
    expect(useOrderBar.getState().rect).toEqual({ left: 300, top: 200, width: 200, height: 100 });
    expect(screen.getByRole('toolbar').style.left).toBe('340px');
    act(() => useUi.getState().setViewport(1440, 900));
    act(() => select('node', 'a', 'b'));
    expect(buttons()).not.toContain('Cambiar texto');
    act(() => setPressing(true));
    expect(screen.queryByRole('toolbar')).toBeNull();
    act(() => setPressing(false));
    act(() => useLabelEdit.setState({ edit: { target: { kind: 'node', id: 'a' }, text: 'A', place: placeAt({ left: 0, top: 0, width: 1, height: 1 }), multiline: false, box: { x: 0, y: 0, w: 1, h: 1 }, serial: 1 } }));
    expect(screen.queryByRole('toolbar')).toBeNull();
  });

  it('goes by the middle of a connection, with the actions that a connection has', () => {
    st = stage(DOC, `${BODY}<g class="oak-edge" data-index="0"><path class="oak-hit"/><path class="line"/></g>`);
    const path = st.svg.querySelector('path.line');
    Object.assign(path ?? {}, { getTotalLength: () => 100, getPointAtLength: () => ({ x: 150, y: 300 }) });
    measure();
    bar();
    act(() => useSelection.getState().select({ kind: 'edge', index: 0 }));
    expect(useOrderBar.getState().rect).toEqual({ left: 150, top: 300, width: 0, height: 0 });
    expect(buttons()).toEqual(['Color', 'Cambiar texto', 'Agregar como paso', 'Comentar esto', 'Eliminar']);
  });

  it('stays away from a part, which has no order', () => {
    st.svg.querySelector('[data-id="a"]')?.setAttribute('data-path', 'events.0');
    act(() => select('node', 'a'));
    expect(useOrderBar.getState().rect).toBeUndefined();
  });

  it('orders from a menu, in one undo step, and a press does not take the keyboard', async () => {
    measure();
    bar();
    act(() => select('node', 'a', 'b'));
    const user = userEvent.setup();
    await user.click(named('Orden'));
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: /Traer al frente/ }));
    expect(screen.getByRole('menuitem', { name: /Un nivel arriba/ })).toHaveProperty('disabled', true);
    const before = steps();
    await user.click(screen.getByRole('menuitem', { name: /Traer al frente/ }));
    expect(steps()).toBe(before + 1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(fireEvent.mouseDown(named('Duplicar'))).toBe(false);
  });

  it('paints a node, marks the colour it has and keeps the popup for another try', async () => {
    measure();
    bar();
    act(() => select('node', 'a'));
    const user = userEvent.setup();
    await user.click(named('Color'));
    const popup = screen.getByRole('group', { name: 'Color' });
    const colors = within(popup).getAllByRole('radio');
    expect(colors[0]?.getAttribute('aria-checked')).toBe('true');
    const before = steps();
    await user.click(colors[1] ?? popup);
    expect(steps()).toBe(before + 1);
    expect(nodeFill('a')).toMatch(/^#/);
    expect(within(screen.getByRole('group', { name: 'Color' })).getAllByRole('radio')[1]?.getAttribute('aria-checked')).toBe('true');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: 'Color' })).toBeNull();
    expect(document.activeElement).toBe(named('Color'));
  });

  it('paints a shape with its colour and fills it, and several kinds at once keep apart', async () => {
    measure();
    bar();
    act(() => select('shape', 's'));
    const user = userEvent.setup();
    await user.click(named('Color'));
    await user.click(within(screen.getByRole('radiogroup')).getAllByRole('radio')[1] ?? document.body);
    expect(findShape(docNow(), 's')?.color).toBeDefined();
    await user.click(screen.getByRole('checkbox'));
    expect(findShape(docNow(), 's')?.fill).toBe(true);
    act(() => useSelection.getState().select({ kind: 'mixed', nodes: ['a'], shapes: ['s'], zones: [] }));
    expect(screen.queryByRole('group', { name: 'Color' })).toBeNull();
    await user.click(named('Color'));
    expect(screen.getAllByRole('radiogroup')).toHaveLength(2);
  });

  it('walks with the arrows', async () => {
    measure();
    bar();
    act(() => select('node', 'a'));
    named('Color').focus();
    await userEvent.setup().keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(named('Duplicar'));
  });

  it('who can only comment gets just that, in the bar and in the dock, and who can only look gets nothing', () => {
    useDoc.setState({ access: 'comment' });
    measure();
    bar();
    act(() => select('node', 'a'));
    expect(buttons()).toEqual(['Comentar esto']);
    expect(named('Comentar esto')).toHaveProperty('disabled', false);
    act(() => useDoc.setState({ comparing: true }));
    expect(screen.queryByRole('toolbar')).toBeNull();
    act(() => useDoc.setState({ comparing: false, access: 'view' }));
    expect(screen.queryByRole('toolbar')).toBeNull();
    useDoc.setState({ access: 'comment' });
    render(
      <ActionsProvider>
        <SelectionDock />
      </ActionsProvider>,
    );
    const dock = screen.getByRole('group', { name: 'Acciones de lo elegido' });
    expect(within(dock).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Comentar esto', 'Soltar la selección']);
  });

  it('on a phone the bar renders nothing and the dock holds the actions, with a way to let go', async () => {
    useUi.getState().setViewport(390, 664);
    bar();
    act(() => select('node', 'a'));
    expect(screen.queryByRole('toolbar')).toBeNull();
    render(
      <ActionsProvider>
        <SelectionDock />
      </ActionsProvider>,
    );
    const dock = screen.getByRole('group', { name: 'Acciones de lo elegido' });
    expect(within(dock).getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['Cambiar texto', 'Color', 'Propiedades', 'Agregar como paso', 'Comentar esto', 'Duplicar y ordenar', 'Eliminar', 'Soltar la selección']);
    const row = named('Eliminar').parentElement;
    expect(row?.className).toContain('overflow-x-auto');
    expect(row?.className).not.toMatch(/flex-wrap|relative/);
    await userEvent.setup().click(named('Duplicar y ordenar'));
    expect(screen.getAllByRole('menuitem').map((item) => item.querySelector('span')?.textContent)).toEqual(['Duplicar', 'Traer al frente', 'Un nivel arriba', 'Un nivel abajo', 'Enviar al fondo']);
    await userEvent.setup().click(named('Soltar la selección'));
    expect(screen.queryByRole('group', { name: 'Acciones de lo elegido' })).toBeNull();
  });
});
