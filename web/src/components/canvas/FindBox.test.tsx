// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { usePreview } from '../../store/preview';
import { useSelection } from '../../store/selection';
import { useTools } from '../../store/tools';
import { setupDom } from '../../test/setup-dom';
import { openPartDoc } from '../inspector/parts/test-utils';
import { NoticeSlot } from '../shell/isles/places';
import { FindBox } from './FindBox';
import { setActiveCanvas } from './registry';

setupDom();

const DOC: JsonObject = {
  type: 'architecture',
  nodes: [
    { id: 'api', title: 'Core API' },
    { id: 'db', title: 'Base de datos' },
  ],
  zones: [{ id: 'gcp', title: 'Producción', nodes: [{ id: 'cola', title: 'Cola de pedidos' }] }],
  edges: [],
  shapes: [{ id: 'nota', kind: 'text', x: 0, y: 0, text: 'Revisar la API pública' }],
};

const g = (cls: string, id: string, x: number, label: string): string =>
  `<g class="${cls}" data-id="${id}" data-x="${x}" data-y="0" data-w="50" data-h="20"><text>${label}</text></g>`;

let reveal: (box: Box) => void;

beforeEach(() => {
  openPartDoc(DOC, 'architecture');
  document.body.innerHTML = `<svg data-oak="architecture">${g('oak-zone', 'gcp', 300, 'Producción')}${g('oak-node', 'api', 0, 'Core API')}${g('oak-node', 'db', 100, 'Base de datos')}${g('oak-node', 'cola', 310, 'Cola de pedidos')}${g('oak-shape', 'nota', 500, 'Revisar la API pública')}</svg>`;
  const svg = document.querySelector('svg');
  if (!svg) throw new Error('sin svg');
  reveal = vi.fn();
  setActiveCanvas({ svg: () => svg, centerPoint: () => undefined, cancelGesture: () => false, reveal });
  useTools.getState().setFindOpen(true);
});

const open = () =>
  render(
    <>
      <button type="button">antes</button>
      <NoticeSlot />
      <FindBox />
    </>,
  );

afterEach(() => setActiveCanvas(undefined));

describe('FindBox (Ctrl+F)', () => {
  it('finds labels, ids and shape texts ignoring accents and case, and cycles with Enter / Shift+Enter', async () => {
    const user = userEvent.setup();
    open();
    const input = screen.getByRole('searchbox', { name: 'Buscar' });
    await user.type(input, 'api');
    expect(screen.getByText('1 de 2')).toBeTruthy();
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['api'] });
    expect(reveal).toHaveBeenLastCalledWith({ x: 0, y: 0, w: 50, h: 20 });
    await user.keyboard('{Enter}');
    expect(screen.getByText('2 de 2')).toBeTruthy();
    expect(useSelection.getState().selection).toEqual({ kind: 'shape', ids: ['nota'] });
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(screen.getByText('1 de 2')).toBeTruthy();
    await user.clear(input);
    await user.type(input, 'PRODUCCION');
    expect(screen.getByText('1 de 1')).toBeTruthy();
    expect(useSelection.getState().selection).toEqual({ kind: 'zone', id: 'gcp' });
  });

  it('counts what is left when the drawing loses a result', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'api');
    await user.keyboard('{Enter}');
    expect(screen.getByText('2 de 2')).toBeTruthy();
    document.querySelector('[data-id="nota"]')?.remove();
    act(() => usePreview.setState((s) => ({ revision: s.revision + 1 })));
    expect(screen.getByText('1 de 1')).toBeTruthy();
    await user.keyboard('{Enter}');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['api'] });
  });

  it('says when nothing matches and Esc closes it', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByRole('searchbox', { name: 'Buscar' }), 'zzz');
    expect(screen.getByText('Sin resultados')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(useTools.getState().findOpen).toBe(false);
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('gives the keyboard back to what had it', async () => {
    const user = userEvent.setup();
    useTools.getState().setFindOpen(false);
    open();
    const before = screen.getByRole('button', { name: 'antes' });
    before.focus();
    act(() => useTools.getState().setFindOpen(true));
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Buscar' }));
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(before);
  });
});
