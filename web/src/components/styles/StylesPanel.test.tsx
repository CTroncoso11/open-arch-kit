// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { StylesPanel } from './StylesPanel';
import { useStylesPanel } from './store';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  colors: { marca: '#c33c00' },
  styles: {
    node: { order: 1, shadow: 'soft' },
    '.critico': { order: 2, fill: '#fde8e8', stroke: 'marca' },
    '.pago': { order: 3, color: 'marca' },
    '.libre': { order: 4 },
  },
  nodes: [{ id: 'a', label: 'A', class: 'critico' }, { id: 'b', label: 'B', class: ['critico', 'pago'] }],
  edges: [{ from: 'a', to: 'b', class: 'pago' }],
};
const PAGES: JsonObject = {
  type: 'pages',
  format: 2,
  styles: { '.x': { order: 1, fill: '#ffffff' }, '.y': { order: 2, shadow: 'soft' } },
  pages: [
    { id: 'uno', name: 'Uno', diagram: { type: 'flow', styles: { '.propio': { order: 1, shadow: 'deep' }, '.y': { order: 2, shadow: 'hard' } }, nodes: [{ id: 'a', class: ['x', 'propio'] }], edges: [] } },
    { id: 'dos', name: 'Dos', diagram: { type: 'flow', nodes: [{ id: 'b', class: ['x', 'y'] }], edges: [] } },
  ],
};

function open(doc: JsonObject, kind: 'flow' | 'pages' | 'sequence' = 'flow'): void {
  openPartDoc(doc, kind);
  render(<StylesPanel />);
}
const steps = (): number => useDoc.getState().past.length;
const rows = (list = 'Lista de estilos'): HTMLElement[] => within(screen.getByRole('list', { name: list })).getAllByRole('listitem');
const names = (list?: string): string[] => rows(list).map((row) => row.querySelector('[data-name]')?.textContent ?? '');
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const order = (): string[] => Object.entries((docNow().styles ?? {}) as Record<string, { order: number }>).sort(([, a], [, b]) => a.order - b.order).map(([name]) => name);

beforeEach(() => useStylesPanel.setState({ open: false, editing: undefined }));

describe('StylesPanel', () => {
  it('lists the styles in order, with a sample and how many elements use each', () => {
    open(FLOW);
    expect(names()).toEqual(['Todas las cajas', '.critico', '.pago', '.libre']);
    expect(rows().map((row) => row.querySelector('[data-uses]')?.textContent)).toEqual(['2 piezas', '2 piezas', '2 piezas', 'sin uso']);
    for (const row of rows()) expect(row.querySelector('svg')).not.toBeNull();
  });

  it('says in how many places a colour is, the same number as when it is removed', async () => {
    open(FLOW);
    const row = screen.getByLabelText('Eliminar marca').closest('li');
    expect(row?.textContent).toContain('2 lugares');
    await userEvent.click(button('Eliminar marca'));
    expect(row?.textContent).toContain('en uso en 2 lugares');
  });

  it('refuses a colour name in use without the name of the command', () => {
    open({ ...FLOW, colors: { marca: '#c33c00', otra: '#112233' } });
    const field = screen.getByDisplayValue('otra');
    fireEvent.change(field, { target: { value: 'marca' } });
    fireEvent.blur(field);
    expect(useUi.getState().toast).toMatch(/marca/);
    expect(useUi.getState().toast).not.toMatch(/style_rule/);
  });

  it('says what a style is to who has none', () => {
    open({ type: 'flow', nodes: [], edges: [] });
    expect(screen.getByText(/Un estilo guarda un aspecto con un nombre/)).toBeTruthy();
    expect(button('Nuevo estilo')).toBeTruthy();
  });

  it('adds a style and opens it to change it', async () => {
    open(FLOW);
    await userEvent.click(button('Nuevo estilo'));
    await userEvent.type(screen.getByLabelText('Nombre del estilo'), 'Nube{Enter}');
    expect(getAt(docNow(), 'styles')).toMatchObject({ '.nube': { order: 5 } });
    expect(steps()).toBe(1);
    expect(screen.getByLabelText('Nombre del estilo')).toHaveProperty('value', 'nube');
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Relleno de las cajas' })).getByRole('radio', { name: 'Rojo claro' }));
    expect(getAt(docNow(), 'styles')).toMatchObject({ '.nube': { fill: expect.stringMatching(/^#/) } });
    await userEvent.click(button('Volver a la lista'));
    expect(names()).toContain('.nube');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Cambiar el estilo .nube');
  });

  it('adds the look of every box, connection or free shape, only once', async () => {
    open(FLOW);
    await userEvent.click(button('Nuevo estilo'));
    expect(screen.queryByRole('button', { name: 'Todas las cajas' })).toBeNull();
    await userEvent.click(button('Todas las conexiones'));
    expect(getAt(docNow(), 'styles')).toMatchObject({ edge: { order: 5 } });
    expect(screen.queryByRole('radiogroup', { name: /Relleno/ })).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Trazado' })).toBeTruthy();
  });

  it('changes and takes away one property at a time', async () => {
    open(FLOW);
    await userEvent.click(button('Cambiar el estilo .critico'));
    await userEvent.click(button('Quitar Borde de las cajas del estilo'));
    expect(getAt(docNow(), 'styles')).toMatchObject({ '.critico': { order: 2, fill: '#fde8e8' } });
    expect(JSON.stringify(getAt(docNow(), 'styles'))).not.toContain('stroke');
    await userEvent.click(screen.getByRole('radio', { name: 'Continua' }));
    expect(getAt(docNow(), 'styles')).toMatchObject({ '.critico': { line: 'solid' } });
    await userEvent.click(button('Sombra: dura'));
    await userEvent.type(screen.getByLabelText('Opacidad (%)'), '60{Enter}');
    expect(getAt(docNow(), 'styles')).toMatchObject({ '.critico': { shadow: 'hard', opacity: 0.6 } });
  });

  it('shows only the properties that do something in the diagram', async () => {
    openPartDoc({ type: 'er', format: 2, styles: { edge: { order: 1 } }, entities: [], relations: [] }, 'er');
    render(<StylesPanel />);
    await userEvent.click(button('Cambiar el estilo Todas las conexiones'));
    expect(screen.queryByRole('radiogroup', { name: 'Línea' })).toBeNull();
    expect(screen.getByRole('radiogroup', { name: 'Grosor' })).toBeTruthy();
  });

  it('renames a style in every element that has it', async () => {
    open(FLOW);
    await userEvent.click(button('Cambiar el estilo .critico'));
    const name = screen.getByLabelText('Nombre del estilo');
    await userEvent.clear(name);
    await userEvent.type(name, 'Urgente{Enter}');
    expect(getAt(docNow(), 'nodes.0.class')).toBe('urgente');
    expect(screen.getByLabelText('Nombre del estilo')).toHaveProperty('value', 'urgente');
    expect(steps()).toBe(1);
  });

  it('orders with the buttons, the focus follows and a screen reader hears it', async () => {
    open(FLOW);
    expect(button('Subir Todas las cajas')).toHaveProperty('disabled', true);
    await userEvent.click(button('Subir .pago'));
    expect(order()).toEqual(['node', '.pago', '.critico', '.libre']);
    expect(document.activeElement).toBe(button('Subir .pago'));
    expect(screen.getByRole('status').textContent).toBe('.pago está ahora en el lugar 2');
    expect(steps()).toBe(1);
  });

  it('orders by dragging, and Esc leaves it as it was', () => {
    open(FLOW);
    rows().forEach((row, i) => {
      row.getBoundingClientRect = () => new DOMRect(0, i * 40, 200, 40);
    });
    const handle = (i: number): Element => {
      const found = rows()[i]?.querySelector('[data-handle]');
      if (!found) throw new Error('sin tirador');
      found.setPointerCapture = () => undefined;
      return found;
    };
    fireEvent.pointerDown(handle(3), { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle(3), { clientY: 5, pointerId: 1 });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(handle(3), { pointerId: 1 });
    expect(steps()).toBe(0);
    fireEvent.pointerDown(handle(3), { button: 0, pointerId: 1 });
    fireEvent.pointerMove(handle(3), { clientY: 5, pointerId: 1 });
    fireEvent.pointerUp(handle(3), { pointerId: 1 });
    expect(order()).toEqual(['.libre', 'node', '.critico', '.pago']);
  });

  it('removes one that nobody uses at once, and asks for one in use, saying where', async () => {
    open(FLOW);
    await userEvent.click(button('Eliminar .libre'));
    expect(order()).not.toContain('.libre');
    await userEvent.click(button('Eliminar .pago'));
    expect(steps()).toBe(1);
    const ask = screen.getByRole('group', { name: /^\.pago está en uso en 2 lugares/ });
    expect(ask.textContent).toContain('b, a → b');
    expect(ask.contains(document.activeElement)).toBe(true);
    await userEvent.click(within(ask).getByRole('button', { name: 'Cancelar' }));
    expect(order()).toContain('.pago');
    expect(document.activeElement).toBe(button('Eliminar .pago'));
    await userEvent.click(button('Eliminar .pago'));
    await userEvent.click(button('Eliminar y quitarlo de ahí'));
    expect(order()).toEqual(['node', '.critico']);
    expect(getAt(docNow(), 'nodes.1.class')).toBe('critico');
    expect(steps()).toBe(2);
  });

  it('says the level of each style in a file with pages', async () => {
    open(PAGES, 'pages');
    expect(names('De todas las páginas')).toEqual(['.x', '.y']);
    expect(names('Solo de esta página')).toEqual(['.propio', '.y']);
    const [x, y] = rows('De todas las páginas');
    expect(x?.querySelector('[data-uses]')?.textContent).toBe('2 piezas');
    expect(y?.querySelector('[data-uses]')?.textContent).toBe('1 pieza');
    expect(within(y as HTMLElement).getByText('Esta página tiene el suyo con el mismo nombre')).toBeTruthy();
    await userEvent.click(within(x as HTMLElement).getByRole('button', { name: 'Eliminar .x' }));
    expect(screen.getByRole('group', { name: /está en uso/ }).textContent).toContain('Uno: a, Dos: b');
    await userEvent.click(button('Cancelar'));
    await userEvent.click(within(y as HTMLElement).getByRole('button', { name: 'Cambiar el estilo .y' }));
    await userEvent.click(button('Sombra: profunda'));
    expect(currentFileDoc()).toMatchObject({ styles: { '.y': { shadow: 'deep' } }, pages: [{ diagram: { styles: { '.y': { shadow: 'hard' } } } }, {}] });
  });

  it('puts a new style in the page, or in every page', async () => {
    open(PAGES, 'pages');
    await userEvent.click(button('Nuevo estilo'));
    await userEvent.click(screen.getByRole('radio', { name: 'Todas las páginas' }));
    await userEvent.type(screen.getByLabelText('Nombre del estilo'), 'z{Enter}');
    expect(getAt(currentFileDoc() ?? {}, 'styles')).toMatchObject({ '.z': { order: 3 } });
  });

  it('adds, changes, renames and removes a colour of the file', async () => {
    open(FLOW);
    await userEvent.click(button('Nuevo color'));
    await userEvent.type(screen.getByLabelText('Nombre del color'), 'Cielo{Enter}');
    expect(getAt(docNow(), 'colors')).toMatchObject({ cielo: expect.stringMatching(/^#[0-9a-f]{6}$/) });
    fireEvent.change(screen.getByLabelText('Color de cielo'), { target: { value: '#88bbee' } });
    expect(getAt(docNow(), 'colors')).toMatchObject({ cielo: '#88bbee' });
    const name = screen.getByLabelText('Cambiar el nombre de marca');
    await userEvent.clear(name);
    await userEvent.type(name, 'casa{Enter}');
    expect(getAt(docNow(), 'styles')).toMatchObject({ '.critico': { stroke: 'casa' }, '.pago': { color: 'casa' } });
    await userEvent.click(button('Eliminar casa'));
    expect(screen.getByRole('group', { name: /^casa está en uso/ }).textContent).toContain('estilo .critico, estilo .pago');
    await userEvent.click(button('Eliminar y quitarlo de ahí'));
    expect(getAt(docNow(), 'colors')).toEqual({ cielo: '#88bbee' });
  });

  it('offers the page, the blocks, the pieces and the messages where there are no boxes', async () => {
    open({ type: 'sequence', participants: [], steps: [] }, 'sequence');
    await userEvent.click(button('Nuevo estilo'));
    for (const name of ['La página', 'Todas las zonas', 'Todas las cajas', 'Todas las conexiones', 'Todas las formas libres']) expect(button(name)).toBeTruthy();
  });

  it('can be looked at but not changed when the file is locked', () => {
    openPartDoc(FLOW, 'flow');
    useDoc.setState({ access: 'view' });
    render(<StylesPanel />);
    expect(names()).toHaveLength(4);
    expect((button('Nuevo estilo') as HTMLButtonElement).matches(':disabled')).toBe(true);
    useDoc.setState({ access: 'edit' });
  });
});
