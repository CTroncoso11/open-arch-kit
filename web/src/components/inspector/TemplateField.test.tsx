// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { useTemplatesPanel } from '../styles/four-store';
import { withBrand } from '../styles/pack-fixture';
import { Inspector } from './Inspector';
import { openPartDoc } from './parts/test-utils';

setupDom();

const TEMPLATES = { servicio: { fill: '#ff0000', sub: 'interno', label: 'Servicio' } };
const FLOW: JsonObject = { type: 'flow', format: 4, templates: TEMPLATES, nodes: [{ id: 'a', as: 'servicio' }, { id: 'b', label: 'B', as: 'servicio', sub: 'propio' }, { id: 'c', label: 'C' }], edges: [] };
const PAGES: JsonObject = {
  type: 'pages',
  format: 4,
  templates: TEMPLATES,
  pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: [{ id: 'c', label: 'C' }], edges: [] } }],
};
const steps = (): number => useDoc.getState().past.length;
const file = (): JsonObject => currentFileDoc() ?? {};
const open = (doc: JsonObject, id: string): void => {
  openPartDoc(doc, doc.type === 'pages' ? 'pages' : 'flow', [id]);
  render(<Inspector />);
};
const template = (): HTMLSelectElement => screen.getByLabelText<HTMLSelectElement>('Plantilla');

beforeEach(() => useTemplatesPanel.setState({ open: false, editing: undefined }));

describe('the template of a box', () => {
  it('is chosen in one step, also in a page, and none takes it out', async () => {
    open(PAGES, 'c');
    await userEvent.selectOptions(template(), 'servicio');
    expect(getAt(file(), 'pages.0.diagram.nodes.0')).toEqual({ id: 'c', label: 'C', as: 'servicio' });
    expect(steps()).toBe(1);
    await userEvent.selectOptions(template(), '');
    expect(getAt(file(), 'pages.0.diagram.nodes.0')).toEqual({ id: 'c', label: 'C' });
  });

  it('says what comes from it, and the way to change it', async () => {
    open(FLOW, 'a');
    expect(screen.getByTitle('Relleno viene de la plantilla servicio')).toBeTruthy();
    const [change] = screen.getAllByRole('button', { name: 'Cambiar la plantilla servicio' });
    await userEvent.click(change as HTMLElement);
    expect(useTemplatesPanel.getState()).toMatchObject({ open: true, editing: { name: 'servicio', level: 'file' } });
    expect(steps()).toBe(0);
  });

  it('what is written changes the box and never the template, and there is a way back', async () => {
    open(FLOW, 'b');
    const sub = screen.getByDisplayValue('propio');
    await userEvent.clear(sub);
    await userEvent.type(sub, 'otro');
    act(() => sub.blur());
    expect(getAt(file(), 'nodes.1.sub')).toBe('otro');
    expect(file().templates).toEqual(TEMPLATES);
    const before = steps();
    await userEvent.click(screen.getByRole('button', { name: /^Volver a lo que dice la plantilla servicio en Sub/ }));
    expect(getAt(file(), 'nodes.1')).toEqual({ id: 'b', label: 'B', as: 'servicio' });
    expect(steps()).toBe(before + 1);
    await userEvent.click(screen.getByRole('button', { name: /^Volver a lo que dice la plantilla servicio en (Etiqueta|Texto|Título)/ }));
    expect(getAt(file(), 'nodes.1')).toEqual({ id: 'b', as: 'servicio' });
  });

  it('one of a package is said with it, and is not offered to change', () => {
    open(withBrand({ type: 'flow', nodes: [{ id: 'a', label: 'A', as: 'service' }], edges: [] }), 'a');
    expect(template().value).toBe('service');
    expect(screen.getByTitle('Relleno viene de la plantilla service')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Cambiar la plantilla/ })).toBeNull();
  });

  it('a value of a style that comes with a package is said with the package', () => {
    open(withBrand({ type: 'flow', nodes: [{ id: 'a', label: 'A', class: 'big' }], edges: [] }), 'a');
    expect(screen.getByTitle(/^Relleno viene del paquete acme\/brand \(.*big\)$/)).toBeTruthy();
  });

  it('says a template that does not exist', () => {
    open({ ...FLOW, nodes: [{ id: 'z', label: 'Z', as: 'nada' }] }, 'z');
    expect(screen.getByText('La plantilla nada no existe')).toBeTruthy();
    fireEvent.change(template(), { target: { value: 'servicio' } });
    expect(getAt(file(), 'nodes.0.as')).toBe('servicio');
  });
});
