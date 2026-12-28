// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { ConstantsPanel } from './ConstantsPanel';
import { openTemplate, templateLevel, useConstantsPanel, useTemplatesPanel } from './four-store';
import { withBrand } from './pack-fixture';
import { TemplatesPanel } from './TemplatesPanel';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  format: 4,
  values: { version: '2.1' },
  styles: { '.fuerte': { order: 1, bold: true } },
  templates: { servicio: { fill: '#ff0000', sub: 'interno' }, suelta: {} },
  nodes: [
    { id: 'a', label: 'Oak {{version}}', as: 'servicio' },
    { id: 'b', label: 'B' },
  ],
  edges: [],
};
const PAGES: JsonObject = {
  type: 'pages',
  format: 4,
  values: { version: '1' },
  templates: { comun: { fill: '#ff0000' } },
  pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', values: { version: '2' }, templates: { propia: {} }, nodes: [{ id: 'a', label: '{{version}}' }], edges: [] } }],
};

const steps = (): number => useDoc.getState().past.length;
const undo = (): void => act(() => useDoc.getState().undo());
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

beforeEach(() => {
  useConstantsPanel.setState({ open: false, editing: undefined });
  useTemplatesPanel.setState({ open: false, editing: undefined });
});

describe('the constants of the file', () => {
  it('makes one, writes its value while it is typed, and undoes each action in one step', async () => {
    openPartDoc(FLOW, 'flow');
    render(<ConstantsPanel />);
    await userEvent.click(button('Nueva constante'));
    await userEvent.type(screen.getByLabelText('Nombre de la constante'), 'Año Fiscal{Enter}');
    expect(getAt(docNow(), 'values')).toEqual({ version: '2.1', 'ano-fiscal': '' });
    expect(steps()).toBe(1);
    expect(document.activeElement).toBe(button('Volver a la lista'));

    // Writing at once would go with the step before.
    act(() => useDoc.setState({ lastPush: 0 }));
    const field = screen.getByLabelText('Valor');
    await userEvent.type(field, '2027');
    expect(getAt(docNow(), 'values.ano-fiscal')).toBe('2027');
    expect(steps()).toBe(2);
    undo();
    expect(getAt(docNow(), 'values.ano-fiscal')).toBe('');
  });

  it('renames it also in the texts that use it, and says why a name does not serve', async () => {
    openPartDoc(FLOW, 'flow');
    render(<ConstantsPanel />);
    await userEvent.click(button('Cambiar la constante version'));
    const name = screen.getByLabelText('Nombre de la constante');
    await userEvent.clear(name);
    await userEvent.type(name, 'entrega{Enter}');
    expect(getAt(docNow(), 'nodes.0.label')).toBe('Oak {{entrega}}');
    expect(steps()).toBe(1);
    await userEvent.clear(screen.getByLabelText('Nombre de la constante'));
    await userEvent.type(screen.getByLabelText('Nombre de la constante'), '123{Enter}');
    expect(useUi.getState().toast).toBeTruthy();
    expect(getAt(docNow(), 'values')).toEqual({ entrega: '2.1' });
  });

  it('asks before it deletes one in use, and Escape gives the keyboard back', async () => {
    openPartDoc(FLOW, 'flow');
    render(<ConstantsPanel />);
    const remove = button('Eliminar version');
    await userEvent.click(remove);
    expect(screen.getByRole('group', { name: /version/ })).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(remove);
    expect(steps()).toBe(0);
  });

  it('shows apart those of all the pages and those of the page, and changes the one that was opened', async () => {
    openPartDoc(PAGES, 'pages');
    render(<ConstantsPanel />);
    const [, second] = screen.getAllByRole('button', { name: 'Cambiar la constante version' });
    const [first] = screen.getAllByRole('button', { name: 'Cambiar la constante version' });
    const isPageFirst = first?.closest('ul')?.getAttribute('aria-label')?.includes('esta página') === true;
    await userEvent.click((isPageFirst ? first : second) as HTMLElement);
    fireEvent.change(screen.getByLabelText('Valor'), { target: { value: '3' } });
    expect(getAt(currentFileDoc() ?? {}, 'pages.0.diagram.values.version')).toBe('3');
    expect(getAt(currentFileDoc() ?? {}, 'values.version')).toBe('1');
  });
});

describe('the templates of the file', () => {
  const open = (doc: JsonObject = FLOW): void => {
    openPartDoc(doc, doc.type === 'pages' ? 'pages' : 'flow');
    render(<TemplatesPanel />);
  };

  it('has the fields of a box, the styles, the look and the animation, and takes one out', async () => {
    open();
    await userEvent.click(button('Cambiar la plantilla servicio'));
    expect(screen.queryByLabelText('ID')).toBeNull();
    const sub = screen.getByDisplayValue('interno');
    await userEvent.clear(sub);
    await userEvent.type(sub, 'externo');
    act(() => sub.blur());
    expect(getAt(docNow(), 'templates.servicio')).toEqual({ fill: '#ff0000', sub: 'externo' });
    expect(getAt(docNow(), 'nodes.0')).toEqual({ id: 'a', label: 'Oak {{version}}', as: 'servicio' });
    const before = steps();
    await userEvent.click(button(/fuerte/));
    expect(getAt(docNow(), 'templates.servicio.class')).toBe('fuerte');
    expect(steps()).toBe(before + 1);
    undo();
    expect(getAt(docNow(), 'templates.servicio.class')).toBeUndefined();
  });

  it('says how many fields and places each one has', () => {
    open();
    const row = button('Cambiar la plantilla servicio').closest('li');
    expect(row?.textContent).toContain('2 campos · 1 lugar');
    expect(within(screen.getByRole('list', { name: 'Lista de plantillas' })).getAllByRole('listitem')).toHaveLength(2);
  });

  it('opens from another place at the level that has it; one of a package is not there to change', () => {
    openPartDoc(PAGES, 'pages');
    act(() => openTemplate('propia'));
    expect(useTemplatesPanel.getState()).toMatchObject({ open: true, editing: { name: 'propia', level: 'page' } });
    act(() => openTemplate('comun'));
    expect(useTemplatesPanel.getState().editing).toEqual({ name: 'comun', level: 'file' });
    expect(templateLevel(withBrand(FLOW), undefined, 'service')).toBeUndefined();
  });
});
