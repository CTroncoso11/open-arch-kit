// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleCanvasKey } from '../../hooks/useCanvasKeys';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { edgeAt, findNode } from 'oak-format/engine/model/ops.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { useWorkspace } from '../../store/workspace';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { addAtCenter, deleteSelection, duplicateSelection } from './actions';
import { FLOW, hit, stage, type Stage } from './canvas-fixture';
import { copySelection } from './clipboard';
import { reconnectPlan } from './edge-handles';
import { finishGesture, moveGesture, paintSelection, planFor, restoreGesture, startGesture } from './gestures';
import { LabelEditor } from './LabelEditor';
import { elementDoubleClick, labelDoubleClick, openSelectedLabel, relayoutLabelEditor, useLabelEdit } from './label-edit';
import { drawLocks } from './locks';
import { closeNextMenu, noteInput, openNextMenu, useNextMenu } from './next-menu';
import { NextMenu } from './NextMenu';
import { showStep } from './player/step-focus';
import { useAnimationPanel } from './player/store';
import { realignTracked } from './align-next';
import { autoArrange, nextSpot, quickAddFrom } from './node-actions';
import { plusAt } from './plus-handles';
import { setActiveCanvas } from './registry';
import { ViewFollow } from './view-follow';

setupDom();

let st: Stage;
const pos = (): JsonObject => (docNow().positions ?? {}) as JsonObject;
const steps = (): number => useDoc.getState().past.length;
const press = (target: Element, x = 0, y = 0) => ({ target, clientX: x, clientY: y, shiftKey: false, altKey: false });
const key = (k: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, cancelable: true, ...init });

beforeEach(() => {
  st = stage();
});

afterEach(() => {
  setActiveCanvas(undefined);
  useLabelEdit.getState().set(undefined);
});

describe('a diagram that cannot be changed', () => {
  it.each(['view', 'comment'] as const)('with the access «%s» it has no "+" and its texts do not open', (access) => {
    useDoc.setState({ access });
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    paintSelection(st.svg, useSelection.getState().selection);
    expect(st.svg.querySelectorAll('.qadd')).toHaveLength(0);
    expect(st.svg.querySelectorAll('.oak-ov *').length).toBeGreaterThan(0);
    handleCanvasKey(key('F2'));
    expect(openSelectedLabel()).toBe(false);
    expect(useLabelEdit.getState().edit).toBeUndefined();
  });
});

describe('a double click on a box', () => {
  const press = (query: string, clientX: number, clientY: number): boolean => {
    const target = hit(st.svg, query);
    const text = hit(st.svg, 'g.oak-node[data-id="b"] text');
    text.getBoundingClientRect = () => new DOMRect(240, 40, 30, 14);
    return elementDoubleClick(st.svg, { target, clientX, clientY });
  };

  it('changes the text under the pointer, also when it is just beside the letters', () => {
    useUi.getState().setSide(false);
    expect(press('g.oak-node[data-id="b"] rect', 274, 45)).toBe(true);
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'node', id: 'b' });
    expect(useUi.getState().showSide).toBe(false);
  });

  it('opens its properties away from the text, in place of the open panel', () => {
    useAnimationPanel.getState().setOpen(true);
    expect(press('g.oak-node[data-id="b"] rect', 210, 10)).toBe(true);
    expect(useLabelEdit.getState().edit).toBeUndefined();
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['b'] });
    expect(useAnimationPanel.getState().open).toBe(false);
    expect(useUi.getState().showSide).toBe(true);
  });

  it('still changes the text of a line', () => {
    expect(press('g.oak-elabel text', 0, 0)).toBe(true);
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'edge', index: 0 });
  });
});

describe('rename in place', () => {
  it('opens over a node at the current zoom, saves with Enter as one undo step', async () => {
    st.ctm = { a: 2, b: 0, c: 0, d: 2, e: 10, f: 20 };
    expect(labelDoubleClick(st.svg, { target: hit(st.svg, 'g.oak-node[data-id="b"] text'), clientX: 0, clientY: 0 })).toBe(true);
    const edit = useLabelEdit.getState().edit;
    expect(edit?.place.rect).toEqual({ left: 410, top: 20, width: 200, height: 100 });
    expect(edit?.place.zoom).toBe(2);
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['b'] });
    render(<LabelEditor />);
    const field = screen.getByRole('textbox', { name: 'Renombrar' });
    expect(field).toHaveProperty('value', 'B');
    const before = steps();
    await userEvent.setup().type(field, 'Cobrar{Enter}', { initialSelectionStart: 0, initialSelectionEnd: 1 });
    expect(findNode(docNow(), 'b')?.label).toBe('Cobrar');
    expect(steps()).toBe(before + 1);
    expect(useLabelEdit.getState().edit).toBeUndefined();
    act(() => useDoc.getState().undo());
    expect(findNode(docNow(), 'b')?.label).toBe('B');
  });

  it('writes the name of a constant and not its value, and starts from the text of the template', () => {
    const change = (node: JsonObject): void => {
      const { nodes, ...rest } = FLOW;
      const others = Array.isArray(nodes) ? nodes.filter((other) => typeof other === 'object' && other !== null && !Array.isArray(other) && other.id !== 'a') : [];
      useDoc.setState({ text: JSON.stringify({ ...rest, format: 4, values: { version: '2.1' }, templates: { servicio: { label: 'Servicio {{version}}' } }, nodes: [node, ...others] }) });
    };
    const text = (): string | undefined => useLabelEdit.getState().edit?.text;
    change({ id: 'a', label: 'Oak {{version}}' });
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    expect(openSelectedLabel()).toBe(true);
    expect(text()).toBe('Oak {{version}}');
    change({ id: 'a', as: 'servicio' });
    expect(openSelectedLabel()).toBe(true);
    expect(text()).toBe('Servicio {{version}}');
  });

  it('follows pan and zoom while open, exactly over the node however small it gets', () => {
    labelDoubleClick(st.svg, { target: hit(st.svg, 'g.oak-node[data-id="a"] rect'), clientX: 0, clientY: 0 });
    st.ctm = { a: 0.5, b: 0, c: 0, d: 0.5, e: 100, f: 100 };
    relayoutLabelEditor(st.svg);
    expect(useLabelEdit.getState().edit?.place.rect).toEqual({ left: 100, top: 100, width: 50, height: 25 });
    expect(useLabelEdit.getState().edit?.place.zoom).toBe(0.5);
  });

  it('moves with its node when a re-render shifts it (a new node lined up with its source)', () => {
    st.ctm = { a: 1, b: 0, c: 0, d: 1, e: 300, f: 300 };
    labelDoubleClick(st.svg, { target: hit(st.svg, 'g.oak-node[data-id="a"] rect'), clientX: 0, clientY: 0 });
    const before = useLabelEdit.getState().edit;
    const g = st.svg.querySelector('g.oak-node[data-id="a"]');
    g?.setAttribute('data-x', String(Number(g.getAttribute('data-x')) + 70));
    relayoutLabelEditor(st.svg);
    const after = useLabelEdit.getState().edit;
    expect(after?.box.x).toBe((before?.box.x ?? 0) + 70);
    expect(after?.place.rect.left).toBe((before?.place.rect.left ?? 0) + 70);
    expect(after?.serial).toBe(before?.serial);
  });

  it('Esc cancels and Shift+Enter breaks lines where the label wraps', async () => {
    const user = userEvent.setup();
    labelDoubleClick(st.svg, { target: hit(st.svg, 'g.oak-elabel text'), clientX: 0, clientY: 0 });
    expect(useSelection.getState().selection).toEqual({ kind: 'edge', index: 0 });
    const { unmount } = render(<LabelEditor />);
    await user.type(screen.getByRole('textbox'), 'x{Escape}');
    expect(edgeAt(docNow(), 0)?.label).toBe('sí');
    unmount();
    labelDoubleClick(st.svg, { target: hit(st.svg, 'g.oak-edge[data-index="1"] path'), clientX: 0, clientY: 0 });
    expect(useLabelEdit.getState().edit?.box).toEqual({ x: 270, y: 17, w: 160, h: 16 });
    render(<LabelEditor />);
    await user.type(screen.getByRole('textbox'), 'uno{Shift>}{Enter}{/Shift}dos{Enter}');
    expect(edgeAt(docNow(), 1)?.label).toBe('uno\ndos');
  });

  it('opens on an edge label hidden under the bend grip of the selected edge', () => {
    const grip = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    grip.setAttribute('class', 'rmid');
    const ov = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    ov.setAttribute('class', 'oak-ov');
    ov.appendChild(grip);
    st.svg.appendChild(ov);
    const label = hit(st.svg, 'g.oak-elabel text');
    Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: () => [grip, label, st.svg] });
    try {
      expect(labelDoubleClick(st.svg, { target: grip, clientX: 150, clientY: 13 })).toBe(true);
      expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'edge', index: 0 });
    } finally {
      Reflect.deleteProperty(document, 'elementsFromPoint');
    }
  });

  it('renames a lane from its title strip (titles drawn outside the group), exactly over the strip', () => {
    st = stage(
      { ...FLOW, lanes: [{ id: 'l1', title: 'Cliente', nodes: ['a', 'b', 'c'] }] },
      '<g class="oak-lane" data-id="l1" data-x="-20" data-y="-40" data-w="600" data-h="140"><rect/></g><text class="t-zone">Cliente</text>',
    );
    const title = hit(st.svg, 'text.t-zone');
    expect(labelDoubleClick(st.svg, { target: title, clientX: 10, clientY: -30 })).toBe(true);
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'lane', id: 'l1' });
    expect(useLabelEdit.getState().edit?.place.rect).toEqual({ left: -20, top: -40, width: 280, height: 30 });
    useLabelEdit.getState().set(undefined);
    expect(labelDoubleClick(st.svg, { target: title, clientX: 10, clientY: 60 })).toBe(false);
  });

  const LOOKED =
    '<g class="oak-node" data-id="a" data-x="0" data-y="0" data-w="200" data-h="100"><rect/>' +
    '<text x="10" y="21" class="t-lbl" style="font-size:16px;font-family:Georgia;fill:#7c3aed">A</text><text class="t-sm">nota</text></g>';

  it('types in the rendered look of the label (font, size × zoom, colour, alignment) with no frame of its own', () => {
    st = stage(FLOW, LOOKED);
    const label = hit(st.svg, 'text.t-lbl');
    Object.defineProperty(label, 'getBBox', { value: () => ({ x: 10, y: 8, width: 12, height: 16 }) });
    st.ctm = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 };
    expect(labelDoubleClick(st.svg, { target: label, clientX: 0, clientY: 0 })).toBe(true);
    const look = useLabelEdit.getState().edit?.place.look;
    expect(look).toMatchObject({ family: 'Georgia', size: 16, lineHeight: 20, align: 'left', valign: 'top', inset: { top: 6, right: 10, bottom: 6, left: 10 } });
    expect(['#7c3aed', 'rgb(124, 58, 237)']).toContain(look?.color);
    render(<LabelEditor />);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Renombrar' });
    expect(field.style).toMatchObject({ fontFamily: 'Georgia', fontSize: '32px', lineHeight: '40px', textAlign: 'left' });
    expect(field.className).toContain('bg-transparent');
    expect(field.className).not.toMatch(/border-2|shadow-\[|bg-white/);
    const frame = field.parentElement;
    expect(frame?.style).toMatchObject({ left: '0px', top: '0px', width: '400px', height: '200px', padding: '12px 20px', justifyContent: 'flex-start' });
    expect(frame?.className).not.toMatch(/(^|\s)(border|shadow|bg-|ring)/);
  });

  it('hides the text that is written and fades the others of the element, again after a re-render, and puts them back when closed', async () => {
    const body = `${LOOKED}<g class="oak-node" data-id="b" data-x="300" data-y="0" data-w="100" data-h="50"><text>B</text></g>`;
    st = stage(FLOW, body);
    labelDoubleClick(st.svg, { target: hit(st.svg, 'text.t-lbl'), clientX: 0, clientY: 0 });
    const seen = (): string[] => [...st.svg.querySelectorAll<SVGTextElement>('g.oak-node[data-id="a"] text')].map((t) => t.style.visibility || t.style.opacity);
    expect(seen()).toEqual(['hidden', '0.35']);
    expect(hit(st.svg, 'g.oak-node[data-id="b"] text').getAttribute('style')).toBeNull();
    st.svg.innerHTML = body;
    relayoutLabelEditor(st.svg);
    expect(seen()).toEqual(['hidden', '0.35']);
    render(<LabelEditor />);
    await userEvent.setup().type(screen.getByRole('textbox', { name: 'Renombrar' }), '{Escape}');
    expect(useLabelEdit.getState().edit).toBeUndefined();
    expect(seen()).toEqual(['', '']);
  });

  it('edits an edge label in a transparent band at least 160 wide around it, growing around its middle as lines wrap', () => {
    st.ctm = { a: 2, b: 0, c: 0, d: 2, e: 0, f: 0 };
    labelDoubleClick(st.svg, { target: hit(st.svg, 'g.oak-elabel text'), clientX: 0, clientY: 0 });
    const edit = useLabelEdit.getState().edit;
    expect(edit?.box).toEqual({ x: 70, y: 5, w: 160, h: 16 });
    expect(edit?.place).toMatchObject({ rect: { left: 140, top: 10, width: 320, height: 32 }, maxHeight: 160 });
    expect(hit(st.svg, 'g.oak-elabel text').getAttribute('style')).toContain('visibility: hidden');
    render(<LabelEditor />);
    const frame = screen.getByRole('textbox', { name: 'Renombrar' }).parentElement;
    expect(frame?.style).toMatchObject({ left: '140px', top: '26px', width: '320px', minHeight: '32px', maxHeight: '160px', transform: 'translateY(-50%)' });
    expect(frame?.className).not.toMatch(/(^|\s)(border|shadow|bg-|ring)/);
  });

  it('F2 and Enter rename the selection', () => {
    useSelection.getState().select({ kind: 'node', ids: ['c'] });
    expect(handleCanvasKey(key('F2'))).toBe(true);
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'node', id: 'c' });
    useLabelEdit.getState().set(undefined);
    useSelection.getState().select({ kind: 'edge', index: 1 });
    expect(handleCanvasKey(key('Enter'))).toBe(true);
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'edge', index: 1 });
  });
});

describe('the pieces of a step', () => {
  const handles = (): number => {
    paintSelection(st.svg, useSelection.getState().selection);
    expect(st.svg.querySelectorAll('.ov-sel .sel').length).toBeGreaterThan(0);
    return st.svg.querySelectorAll('.qadd, .trn').length;
  };
  beforeEach(() => useAnimationPanel.getState().show('steps'));
  afterEach(() => {
    useAnimationPanel.getState().setOpen(false);
    useUi.setState({ viewport: 1440, viewportHeight: 900 });
  });

  it.each([390, 820, 1440])('have only their outline while the panel is open, with %s px of width', (viewport) => {
    useUi.setState({ viewport });
    showStep({ ids: ['a'] });
    expect(handles()).toBe(0);
    useAnimationPanel.getState().setOpen(false);
    expect(handles()).toBe(5);
  });

  it('a selection made by hand keeps its handles on a desktop, and on a phone there is no room for them', () => {
    showStep({ ids: ['a'] });
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    expect(handles()).toBe(5);
    useUi.setState({ viewport: 390, viewportHeight: 844 });
    expect(handles()).toBe(0);
  });
});

describe('"+" quick add', () => {
  it('shows four buttons only for a single selected node', () => {
    paintSelection(st.svg, { kind: 'node', ids: ['a'] });
    const buttons = st.svg.querySelectorAll('.qadd');
    expect([...buttons].map((b) => b.getAttribute('data-side'))).toEqual(['top', 'right', 'bottom', 'left']);
    expect(plusAt(buttons[1]?.querySelector('circle') ?? null)).toEqual({ id: 'a', side: 'right' });
    expect(planFor(st.svg, press(hit(st.svg, '.qadd[data-side="right"] circle')))).toMatchObject({ mode: 'connect', from: 'a' });
    paintSelection(st.svg, { kind: 'node', ids: ['a', 'b'] });
    expect(st.svg.querySelectorAll('.qadd')).toHaveLength(0);
  });

  it('adds a connected node of the same kind on that side, selects it and opens the editor; its id follows the first rename', async () => {
    st.svg.insertAdjacentHTML('afterbegin', '<g class="oak-node" data-id="nueva-accion" data-x="560" data-y="0" data-w="160" data-h="56"></g>');
    const before = steps();
    expect(quickAddFrom('c', 'right')).toBe(true);
    expect(steps()).toBe(before + 1);
    expect(findNode(docNow(), 'nueva-accion')).toEqual({ id: 'nueva-accion', kind: 'action', label: 'Nueva acción' });
    expect(pos()['nueva-accion']).toEqual({ x: 560, y: -5 });
    expect(edgeAt(docNow(), 2)).toEqual({ from: 'c', to: 'nueva-accion' });
    expect(st.followed).toEqual([['nueva-accion']]);
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'node', id: 'nueva-accion' });
    render(<LabelEditor />);
    await userEvent.setup().type(screen.getByRole('textbox'), 'Validar pago{Enter}', { initialSelectionStart: 0, initialSelectionEnd: 12 });
    expect(findNode(docNow(), 'validar-pago')?.label).toBe('Validar pago');
    expect(edgeAt(docNow(), 2)).toEqual({ from: 'c', to: 'validar-pago' });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['validar-pago'] });
    expect(steps()).toBe(before + 2);
  });
});

describe('"what comes next" menu', () => {
  afterEach(() => closeNextMenu());

  it('opens beside the node with a ghost, the likely shape first, and creates the typed step in one undo step', async () => {
    expect(openNextMenu('c', 'right')).toBe(true);
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['c'] });
    paintSelection(st.svg, useSelection.getState().selection);
    expect(st.svg.querySelectorAll('.next-ghost').length).toBe(3);
    render(<NextMenu />);
    const tiles = within(screen.getByRole('dialog')).getAllByRole('button').slice(0, 4);
    expect(tiles.map((b) => b.getAttribute('aria-label'))).toEqual(['Proceso', 'Decisión', 'Fin', 'Nota']);
    expect(tiles[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('Probable')).toBeNull();
    expect(screen.getByRole('dialog', { name: '¿Qué sigue?' })).toBeTruthy();
    const before = steps();
    await userEvent.setup().type(screen.getByRole('textbox'), 'Cobrar{Enter}');
    expect(findNode(docNow(), 'cobrar')).toMatchObject({ kind: 'action', label: 'Cobrar' });
    expect(edgeAt(docNow(), 2)).toEqual({ from: 'c', to: 'cobrar' });
    expect(steps()).toBe(before + 1);
    expect(useNextMenu.getState().menu).toBeUndefined();
    expect(useLabelEdit.getState().edit).toBeUndefined();
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['cobrar'] });
  });

  it('creates the clicked shape and opens the rename field when nothing was typed', async () => {
    st.svg.insertAdjacentHTML('afterbegin', '<g class="oak-node" data-id="condicion" data-x="400" data-y="120" data-w="160" data-h="56"></g>');
    openNextMenu('c', 'bottom');
    render(<NextMenu />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Más formas…' }));
    await user.click(screen.getByRole('button', { name: 'Decisión' }));
    expect(findNode(docNow(), 'condicion')).toMatchObject({ kind: 'decision' });
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'node', id: 'condicion' });
  });

  it('lists more shapes on demand without duplicate Inicio/Fin and closes with Escape or when the selection changes', async () => {
    openNextMenu('c', 'right');
    render(<NextMenu />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Más formas…' }));
    expect(screen.getByRole('button', { name: 'Fork/Join' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Terminador (Inicio/Fin)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Inicio' })).toBeNull();
    await userEvent.setup().type(screen.getByRole('textbox'), '{Escape}');
    expect(useNextMenu.getState().menu).toBeUndefined();
    openNextMenu('c', 'right');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    expect(handleCanvasKey(key('Escape'))).toBe(true);
    expect(useNextMenu.getState().menu).toBeUndefined();
    openNextMenu('c', 'right');
    act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
    expect(useNextMenu.getState().menu).toBeUndefined();
  });

  it('marks a shape as probable only when the diagram shows it, with the evidence', () => {
    st = stage({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b', kind: 'decision' }, { id: 'c' }], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }] });
    openNextMenu('c', 'right');
    render(<NextMenu />);
    expect(screen.getByRole('button', { name: 'Decisión (probable)' })).toBeTruthy();
    expect(screen.getByText('Después de «Proceso», aquí sigue «Decisión» en 1 de 1 caso.')).toBeTruthy();
  });

  it('does not take the click of the touch that opened it, but takes one of its own and the one of a screen reader', () => {
    openNextMenu('c', 'right');
    render(<NextMenu />);
    const tile = screen.getByRole('button', { name: 'Nota' });
    const before = steps();
    fireEvent.click(tile, { detail: 1 });
    expect(steps()).toBe(before);
    expect(useNextMenu.getState().menu).toBeDefined();
    fireEvent.pointerDown(tile);
    fireEvent.click(tile, { detail: 1 });
    expect(steps()).toBe(before + 1);
    act(() => void openNextMenu('c', 'right'));
    fireEvent.click(screen.getByRole('button', { name: 'Nota' }), { detail: 0 });
    expect(steps()).toBe(before + 2);
  });

  it('keeps the marked shape when the pointer only passes over another tile', async () => {
    openNextMenu('c', 'right');
    render(<NextMenu />);
    const user = userEvent.setup();
    await user.hover(screen.getByRole('button', { name: 'Nota' }));
    await user.type(screen.getByRole('textbox'), 'Cobrar{Enter}');
    expect(findNode(docNow(), 'cobrar')).toMatchObject({ kind: 'action' });
  });

  it('cycles the marked shape with the arrows and says which one Enter creates', async () => {
    openNextMenu('c', 'right');
    render(<NextMenu />);
    await userEvent.setup().type(screen.getByRole('textbox'), '{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Decisión' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Se creará: Decisión')).toBeTruthy();
  });

  it('opens from the keyboard with Alt+arrow on the selected node, and not without one', () => {
    useSelection.getState().clear();
    expect(handleCanvasKey(key('ArrowDown', { altKey: true }))).toBe(false);
    useSelection.getState().select({ kind: 'node', ids: ['b'] });
    expect(handleCanvasKey(key('ArrowDown', { altKey: true }))).toBe(true);
    expect(useNextMenu.getState().menu).toMatchObject({ id: 'b', side: 'bottom', touch: false });
  });

  it('does not focus the name field when opened by touch, so no on-screen keyboard covers it', () => {
    noteInput('touch');
    openNextMenu('c', 'right');
    render(<NextMenu />);
    expect(document.activeElement?.getAttribute('role')).toBe('dialog');
    noteInput('mouse');
  });

  it('draws named "+" buttons with a larger hit area, at any zoom', () => {
    paintSelection(st.svg, { kind: 'node', ids: ['a'] });
    const right = st.svg.querySelector('.qadd[data-side="right"]');
    expect(right?.getAttribute('role')).toBe('button');
    expect(right?.getAttribute('aria-label')).toBe('Añadir siguiente a la derecha');
    expect(right?.querySelector('.qadd-hit')?.getAttribute('r')).toBe('12');
    st.ctm = { a: 0.3, b: 0, c: 0, d: 0.3, e: 0, f: 0 };
    paintSelection(st.svg, { kind: 'node', ids: ['a'] });
    expect(st.svg.querySelectorAll('.qadd')).toHaveLength(4);
  });

  it('lands the new node on its spot before it is drawn: centred on its source, near edge where the ghost had it', () => {
    const big = (id: string, x: number): string =>
      `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="0" data-w="200" data-h="80"><rect/><text>${id}</text></g>`;
    st = stage(FLOW, big('a', 0) + big('b', 300) + big('c', 600));
    const spot = nextSpot('c', 'bottom');
    expect(spot && spot.x + spot.w / 2).toBe(700);
    expect(quickAddFrom('c', 'bottom', { label: 'Cobrar con tarjeta' })).toBe(true);
    const at = (): { x: number; y: number } => pos()['cobrar-con-tarjeta'] as { x: number; y: number };
    const before = steps();
    const wide = 260;
    const drawn = (): Record<string, Box> => ({ 'cobrar-con-tarjeta': { x: at().x, y: at().y, w: wide, h: 50 } });
    expect(realignTracked(drawn(), false)).toBe(true);
    expect(realignTracked(drawn(), true)).toBe(true);
    expect(at().x + wide / 2).toBe(700);
    expect(at().y).toBe(spot?.y);
    expect(steps()).toBe(before);
    expect(realignTracked(drawn(), true)).toBe(false);
  });

  it('keeps the edge facing the source on the ghost for a "+" on the left or on top, whatever the real size', () => {
    const spot = nextSpot('b', 'left');
    expect(quickAddFrom('b', 'left')).toBe(true);
    const sel = useSelection.getState().selection;
    const [made] = sel.kind === 'node' ? sel.ids : [];
    const p = (): { x: number; y: number } => pos()[made ?? ''] as { x: number; y: number };
    const drawn = (): Record<string, Box> => ({ [made ?? '']: { x: p().x, y: p().y, w: 110, h: 40 } });
    expect(realignTracked(drawn(), true)).toBe(true);
    expect(spot && p().x + 110).toBe(spot && spot.x + spot.w);
    expect(spot && p().y + 20).toBe(spot && spot.y + spot.h / 2);
    expect(realignTracked(drawn(), true)).toBe(false);
  });

  it('offers catalog shapes first and keeps the techs under "Más formas…"', async () => {
    st = stage({ type: 'architecture', nodes: [{ id: 'a', tech: 'aws.cognito' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }], edges: [] }, undefined, 'architecture');
    openNextMenu('c', 'right');
    render(<NextMenu />);
    const tiles = within(screen.getByRole('dialog')).getAllByRole('button').slice(0, 4);
    expect(tiles.map((b) => b.getAttribute('aria-label'))).toEqual(['Caja', 'Persona', 'Persona externa', 'Sistema de software']);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Persona' }));
    const made = (docNow().nodes as JsonObject[]).find((n) => !['a', 'b', 'c'].includes(String(n.id)));
    expect(made).toMatchObject({ kind: 'person', title: 'Persona' });
  });

  it('carries the typed name into the tech search of "Más formas…" when a tech matches it', async () => {
    st = stage({ type: 'architecture', nodes: [{ id: 'c', title: 'C' }], edges: [] }, undefined, 'architecture');
    useWorkspace.setState({ vocab: { tech: [{ key: 'redis', title: 'Redis', category: 'Datos' }, { key: 'kafka', title: 'Kafka', category: 'Mensajería' }], icons: [], enums: {} } });
    openNextMenu('c', 'right');
    render(<NextMenu />);
    const user = userEvent.setup();
    await user.type(screen.getByRole('textbox', { name: 'Nombre del siguiente paso' }), 'redis');
    await user.click(screen.getByRole('button', { name: 'Más formas…' }));
    expect(screen.getByRole('textbox', { name: 'Buscar tecnología' })).toHaveProperty('value', 'redis');
    expect(screen.queryByRole('button', { name: 'Kafka' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Redis' })).toBeTruthy();
  });

  it('draws line thumbnails in the tiles and under "Más formas…"', async () => {
    openNextMenu('c', 'right');
    render(<NextMenu />);
    const dialog = screen.getByRole('dialog');
    const thumbs = (): Element[] => [...dialog.querySelectorAll('svg[viewBox="0 0 40 28"]')];
    expect(thumbs().length).toBeGreaterThan(0);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Más formas…' }));
    const all = thumbs();
    expect(all.length).toBeGreaterThan(4);
    for (const svg of all) {
      for (const part of svg.querySelectorAll('path, rect, ellipse')) {
        expect(['none', 'currentColor', 'var(--color-white, #ffffff)']).toContain(part.getAttribute('fill'));
        const stroke = part.getAttribute('stroke');
        if (stroke) expect(stroke).toBe('currentColor');
      }
    }
  });

  it('opens where a connection is dropped on empty canvas, not next to its own node', () => {
    const drop = (x: number, y: number): void => {
      const g = startGesture(st.svg, { mode: 'connect', from: 'c', p0: { x: 500, y: 25 } });
      if (g?.mode !== 'connect') throw new Error('sin gesto');
      g.p = { x, y };
      finishGesture(st.svg, g);
    };
    drop(510, 30);
    expect(useNextMenu.getState().menu).toBeUndefined();
    drop(450, 300);
    const menu = useNextMenu.getState().menu;
    expect(menu?.side).toBe('bottom');
    expect(menu && menu.ghost.x + menu.ghost.w / 2).toBe(450);
  });
});

describe('reconnect edges', () => {
  const drag = (end: 'from' | 'to', at: { x: number; y: number }): boolean => {
    paintSelection(st.svg, { kind: 'edge', index: 1 });
    const begin = reconnectPlan(st.svg, hit(st.svg, `.rcn[data-end="${end}"]`));
    const d = begin?.(st.svg);
    if (!d) throw new Error('sin arrastre');
    d.move(at, false);
    return d.finish();
  };

  it('draws a handle on each end and moves the dragged end onto another node', () => {
    paintSelection(st.svg, { kind: 'edge', index: 1 });
    const handles = [...st.svg.querySelectorAll('.rcn')].map((h) => [h.getAttribute('data-end'), h.getAttribute('cx')]);
    expect(handles).toEqual([
      ['from', '300'],
      ['to', '400'],
    ]);
    expect(drag('from', { x: 50, y: 25 })).toBe(true);
    expect(edgeAt(docNow(), 1)).toEqual({ from: 'a', to: 'c' });
  });

  it('refuses self-loops and duplicates with a toast', () => {
    expect(drag('to', { x: 250, y: 25 })).toBe(false);
    expect(useUi.getState().toast).toBe('Este diagrama no admite conexiones de un nodo consigo mismo');
    drag('from', { x: 50, y: 25 });
    expect(drag('to', { x: 250, y: 25 })).toBe(false);
    expect(useUi.getState().toast).toBe('Esa conexión ya existe');
    expect(edgeAt(docNow(), 1)).toEqual({ from: 'a', to: 'c' });
    expect(drag('to', { x: 900, y: 900 })).toBe(false);
  });
});

describe('placement, duplicate, distribute, locks, auto-layout', () => {
  it('places a palette node next to the selection, off nodes and edges', () => {
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    addAtCenter({ type: 'flow', shape: 'action' });
    expect(pos()['nueva-accion']).toEqual({ x: -8, y: 104 });
    expect(st.followed).toEqual([['nueva-accion']]);
    useSelection.getState().clear();
    addAtCenter({ type: 'flow', shape: 'decision' });
    expect(pos().condicion).toEqual({ x: 168, y: 264 });
  });

  it('places a catalog shape item next to the selection', () => {
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    addAtCenter({ type: 'shape', id: 'flow-database' });
    const made = (docNow().nodes as JsonObject[]).find((n) => !['a', 'b', 'c'].includes(String(n.id)));
    expect(made).toMatchObject({ kind: 'database', label: 'Base de datos' });
  });

  it('Ctrl+D puts the copy beside the original and selects it', () => {
    useSelection.getState().select({ kind: 'node', ids: ['c'] });
    expect(duplicateSelection()).toBe(true);
    expect(pos()['c-2']).toEqual({ x: 560, y: 0 });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['c-2'] });
    expect(st.followed).toEqual([['c-2']]);
  });

  it('Ctrl+D copies the edges between the duplicated nodes', () => {
    useSelection.getState().select({ kind: 'node', ids: ['b', 'c'] });
    expect(duplicateSelection()).toBe(true);
    expect(edgeAt(docNow(), 2)).toEqual({ from: 'b-2', to: 'c-2' });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['b-2', 'c-2'] });
  });

  it('Alt+Shift+H distributes three or more nodes in one step', () => {
    useSelection.getState().select({ kind: 'node', ids: ['a', 'b', 'c'] });
    const before = steps();
    expect(handleCanvasKey(key('H', { altKey: true, shiftKey: true, code: 'KeyH' }))).toBe(true);
    expect(steps()).toBe(before + 1);
    useSelection.getState().select({ kind: 'node', ids: ['a', 'b'] });
    expect(handleCanvasKey(key('V', { altKey: true, shiftKey: true, code: 'KeyV' }))).toBe(true);
    expect(useUi.getState().toast).toBe('Selecciona al menos 3 nodos para distribuir.');
  });

  it('locked nodes do not start a drag and show a padlock', () => {
    st = stage({ ...FLOW, positions: { a: { x: 0, y: 0, locked: true } } });
    expect(planFor(st.svg, press(hit(st.svg, 'g.oak-node[data-id="a"] rect')))).toMatchObject({ mode: 'custom' });
    useSelection.getState().select({ kind: 'node', ids: ['a', 'b'] });
    expect(planFor(st.svg, press(hit(st.svg, 'g.oak-node[data-id="b"] rect')))).toMatchObject({ mode: 'node', ids: ['b'] });
    drawLocks(st.svg, docNow());
    expect([...st.svg.querySelectorAll('.lock')].map((l) => l.getAttribute('data-id'))).toEqual(['a']);
  });

  it('Auto-ordenar asks for a fit after the new render', () => {
    st = stage({ ...FLOW, positions: { a: { x: 0, y: 0 } } });
    expect(autoArrange()).toBe(true);
    expect(docNow().positions).toBeUndefined();
    expect(st.fits).toBe(1);
    expect(autoArrange()).toBe(false);
  });

  it('ViewFollow fits after auto-layout and reveals new nodes only when they land off screen', () => {
    const seen: string[] = [];
    const v = new ViewFollow({ fit: () => seen.push('fit'), reveal: (b) => seen.push(`reveal ${b.x}`), visible: (b) => b.x < 300 });
    v.follow(['c'], () => seen.push('then'));
    v.follow(['a']);
    v.follow(['ghost'], () => seen.push('ghost'));
    v.requestFit();
    v.rendered(st.svg);
    expect(seen).toEqual(['fit', 'reveal 400', 'then']);
    v.rendered(st.svg);
    v.rendered(st.svg);
    expect(seen).toEqual(['fit', 'reveal 400', 'then', 'ghost']);
  });
});

describe('quick add in lanes', () => {
  it('a step that does not fit in its lane goes to the lane where it is drawn, so no lane covers another', () => {
    const lane = (id: string, y: number, h: number): string => `<g class="oak-lane" data-id="${id}" data-x="-20" data-y="${y}" data-w="700" data-h="${h}"><rect/></g>`;
    const node = (id: string, x: number, y: number): string => `<g class="oak-node" data-id="${id}" data-x="${x}" data-y="${y}" data-w="100" data-h="50"><rect/><text>${id}</text></g>`;
    st = stage(
      { ...FLOW, nodes: [...(FLOW.nodes as JsonObject[]), { id: 'd', label: 'D' }], lanes: [{ id: 'l1', nodes: ['a', 'b', 'c'] }, { id: 'l2', nodes: ['d'] }] },
      lane('l1', -20, 100) + lane('l2', 80, 2000) + node('a', 0, 0) + node('b', 200, 0) + node('c', 400, 0) + node('d', 400, 300),
    );
    expect(quickAddFrom('b', 'bottom', { label: 'Normalizar' })).toBe(true);
    const lanes = docNow().lanes as JsonObject[];
    expect(lanes.find((l) => l.id === 'l2')?.nodes).toContain('normalizar');
    expect(lanes.find((l) => l.id === 'l1')?.nodes).not.toContain('normalizar');
  });
});

describe('selection box', () => {
  const at = (x: number, y: number, keys: { shiftKey?: boolean; altKey?: boolean; pointerType?: string } = {}) => ({ target: st.svg, clientX: x, clientY: y, shiftKey: false, altKey: false, ...keys });
  const shiftPress = (x: number, y: number) => at(x, y, { shiftKey: true });
  const begin = (from: ReturnType<typeof at>) => {
    const plan = planFor(st.svg, from);
    const g = plan && startGesture(st.svg, plan);
    if (!g) throw new Error('sin gesto');
    return g;
  };
  const selection = () => useSelection.getState().selection;

  it('a drag on empty canvas selects what the box holds whole, in place of the selection; Alt also takes what it touches', () => {
    useSelection.getState().select({ kind: 'node', ids: ['c'] });
    const g = begin(at(-20, -20));
    moveGesture(st.svg, g, at(250, 80));
    expect(st.svg.querySelector('.ov-drop .ghost')).not.toBeNull();
    expect(selection()).toEqual({ kind: 'several', nodes: ['a'], shapes: [], zones: [], edges: [0] });
    moveGesture(st.svg, g, at(180, 80));
    expect(selection()).toEqual({ kind: 'node', ids: ['a'] });
    moveGesture(st.svg, g, at(180, 80, { altKey: true }));
    expect(selection()).toEqual({ kind: 'several', nodes: ['a'], shapes: [], zones: [], edges: [0] });
    moveGesture(st.svg, g, at(250, 80, { altKey: true }));
    expect(selection()).toEqual({ kind: 'several', nodes: ['a', 'b'], shapes: [], zones: [], edges: [0] });
    finishGesture(st.svg, g);
    expect(st.svg.querySelector('.ov-drop .ghost')).toBeNull();
    expect(selection()).toEqual({ kind: 'several', nodes: ['a', 'b'], shapes: [], zones: [], edges: [0] });
  });

  it('with Shift it adds to the selection; around nothing it leaves none', () => {
    useSelection.getState().select({ kind: 'node', ids: ['c'] });
    moveGesture(st.svg, begin(shiftPress(-20, -20)), shiftPress(350, 80));
    expect(selection()).toEqual({ kind: 'several', nodes: ['c', 'a', 'b'], shapes: [], zones: [], edges: [0] });
    moveGesture(st.svg, begin(at(-90, -90)), at(-60, -60));
    expect(selection()).toEqual({ kind: 'none' });
  });

  it('a finger still pans', () => {
    expect(planFor(st.svg, at(-20, -20, { pointerType: 'touch' }))).toBeUndefined();
  });

  it('takes nodes and free shapes together, and they move, copy and go as one step each', () => {
    const shape = '<g class="oak-shape" data-id="r" data-kind="rect" data-x="0" data-y="100" data-w="80" data-h="40"><rect class="sh-body" data-body/></g>';
    st = stage({ ...FLOW, shapes: [{ id: 'r', kind: 'rect', x: 0, y: 100, width: 80, height: 40 }] }, `${st.svg.querySelector('g.oak-node[data-id="a"]')?.outerHTML ?? ''}${shape}`);
    moveGesture(st.svg, begin(at(-20, -20)), at(150, 160));
    expect(selection()).toEqual({ kind: 'mixed', nodes: ['a'], shapes: ['r'], zones: [] });

    const node = st.svg.querySelector('g.oak-node[data-id="a"] rect');
    const drag = planFor(st.svg, { ...at(20, 20), target: node });
    expect(drag).toMatchObject({ mode: 'mixed' });
    const g = drag && startGesture(st.svg, drag);
    if (!g) throw new Error('sin gesto');
    moveGesture(st.svg, g, { ...at(60, 60, { altKey: true }), target: node });
    finishGesture(st.svg, g);
    const moved = docNow();
    expect(moved.shapes).toMatchObject([{ id: 'r', x: 40, y: 140 }]);
    expect(moved.positions).toMatchObject({ a: { x: 40, y: 40 } });
    expect(selection()).toEqual({ kind: 'mixed', nodes: ['a'], shapes: ['r'], zones: [] });
    useDoc.getState().undo();
    expect(docNow()).toMatchObject({ shapes: [{ id: 'r', x: 0, y: 100 }] });

    expect(copySelection()).toMatchObject({ nodes: [{ id: 'a' }], shapes: [{ id: 'r' }] });
    expect(deleteSelection()).toBe(true);
    expect(docNow().shapes).toBeUndefined();
    expect((docNow().nodes as JsonObject[]).map((n) => n.id)).not.toContain('a');
  });

  it('a cancelled box puts the selection back', () => {
    const plan = planFor(st.svg, shiftPress(-20, -20));
    const g = plan && startGesture(st.svg, plan);
    if (!g) throw new Error('sin gesto');
    moveGesture(st.svg, g, shiftPress(350, 80));
    restoreGesture(st.svg, g);
    expect(useSelection.getState().selection).toEqual({ kind: 'none' });
  });
});
