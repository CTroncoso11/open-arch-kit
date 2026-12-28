// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt, edgeObjects, nodeIds } from 'oak-format/engine/model/ops.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import { presenceBody } from '../../hooks/usePresenceReport';
import { handleCanvasKey } from '../../hooks/useCanvasKeys';
import { useDoc } from '../../store/doc';
import type { Selection, SelectedParts } from '../../store/selected';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from '../inspector/Inspector';
import { docNow } from '../inspector/parts/test-utils';
import { ActionsProvider } from '../shell/actions/catalog';
import { deleteSelection, duplicateSelection, nudgeSelection, selectAllNodes } from './actions';
import { FLOW, hit, mountCanvas, stage, type Mounted, type Stage } from './canvas-fixture';
import { ContextMenu } from './ContextMenu';
import { useContextMenu } from './context-menu';
import { finishGesture, moveGesture, paintSelection, planFor, startGesture } from './gestures';
import { focusOf } from './focus-motion';
import { distributeSelection } from './node-actions';
import { orderBarVisible, relayoutOrderBar, useOrderBar } from './order-bar';
import { elementsOf } from './player/step-elements';
import { targetsOf } from './player/targets';
import { setActiveCanvas } from './registry';
import { SelectionBar } from './SelectionBar';

setupDom();

const several = (parts: Partial<SelectedParts>): Selection => ({ kind: 'several', nodes: [], shapes: [], zones: [], edges: [], ...parts });
const selected = (): Selection => useSelection.getState().selection;
const select = (sel: Selection): void => act(() => useSelection.getState().select(sel));
const steps = (): number => useDoc.getState().past.length;
const edges = (): JsonObject[] => edgeObjects(docNow());
const LINES = ['M100 25L200 25', 'M300 25L400 25'];
let st: Stage;

/** jsdom measures no lines: their middles come from here. */
function measureLines(svg: SVGSVGElement): void {
  for (const path of svg.querySelectorAll('g.oak-edge path')) {
    const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (path.getAttribute('d')?.match(/\d+/g) ?? []).map(Number);
    Object.assign(path, { getTotalLength: () => 1, getPointAtLength: () => ({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 }) });
  }
}

beforeEach(() => {
  st = stage();
  measureLines(st.svg);
});

afterEach(() => setActiveCanvas(undefined));

describe('what can be done with several connections', () => {
  it('all of them are marked, and none has the handles of a single one', () => {
    paintSelection(st.svg, several({ nodes: ['b'], edges: [0, 1] }));
    expect([...st.svg.querySelectorAll('.ov-sel .sel-line')].map((el) => el.getAttribute('d'))).toEqual(LINES);
    expect(st.svg.querySelectorAll('.ov-sel .sel')).toHaveLength(1);
    expect(st.svg.querySelectorAll('.rcn, .qadd')).toHaveLength(0);
    paintSelection(st.svg, { kind: 'edge', index: 0 });
    expect(st.svg.querySelectorAll('.sel-line')).toHaveLength(0);
    expect(st.svg.querySelectorAll('.rcn')).toHaveLength(2);
  });

  it('they go away with the boxes in one undo step, whatever their places are', () => {
    select(several({ edges: [1, 0] }));
    const before = steps();
    expect(handleCanvasKey(new KeyboardEvent('keydown', { key: 'Delete' }))).toBe(true);
    expect(edges()).toEqual([]);
    expect(nodeIds(docNow())).toEqual(['a', 'b', 'c']);
    expect(steps()).toBe(before + 1);
    expect(selected()).toEqual({ kind: 'none' });
    expect(st.svg.querySelectorAll('g.oak-edge, g.oak-elabel')).toHaveLength(0);
    act(() => useDoc.getState().undo());
    expect(edges()).toHaveLength(2);
    select(several({ nodes: ['a'], edges: [1] }));
    expect(deleteSelection()).toBe(true);
    expect(edges()).toEqual([]);
    expect(nodeIds(docNow())).toEqual(['b', 'c']);
    act(() => useDoc.getState().undo());
    expect([nodeIds(docNow()).length, edges().length]).toEqual([3, 2]);
  });

  it('Escape lets all of it go', () => {
    select(several({ nodes: ['a'], edges: [0, 1] }));
    expect(handleCanvasKey(new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(true);
    expect(selected()).toEqual({ kind: 'none' });
  });

  it('Ctrl + A takes the boxes and the connections; another person deletes one and the others stay', () => {
    expect(selectAllNodes()).toBe(true);
    expect(selected()).toEqual(several({ nodes: ['a', 'b', 'c'], edges: [0, 1] }));
    act(() => useDoc.setState({ text: JSON.stringify({ ...FLOW, edges: (FLOW.edges as JsonObject[]).slice(1) }) }));
    expect(selected()).toEqual(several({ nodes: ['a', 'b', 'c'], edges: [0] }));
  });

  it('the boxes among them are copied, moved and spread; the connections alone are not', () => {
    select(several({ edges: [0, 1] }));
    const before = steps();
    expect([duplicateSelection(), nudgeSelection({ x: 8, y: 0 }), distributeSelection('h')]).toEqual([true, true, false]);
    expect(steps()).toBe(before);
    select(several({ nodes: ['a', 'b'], edges: [0] }));
    nudgeSelection({ x: 8, y: 0 });
    expect(docNow().positions).toMatchObject({ a: { x: 8, y: 0 }, b: { x: 208, y: 0 } });
    expect(selected()).toEqual(several({ nodes: ['a', 'b'], edges: [0] }));
    duplicateSelection();
    expect([nodeIds(docNow()).length, edges().length]).toEqual([5, 3]);
  });

  it('a drag of one of its boxes moves them all and keeps the selection', () => {
    select(several({ nodes: ['a', 'b'], edges: [0] }));
    const at = (x: number, y: number) => ({ target: hit(st.svg, 'g.oak-node[data-id="b"] rect'), clientX: x, clientY: y, shiftKey: false, altKey: true });
    const plan = planFor(st.svg, at(220, 20));
    expect(plan).toMatchObject({ mode: 'node', ids: ['a', 'b'] });
    const gesture = plan && startGesture(st.svg, plan);
    if (!gesture) throw new Error('no gesture');
    moveGesture(st.svg, gesture, at(230, 50));
    finishGesture(st.svg, gesture);
    expect(docNow().positions).toMatchObject({ a: { x: 10, y: 30 }, b: { x: 210, y: 30 } });
    expect(selected()).toEqual(several({ nodes: ['a', 'b'], edges: [0] }));
  });

  it('a step of the animation, an action and the other people get all of them', () => {
    const doc = docNow();
    const sel = several({ nodes: ['a'], edges: [0, 1] });
    const lines = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }];
    expect(elementsOf(doc, sel)).toEqual({ ids: ['a', 'b', 'c'], edges: lines });
    expect(elementsOf(doc, { kind: 'edge', index: 1 })).toEqual({ ids: ['b', 'c'], edges: [lines[1]] });
    expect(targetsOf(doc, sel, pieceIndex(doc))).toEqual(['a', ...lines]);
    select(sel);
    expect(presenceBody().selection).toEqual(['a', 'edges.0', 'edges.1']);
    expect(focusOf(sel)).toEqual({ kind: 'several', ids: ['a'], edges: [0, 1] });
    expect(focusOf(several({ zones: ['z'], edges: [0] }))).toBeUndefined();
  });
});

describe('the bar of several connections', () => {
  const SIZES = ['clientWidth', 'clientHeight', 'offsetWidth', 'offsetHeight'] as const;
  const show = (sel: Selection): void => {
    [800, 600, 120, 32].forEach((value, i) => Object.defineProperty(HTMLElement.prototype, SIZES[i] ?? '', { configurable: true, get: () => value }));
    st.ctm = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 300 };
    render(
      <ActionsProvider>
        <SelectionBar />
      </ActionsProvider>,
    );
    select(sel);
  };
  afterEach(() => {
    for (const size of SIZES) Reflect.deleteProperty(HTMLElement.prototype, size);
  });
  const names = (): (string | null)[] => within(screen.getByRole('toolbar')).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
  const press = async (group: string, name: string | RegExp): Promise<void> => userEvent.setup().click(within(screen.getByRole('radiogroup', { name: group })).getByRole('radio', { name }));

  it('is over the middles of the connections, or over the boxes when there are some', () => {
    select(several({ edges: [0, 1] }));
    relayoutOrderBar(st.svg);
    const { rect } = useOrderBar.getState();
    expect(rect).toEqual({ left: 150, top: 25, width: 200, height: 0 });
    expect(orderBarVisible({ rect, pressing: false, usable: true, tool: 'select', selection: selected(), busy: false })).toBe(true);
    select(several({ nodes: ['a'], edges: [1] }));
    expect(useOrderBar.getState().rect).toEqual({ left: 0, top: 0, width: 100, height: 50 });
  });

  it('has only what makes sense for all, and more when there are boxes', () => {
    show(several({ edges: [0, 1] }));
    expect(names()).toEqual(['Color', 'Agregar como paso', 'Comentar esto', 'Eliminar']);
    select(several({ nodes: ['a'], edges: [1] }));
    expect(names()).toEqual(['Color', 'Duplicar', 'Agregar como paso', 'Comentar esto', 'Orden', 'Eliminar']);
  });

  it('gives all of them a colour and a line, one undo step each, and they stay selected', async () => {
    show(several({ edges: [0, 1] }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Color' }));
    const before = steps();
    await press('Línea', 'Guiones');
    expect(edges().map((e) => e.line)).toEqual(['dashed', 'dashed']);
    expect(steps()).toBe(before + 1);
    await press('Línea', 'Continua');
    expect(edges().map((e) => e.line)).toEqual([undefined, undefined]);
    const colors = within(within(screen.getByRole('group', { name: 'Color' })).getAllByRole('radiogroup')[0] ?? document.body).getAllByRole('radio');
    await userEvent.setup().click(colors[2] ?? document.body);
    expect(edges()[0]?.color).toBeDefined();
    expect(edges()[1]?.color).toBe(edges()[0]?.color);
    expect(steps()).toBe(before + 3);
    expect(selected()).toEqual(several({ edges: [0, 1] }));
  });

  it('marks no line when they have different ones, and makes solid one that is dashed by its type', async () => {
    st = stage({ ...FLOW, edges: [{ from: 'a', to: 'b', dash: [2, 2] }, { from: 'b', to: 'c', kind: 'ret' }] });
    measureLines(st.svg);
    show(several({ edges: [0, 1] }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Color' }));
    const line = screen.getByRole('radiogroup', { name: 'Línea' });
    expect(within(line).getAllByRole('radio').map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    await press('Línea', 'Continua');
    expect(edges()).toMatchObject([{ line: 'solid' }, { line: 'solid' }]);
    expect(edges()[0]?.dash).toBeUndefined();
  });

  it('has no line for the relations of a table, which mean something with it', async () => {
    st = stage({ type: 'er', entities: [{ id: 'a' }, { id: 'b' }], relations: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }] }, st.svg.innerHTML, 'er');
    measureLines(st.svg);
    show(several({ edges: [0, 1] }));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Color' }));
    expect(screen.queryByRole('radiogroup', { name: 'Línea' })).toBeNull();
    const [colors] = within(screen.getByRole('group', { name: 'Color' })).getAllByRole('radiogroup');
    await userEvent.setup().click(within(colors ?? document.body).getAllByRole('radio')[1] ?? document.body);
    expect((docNow().relations as JsonObject[]).every((r) => r.color !== undefined)).toBe(true);
  });
});

describe('the properties of several connections', () => {
  it('change all of them, and the boxes beside them keep their own', async () => {
    select(several({ nodes: ['a', 'b'], edges: [0, 1] }));
    render(<Inspector />);
    expect(screen.getByText('4 elementos')).toBeTruthy();
    expect(screen.getByText(/2 nodos, 2 conexiones/)).toBeTruthy();
    const [line] = screen.getAllByRole('radiogroup', { name: 'Línea' });
    await userEvent.setup().click(within(line ?? document.body).getByRole('radio', { name: 'Puntos' }));
    expect(edges().map((e) => e.line)).toEqual(['dotted', 'dotted']);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Izquierda' }));
    expect(selected()).toEqual(several({ nodes: ['a', 'b'], edges: [0, 1] }));
  });

  it('with connections only, there is nothing to line up nor to copy', async () => {
    select(several({ edges: [0, 1] }));
    render(<Inspector />);
    expect(screen.queryByRole('button', { name: 'Izquierda' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Duplicar' })).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(edges()).toEqual([]);
  });
});

describe('the presses on the canvas', () => {
  let canvas: Mounted['canvas'];
  let svg: SVGSVGElement;

  beforeEach(() => {
    const mounted = mountCanvas(st.svg);
    canvas = mounted.canvas;
    svg = mounted.svg();
  });

  afterEach(() => canvas.dispose());

  const line = (index: number): Element => hit(svg, `g.oak-edge[data-index="${index}"] .oak-hit`);
  const box = (id: string): Element => hit(svg, `g.oak-node[data-id="${id}"] rect`);
  const press = (on: Element, more: PointerEventInit = {}): void => {
    for (const type of ['pointerdown', 'pointerup']) on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', clientX: 150, clientY: 25, ...more }));
  };
  const menuOn = (on: Element): void => void on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 150, clientY: 25 }));
  const item = (name: string): HTMLElement => screen.getByRole('menuitem', { name });

  it('Shift + clic adds connections and boxes, and takes them out; a plain one starts again', () => {
    press(line(0));
    expect(selected()).toEqual({ kind: 'edge', index: 0 });
    press(line(1), { shiftKey: true });
    press(box('a'), { shiftKey: true });
    expect(selected()).toEqual(several({ nodes: ['a'], edges: [0, 1] }));
    press(hit(svg, 'g.oak-elabel text'), { shiftKey: true });
    expect(selected()).toEqual(several({ nodes: ['a'], edges: [1] }));
    press(line(0));
    expect(selected()).toEqual({ kind: 'edge', index: 0 });
    press(hit(svg, '.rcn'), { shiftKey: true });
    expect(selected()).toEqual({ kind: 'none' });
  });

  it('a long press on another connection offers to add it, and then to take it out', async () => {
    const user = userEvent.setup();
    render(<ContextMenu />);
    act(() => press(line(0)));
    act(() => menuOn(line(1)));
    expect(selected()).toEqual({ kind: 'edge', index: 1 });
    await user.click(item('Agregar a la selección'));
    expect(selected()).toEqual(several({ edges: [0, 1] }));
    act(() => menuOn(box('b')));
    await user.click(item('Agregar a la selección'));
    expect(selected()).toEqual(several({ nodes: ['b'], edges: [0, 1] }));
    act(() => menuOn(line(0)));
    expect(selected()).toEqual(several({ nodes: ['b'], edges: [0, 1] }));
    await user.click(item('Quitar de la selección'));
    expect(selected()).toEqual(several({ nodes: ['b'], edges: [1] }));
  });

  it('offers neither with nothing else selected', () => {
    render(<ContextMenu />);
    act(() => menuOn(line(0)));
    expect(screen.queryByRole('menuitem', { name: /selección/ })).toBeNull();
    act(() => menuOn(line(0)));
    expect(screen.queryByRole('menuitem', { name: /selección/ })).toBeNull();
    act(() => useContextMenu.setState({ menu: undefined }));
  });

  it('the menu has only what makes sense for all, and gives back all the paths in one undo step', async () => {
    act(() => useDoc.getState().edit((doc) => ({ ...doc, edges: (doc.edges as JsonObject[]).map((e) => ({ ...e, via: [{ x: 150, y: 90 }] })) })));
    select(several({ edges: [0, 1] }));
    render(<ContextMenu />);
    act(() => menuOn(line(0)));
    expect(screen.getAllByRole('menuitem').map((b) => b.firstElementChild?.textContent)).toEqual(['Quitar de la selección', 'Restablecer los recorridos', 'Comentar', 'Eliminar']);
    const before = steps();
    await userEvent.setup().click(item('Restablecer los recorridos'));
    expect([0, 1].map((i) => edgeAt(docNow(), i)?.via)).toEqual([undefined, undefined]);
    expect(steps()).toBe(before + 1);
    expect(selected()).toEqual(several({ edges: [0, 1] }));
    expect(useTools.getState().tool).toBe('select');
  });
});
