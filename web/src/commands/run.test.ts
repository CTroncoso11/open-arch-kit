// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { stage } from '../components/canvas/canvas-fixture';
import { docNow, openPartDoc } from '../components/inspector/parts/test-utils';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { packText } from '../components/styles/pack-fixture';
import { Toast } from '../components/shell/Toast';
import { currentFileDoc, useDoc } from '../store/doc';
import { useSelection } from '../store/selection';
import { useUi } from '../store/ui';
import { setupDom } from '../test/setup-dom';
import { edgeRef, runUi, runUiAll, selectionRefs } from './run';

setupDom();

beforeEach(() => {
  stage();
  useSelection.getState().clear();
});

describe('runUi', () => {
  it('runs a command as one undo step and selects its result', () => {
    const before = useDoc.getState().past.length;
    const { changed } = runUi('duplicate', { ids: ['a'] });
    expect(changed).toBe(true);
    expect(useDoc.getState().past.length).toBe(before + 1);
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['a-2'] });
  });

  it('shows the refusal in a toast and leaves the document alone', () => {
    const before = docNow();
    const { changed, refused } = runUi('align', { ids: ['a'], mode: 'left' });
    expect(changed).toBe(false);
    expect(refused).toBe('Selecciona al menos 2 nodos para alinear.');
    expect(useUi.getState().toast).toBe(refused);
    expect(docNow()).toBe(before);
  });

  it('refuses an unknown command', () => {
    expect(runUi('nope', {}).refused).toBe('No existe el comando "nope".');
  });

  it('names edges and selections the way commands read them', () => {
    expect(edgeRef(1)).toBe('edges.1');
    expect(selectionRefs({ kind: 'edge', index: 0 })).toEqual(['edges.0']);
    expect(selectionRefs({ kind: 'lane', id: 'l' })).toEqual(['l']);
    expect(selectionRefs({ kind: 'none' })).toEqual([]);
  });
});


describe('runUiAll', () => {
  it('is one undo step, and nothing changes when one call is refused', () => {
    const before = useDoc.getState().past.length;
    runUiAll([{ name: 'set_text', args: { id: 'a', text: 'Uno' } }, { name: 'set_text', args: { id: 'b', text: 'Dos' } }]);
    expect(docNow().nodes).toMatchObject([{ label: 'Uno' }, { label: 'Dos' }, {}]);
    expect(useDoc.getState().past.length).toBe(before + 1);
    const { changed, refused } = runUiAll([{ name: 'set_text', args: { id: 'a', text: 'Otro' } }, { name: 'set_text', args: { id: 'zz', text: 'X' } }]);
    expect([changed, refused === undefined]).toEqual([false, false]);
    expect(docNow().nodes).toMatchObject([{ label: 'Uno' }, { label: 'Dos' }, {}]);
  });
});

describe('the actions that lose what they name', () => {
  const animated = (): void => {
    const actions: Json[] = [{ do: 'send', packet: 'pedido', path: ['a', 'b'] }, { do: 'hide', on: ['b'] }, { do: 'hide', on: ['c'] }];
    openPartDoc({ ...docNow(), format: 2, packets: { pedido: {} }, animate: { steps: [{ actions }] } }, 'flow');
    useUi.setState({ toast: undefined, toastAction: undefined });
  };

  it('are said with how many they are, and come back with the button of the toast', async () => {
    animated();
    const before = docNow();
    render(createElement(Toast));
    act(() => void runUi('delete', { ids: ['b'] }));
    expect(screen.getByRole('status').textContent).toContain('Se quitaron 2 acciones de la animación');
    await userEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    expect(docNow()).toEqual(before);
    expect(useUi.getState().toast).toBeUndefined();
  });

  it('are not offered back after another change, nor said when the person takes one out', () => {
    animated();
    runUi('delete', { ids: ['c'] });
    expect(useUi.getState().toast).toBe('Se quitó 1 acción de la animación');
    runUi('set_text', { id: 'a', text: 'Otro' });
    expect(useUi.getState().toast).toBeUndefined();
    runUi('animation_edit', { action: 'remove_action', step: 0, path: [0] });
    expect(useUi.getState().toast).toBeUndefined();
  });
});

describe('a page of a file', () => {
  const page = (id: string): JsonObject => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] } });

  it('gets the edit, and its file the format that the edit needs', () => {
    openPartDoc({ type: 'pages', colors: { marca: '#c33c00' }, format: 2, pages: [page('uno'), page('dos')] }, 'pages');
    useDoc.getState().setPage('dos');
    expect(runUi('style', { ids: ['a'], fill: 'marca' }).changed).toBe(true);
    expect(currentFileDoc()).toMatchObject({ pages: [{}, { diagram: { nodes: [{ fill: 'marca' }] } }] });
    openPartDoc({ type: 'pages', pages: [page('uno'), page('dos')] }, 'pages');
    useDoc.getState().setPage('dos');
    runUi('style', { ids: ['a'], opacity: 0.5 });
    expect(currentFileDoc()).toMatchObject({ format: 2, pages: [{}, { diagram: { nodes: [{ opacity: 0.5 }] } }] });
    useDoc.getState().setPage(undefined);
  });

  it('is still edited after the open page is deleted: the command goes to the page on the canvas', () => {
    openPartDoc({ type: 'pages', pages: [page('uno'), page('dos')] }, 'pages');
    useDoc.getState().setPage('dos');
    expect(runUi('page_delete', { id: 'dos' }).changed).toBe(true);
    const { changed, refused } = runUi('style', { ids: ['a'], fill: '#ff0000' });
    expect([changed, refused]).toEqual([true, undefined]);
    expect(currentFileDoc()).toMatchObject({ pages: [{ id: 'uno', diagram: { nodes: [{ fill: '#ff0000' }] } }] });
    useDoc.getState().setPage(undefined);
  });
});

describe('the packages of a file', () => {
  it('reads the text of a .oakpack, with the reader that comes behind the first load', () => {
    openPartDoc({ type: 'flow', nodes: [{ id: 'a' }], edges: [] }, 'flow');
    expect(runUi('package_edit', { action: 'add', pack: packText() })).toMatchObject({ changed: true, refused: undefined });
    expect(currentFileDoc()).toMatchObject({ format: 4, packages: { 'acme/brand': { version: 1, values: { product: 'Atlas' } } } });
  });
});
