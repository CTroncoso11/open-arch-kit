// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { edgeAt, findNode, nodeIds } from 'oak-format/engine/model/ops.js';
import { useCanvas } from '../../store/canvas';
import { useComments } from '../../store/comments';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { docNow } from '../inspector/parts/test-utils';
import { announceCanvasPress } from '../ui/usePopover';
import { FLOW, hit, stage, type Stage } from './canvas-fixture';
import { ContextMenu } from './ContextMenu';
import { inSelection, openContextMenu, useContextMenu } from './context-menu';
import { setActiveCanvas } from './registry';

setupDom();

let st: Stage;

beforeEach(() => {
  st = stage();
});

afterEach(() => setActiveCanvas(undefined));

const open = (selector: string, x = 250, y = 25): void => {
  act(() => openContextMenu(st.svg, { target: hit(st.svg, selector), clientX: x, clientY: y }));
};

const items = (): string[] => screen.getAllByRole('menuitem').map((b) => b.firstElementChild?.textContent ?? '');

describe('canvas context menu', () => {
  it('a right click keeps a multiple selection that holds the clicked node', () => {
    useSelection.getState().select({ kind: 'node', ids: ['a', 'b'] });
    expect(inSelection(hit(st.svg, 'g.oak-node[data-id="b"] rect'))).toBe(true);
    expect(inSelection(hit(st.svg, 'g.oak-node[data-id="c"] rect'))).toBe(false);
    expect(inSelection(hit(st.svg, 'g.oak-edge path'))).toBe(false);
  });

  it('offers the node actions and runs them as one step each', async () => {
    useSelection.getState().select({ kind: 'node', ids: ['b'] });
    render(<ContextMenu />);
    open('g.oak-node[data-id="b"] rect');
    expect(items()).toEqual(['Renombrar', 'Duplicar', 'Hacer un elemento de esta caja', 'Agrupar', 'Traer al frente', 'Traer adelante', 'Enviar atrás', 'Enviar al fondo', 'Comentar', 'Eliminar']);
    expect(document.activeElement).toBe(screen.getAllByRole('menuitem')[0]);
    const before = useDoc.getState().past.length;
    await userEvent.setup().click(screen.getByRole('menuitem', { name: /Duplicar/ }));
    expect(nodeIds(docNow())).toHaveLength(4);
    expect(useDoc.getState().past.length).toBe(before + 1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('deletes and comments on the element under the click', async () => {
    const user = userEvent.setup();
    useSelection.getState().select({ kind: 'node', ids: ['b'] });
    render(<ContextMenu />);
    open('g.oak-node[data-id="b"] rect', 250, 25);
    await user.click(screen.getByRole('menuitem', { name: /Comentar/ }));
    expect(useComments.getState().draft).toEqual({ at: { x: 250, y: 25 }, on: 'b' });
    open('g.oak-node[data-id="b"] rect');
    await user.click(screen.getByRole('menuitem', { name: /Eliminar/ }));
    expect(findNode(docNow(), 'b')).toBeUndefined();
  });

  it('on empty canvas offers select all and fit; arrows move, Escape and a canvas press close it', async () => {
    const user = userEvent.setup();
    render(<ContextMenu />);
    open('g.oak-elabel text', 600, 300);
    act(() => useSelection.getState().clear());
    expect(items()).toEqual(['Seleccionar todo', 'Ajustar a la vista', 'Comentar aquí']);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getAllByRole('menuitem')[1]);
    const fit = useCanvas.getState().fitTick;
    await user.keyboard('{Enter}');
    expect(useCanvas.getState().fitTick).toBe(fit + 1);
    expect(screen.queryByRole('menu')).toBeNull();
    open('g.oak-elabel text');
    await user.keyboard('{Escape}');
    expect(useContextMenu.getState().menu).toBeUndefined();
    open('g.oak-elabel text');
    act(() => announceCanvasPress(window));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a comment-only document offers only the comment', () => {
    useDoc.setState({ access: 'comment' });
    useSelection.getState().select({ kind: 'node', ids: ['b'] });
    render(<ContextMenu />);
    open('g.oak-node[data-id="b"] rect');
    expect(items()).toEqual(['Comentar']);
  });

  it('resets the manual path of the selected edge through the shared command in one step', async () => {
    st = stage({ ...FLOW, edges: [{ from: 'a', to: 'b', label: 'sí', via: [{ x: 150, y: 0 }], exit: 'top' }] });
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<ContextMenu />);
    open('g.oak-edge[data-index="0"] path');
    expect(items()).toContain('Restablecer recorrido');
    const before = useDoc.getState().past.length;
    await userEvent.setup().click(screen.getByRole('menuitem', { name: /Restablecer recorrido/ }));
    expect(edgeAt(docNow(), 0)).toEqual({ from: 'a', to: 'b', label: 'sí' });
    expect(useDoc.getState().past.length).toBe(before + 1);
  });
});
