// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useComments } from '../store/comments';
import { useDoc, type DocAccess } from '../store/doc';
import { useTools } from '../store/tools';
import { setupDom } from '../test/setup-dom';
import { CodeEditor } from './code/CodeEditor';
import { CommentsPanel } from './comments/CommentsPanel';
import { Inspector } from './inspector/Inspector';
import { openPartDoc } from './inspector/parts/test-utils';
import { ActionsProvider, pick, useActions } from './shell/actions/catalog';
import type { ActionId } from './shell/actions/types';
import { ActionMenu } from './ui/ActionMenu';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  title: 'Pedidos',
  nodes: [{ id: 'a', label: 'A' }],
  edges: [],
  comments: [{ id: 'c1', x: 10, y: 10, by: 'Ana', at: '2026-12-14T10:00:00Z', text: '¿Falta validar?' }],
};

const DRAW: readonly ActionId[] = ['select', 'rect', 'ellipse', 'diamond', 'text', 'arrow', 'comment'];

function DrawMenu() {
  return <ActionMenu label="draw" origin="bottom" entries={pick(useActions(), DRAW)} onClose={() => undefined} />;
}

const renderTools = () =>
  render(
    <ActionsProvider>
      <DrawMenu />
    </ActionsProvider>,
  );

const enabledTools = (): (string | null)[] =>
  screen
    .getAllByRole('menuitemcheckbox')
    .filter((b) => !b.hasAttribute('disabled'))
    .map((b) => b.getAttribute('data-action'));

const openAs = (access: DocAccess): void => {
  openPartDoc(FLOW, 'flow');
  useDoc.setState({ access });
};

afterEach(() => {
  useDoc.setState({ access: 'edit' });
  useTools.setState({ tool: 'select' });
  useComments.setState({ open: false });
});

describe('a shared document opened only to look at', () => {
  beforeEach(() => openAs('view'));

  it('the code panel cannot be typed in', () => {
    render(<CodeEditor />);
    const code = screen.getByRole('combobox');
    expect(code.hasAttribute('readonly')).toBe(true);
    expect(code.getAttribute('aria-readonly')).toBe('true');
  });

  it('the properties are shown but disabled, with a note', () => {
    render(<Inspector />);
    expect(screen.getByText('Solo lectura: puedes ver las propiedades, no cambiarlas.')).toBeTruthy();
    const fields = screen.getAllByRole('textbox');
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) expect(field.closest('fieldset')?.disabled).toBe(true);
  });

  it('the drawing tools are off', () => {
    renderTools();
    expect(enabledTools()).toEqual([]);
  });

  it('comments are shown without reply, resolve or delete', () => {
    render(<CommentsPanel />);
    expect(screen.getByText('¿Falta validar?')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Responder' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolver' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Eliminar' })).toBeNull();
  });
});

describe('a shared document opened to comment', () => {
  beforeEach(() => openAs('comment'));

  it('only the select and comment tools are on', () => {
    renderTools();
    expect(enabledTools()).toEqual(['select', 'comment']);
  });

  it('the comment actions stay, the diagram stays locked', () => {
    render(<CommentsPanel />);
    expect(screen.getByRole('textbox', { name: 'Responder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resolver' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar' })).toBeTruthy();
    render(<CodeEditor />);
    expect(screen.getByRole('combobox').hasAttribute('readonly')).toBe(true);
  });

  it('the pages of a pages document cannot be commented (the server keeps only the file comments)', () => {
    openPartDoc({ pages: [{ id: 'p1', name: 'Uno', diagram: FLOW }] }, 'pages');
    renderTools();
    expect(enabledTools()).toEqual([]);
  });

  it('a drawing tool chosen before falls back to select', () => {
    useDoc.setState({ access: 'edit' });
    useTools.setState({ tool: 'rect' });
    useDoc.setState({ access: 'comment' });
    expect(useTools.getState().tool).toBe('select');
    useTools.setState({ tool: 'comment' });
    useDoc.setState({ access: 'view' });
    expect(useTools.getState().tool).toBe('select');
  });
});
