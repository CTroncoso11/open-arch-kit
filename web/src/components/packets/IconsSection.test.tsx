// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { IconsSection } from './IconsSection';
import { BOX_SVG, DOT_SVG, svgFile } from './test-files';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  packets: { pedido: { icon: 'own:caja' } },
  icons: { caja: BOX_SVG, suelto: DOT_SVG },
  nodes: [{ id: 'a', label: 'A', icon: 'own:caja' }, { id: 'b', label: 'B' }],
  edges: [],
};

function open(doc: JsonObject, locked = false): void {
  openPartDoc(doc, doc.type === 'pages' ? 'pages' : 'flow');
  render(<IconsSection locked={locked} />);
}
const steps = (): number => useDoc.getState().past.length;
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const dropArea = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-icon-drop]');
  if (!found) throw new Error('sin zona para soltar');
  return found;
};
const drop = (...files: File[]): void => void fireEvent.drop(dropArea(), { dataTransfer: { types: ['Files'], files } });

describe('the own icons', () => {
  it('come from files that are chosen', async () => {
    open(FLOW);
    await userEvent.upload(screen.getByLabelText('Elegir archivos .svg'), svgFile('Camión.svg', '<svg viewBox="0 0 4 4"><path d="M0 0h4v4Z"/></svg>'));
    expect(await screen.findByText('Agregado: camion')).toBeTruthy();
    expect(getAt(docNow(), 'icons')).toHaveProperty('camion');
  });

  it('come from files that are dropped, and say why one is refused', async () => {
    open({ type: 'flow', nodes: [], edges: [] });
    fireEvent.dragEnter(dropArea(), { dataTransfer: { types: ['Files'] } });
    expect(dropArea().textContent).toContain('Suelta para agregarlos');
    drop(svgFile('caja.svg', BOX_SVG), svgFile('nota.svg', 'hola'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^nota\.svg no se agregó: /);
    expect(getAt(docNow(), 'icons')).toEqual({ caja: BOX_SVG });
    expect(dropArea().textContent).not.toContain('Suelta para agregarlos');
  });

  it('do not take what is not a file', () => {
    open(FLOW);
    expect(fireEvent.dragOver(dropArea(), { dataTransfer: { types: ['text/plain'] } })).toBe(true);
    expect(fireEvent.dragOver(dropArea(), { dataTransfer: { types: ['Files'] } })).toBe(false);
  });

  it('change of name in the boxes and the packets that have them', async () => {
    open(FLOW);
    const name = screen.getByLabelText('Cambiar el nombre del ícono caja');
    await userEvent.clear(name);
    await userEvent.type(name, 'Cubo{Enter}');
    expect(getAt(docNow(), 'nodes.0.icon')).toBe('own:cubo');
    expect(getAt(docNow(), 'packets.pedido.icon')).toBe('own:cubo');
    expect(steps()).toBe(1);
  });

  it('take another drawing with the same name, or keep theirs when it is refused', async () => {
    open(FLOW);
    const other = screen.getByLabelText('Cambiar el dibujo de caja por otro .svg');
    await userEvent.upload(other, svgFile('nota.svg', 'hola'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/nota\.svg/);
    expect(getAt(docNow(), 'icons.caja')).toBe(BOX_SVG);
    await userEvent.upload(other, svgFile('nuevo.svg', DOT_SVG));
    await waitFor(() => expect(getAt(docNow(), 'icons.caja')).toBe(DOT_SVG));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ask before they go away from where they are', async () => {
    open(FLOW);
    await userEvent.click(button('Eliminar suelto'));
    expect(getAt(docNow(), 'icons')).toEqual({ caja: BOX_SVG });
    await userEvent.click(button('Eliminar caja'));
    const ask = screen.getByRole('group', { name: /^caja está en uso en 2 lugares/ });
    expect(ask.textContent).toContain('paquete pedido');
    await userEvent.click(within(ask).getByRole('button', { name: 'Eliminar y quitarlo de ahí' }));
    expect(getAt(docNow(), 'nodes.0')).toEqual({ id: 'a', label: 'A' });
    expect(docNow()).not.toHaveProperty('icons');
  });

  it('say it when a drawing of the file cannot be drawn', () => {
    open({ ...FLOW, icons: { caja: BOX_SVG, malo: '<svg viewBox="0 0 4 4"><path d="M0 0"' } });
    expect(screen.getByText(/^No se dibuja: /)).toBeTruthy();
  });

  it('are for the page on the canvas or for all of them', async () => {
    open({ type: 'pages', format: 2, icons: { caja: BOX_SVG }, pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', nodes: [], edges: [] } }] });
    expect(screen.getByRole('list', { name: 'Íconos propios: de todas las páginas' })).toBeTruthy();
    await userEvent.upload(screen.getByLabelText('Elegir archivos .svg'), svgFile('punto.svg', DOT_SVG));
    await screen.findByText('Agregado: punto');
    expect(getAt(currentFileDoc() ?? {}, 'pages.0.diagram.icons')).toEqual({ punto: DOT_SVG });
  });

  it('can be looked at but not changed when the file is locked', () => {
    open(FLOW, true);
    expect(button('Eliminar caja').matches(':disabled')).toBe(true);
    expect(screen.getByLabelText('Elegir archivos .svg').matches(':disabled')).toBe(true);
    drop(svgFile('otra.svg', DOT_SVG));
    expect(docNow()).toEqual(FLOW);
  });
});
