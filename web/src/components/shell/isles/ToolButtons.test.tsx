// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { handleCanvasKey } from '../../../hooks/useCanvasKeys';
import { useDoc } from '../../../store/doc';
import { useSelection } from '../../../store/selection';
import { useTools } from '../../../store/tools';
import { setupDom } from '../../../test/setup-dom';
import { setActiveCanvas } from '../../canvas/registry';
import { docNow, openPartDoc } from '../../inspector/parts/test-utils';
import { renderWithActions } from './test-utils';
import { SideDock } from './SideDock';
import { DRAW_IDS, ToolButton } from './ToolButtons';

setupDom();

const DOC: JsonObject = {
  type: 'sequence',
  participants: [{ id: 'a' }],
  steps: [],
  shapes: [
    { id: 's1', kind: 'rect', x: 0, y: 0 },
    { id: 's2', kind: 'ellipse', x: 40, y: 0 },
  ],
};

const key = (k: string, mods: Partial<KeyboardEventInit> = {}): boolean => handleCanvasKey(new KeyboardEvent('keydown', { key: k, ...mods }));
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });
const renderTools = () => renderWithActions(<>{DRAW_IDS.map((id) => <ToolButton key={id} id={id} />)}</>);

const focus = vi.fn();

beforeEach(() => {
  openPartDoc(DOC, 'sequence');
  focus.mockClear();
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  setActiveCanvas({ svg: () => svg, centerPoint: () => undefined, cancelGesture: () => false, reveal: () => undefined, focus });
});

afterEach(() => setActiveCanvas(undefined));

describe('drawing tools', () => {
  it('shows every tool with its key in the hint and picks one on click', async () => {
    renderTools();
    expect(screen.getAllByRole('button')).toHaveLength(7);
    expect(button('Seleccionar').getAttribute('aria-pressed')).toBe('true');
    expect(button('Seleccionar').dataset.tipKeys).toBe('V');
    await userEvent.click(button('Flecha'));
    expect(useTools.getState().tool).toBe('arrow');
    expect(button('Flecha').getAttribute('aria-pressed')).toBe('true');
    expect(button('Flecha').dataset.chosen).toBe('true');
    expect(button('Seleccionar').dataset.chosen).toBeUndefined();
  });

  it('the chosen tool has its mark from the first moment', () => {
    const { container } = renderWithActions(<SideDock />);
    expect(container.querySelector<HTMLElement>('[data-highlight]')?.dataset.set).toBe('');
  });

  it('gives the keyboard to the drawing after a mouse choice, not after a key', async () => {
    const user = userEvent.setup();
    renderTools();
    await user.click(button('Rombo'));
    expect(focus).toHaveBeenCalledTimes(1);
    button('Texto').focus();
    await user.keyboard('{Enter}');
    expect(useTools.getState().tool).toBe('text');
    expect(focus).toHaveBeenCalledTimes(1);
  });

  it('is disabled on read-only files', () => {
    useDoc.setState({ file: 'x.mmd' });
    renderTools();
    expect(button('Rectángulo').disabled).toBe(true);
  });

  it('a comment-only document takes C and V, not the drawing keys', () => {
    useDoc.setState({ access: 'comment' });
    try {
      expect(key('r')).toBe(false);
      expect(useTools.getState().tool).toBe('select');
      expect(key('c')).toBe(true);
      expect(useTools.getState().tool).toBe('comment');
      useDoc.setState({ access: 'view' });
      expect(key('c')).toBe(false);
      expect(useTools.getState().tool).toBe('select');
    } finally {
      useDoc.setState({ access: 'edit' });
    }
  });

  it('keys V R O D T A C pick the tools and Esc goes back to select', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['r', 'rect'],
      ['o', 'ellipse'],
      ['d', 'diamond'],
      ['t', 'text'],
      ['a', 'arrow'],
      ['c', 'comment'],
      ['v', 'select'],
    ];
    for (const [k, tool] of cases) {
      expect(key(k)).toBe(true);
      expect(useTools.getState().tool).toBe(tool);
    }
    key('r');
    expect(key('Escape')).toBe(true);
    expect(useTools.getState().tool).toBe('select');
  });

  it('Ctrl+G groups the selected shapes and Ctrl+Shift+G ungroups them, one undo step each', () => {
    useSelection.getState().select({ kind: 'shape', ids: ['s1', 's2'] });
    expect(key('g', { ctrlKey: true })).toBe(true);
    expect(findShape(docNow(), 's1')?.group).toBe('grupo');
    expect(findShape(docNow(), 's2')?.group).toBe('grupo');
    expect(key('G', { ctrlKey: true, shiftKey: true })).toBe(true);
    expect(findShape(docNow(), 's1')).not.toHaveProperty('group');
    expect(useDoc.getState().past).toHaveLength(2);
    useSelection.getState().clear();
    expect(key('g', { ctrlKey: true })).toBe(false);
  });

  it('Delete, Ctrl+D and the arrows work on shapes', () => {
    useSelection.getState().select({ kind: 'shape', ids: ['s1'] });
    key('ArrowRight');
    expect(findShape(docNow(), 's1')).toMatchObject({ x: 8, y: 0 });
    key('d', { ctrlKey: true });
    expect(useSelection.getState().selection).toEqual({ kind: 'shape', ids: ['s1-2'] });
    key('Delete');
    expect(findShape(docNow(), 's1-2')).toBeUndefined();
  });

  it('Ctrl+F opens the search box', () => {
    expect(key('f', { ctrlKey: true })).toBe(true);
    expect(useTools.getState().findOpen).toBe(true);
  });
});
