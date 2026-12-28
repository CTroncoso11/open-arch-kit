// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { currentDoc, useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';

setupDom();

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', align: 'left' }], edges: [{ from: 'a', to: 'b' }] };
const ER: JsonObject = { type: 'er', entities: [{ id: 'user', label: 'User', columns: [] }], relations: [] };
const CLASS: JsonObject = { type: 'class', classes: [{ id: 'Svc', label: 'Svc' }], relations: [] };
const nodeOf = (id: string): JsonObject => (docNow().nodes as JsonObject[]).find((n) => n.id === id) as JsonObject;
const pastLen = (): number => useDoc.getState().past.length;

const SHAPES: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }],
  edges: [],
  shapes: [
    { id: 'r1', kind: 'rect', x: 0, y: 0, width: 80, height: 40 },
    { id: 'ar', kind: 'arrow', x: 0, y: 0, x2: 50, y2: 50 },
  ],
};

function openShape(ids: string[]): void {
  openPartDoc(SHAPES, 'flow');
  useSelection.getState().select({ kind: 'shape', ids });
  render(<Inspector />);
}

describe('Inspector · sección Texto', () => {
  it('se muestra en nodos de flujo, entidades ER y clases', () => {
    for (const [doc, kind, id] of [[FLOW, 'flow', 'a'], [ER, 'er', 'user'], [CLASS, 'class', 'Svc']] as const) {
      openPartDoc(doc, kind, [id]);
      const { unmount } = render(<Inspector />);
      expect(screen.getByRole('group', { name: 'Alineación horizontal' })).toBeTruthy();
      expect(screen.getByLabelText('Fuente')).toBeTruthy();
      unmount();
    }
  });

  it('ER y clases ofrecen relleno y borde', () => {
    openPartDoc(ER, 'er', ['user']);
    render(<Inspector />);
    expect(screen.getByRole('radiogroup', { name: 'Relleno' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Borde' })).toBeTruthy();
  });

  it('se oculta en zonas y conexiones', () => {
    openPartDoc(FLOW, 'flow');
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<Inspector />);
    expect(screen.queryByRole('group', { name: 'Alineación horizontal' })).toBeNull();
  });

  it('se muestra en rect y se oculta en flechas', () => {
    openShape(['r1']);
    expect(screen.getByRole('group', { name: 'Alineación vertical' })).toBeTruthy();
  });

  it('no aparece para una flecha', () => {
    openShape(['ar']);
    expect(screen.queryByRole('group', { name: 'Alineación vertical' })).toBeNull();
  });

  it('escribe y borra campos; la alineación activa se desmarca al pulsarla otra vez', async () => {
    openPartDoc(FLOW, 'flow', ['a']);
    render(<Inspector />);
    const center = screen.getByRole('button', { name: 'Alineación horizontal: centro' });
    expect(center.getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(center);
    expect(nodeOf('a').align).toBe('center');
    expect(center.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(center);
    expect('align' in nodeOf('a')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Alineación vertical: abajo' }));
    expect(nodeOf('a').valign).toBe('bottom');
    await userEvent.selectOptions(screen.getByLabelText('Fuente'), 'mono');
    expect(nodeOf('a').font).toBe('mono');
    await userEvent.selectOptions(screen.getByLabelText('Fuente'), '');
    expect('font' in nodeOf('a')).toBe(false);
  });

  it('el tamaño se limita a 8-48 y vacío lo borra', async () => {
    openPartDoc(FLOW, 'flow', ['a']);
    render(<Inspector />);
    const size = screen.getByLabelText('Tamaño');
    await userEvent.type(size, '99');
    await userEvent.tab();
    expect(nodeOf('a').fontSize).toBe(48);
    await userEvent.clear(size);
    await userEvent.tab();
    expect('fontSize' in nodeOf('a')).toBe(false);
  });

  it('el tamaño cambia mientras se escribe, sin pasar por el 2 de un 24, y es un solo paso de deshacer', async () => {
    openPartDoc(FLOW, 'flow', ['a']);
    render(<Inspector />);
    const size = screen.getByLabelText('Tamaño');
    const before = pastLen();
    await userEvent.type(size, '2');
    expect('fontSize' in nodeOf('a')).toBe(false);
    await userEvent.type(size, '4');
    expect(nodeOf('a').fontSize).toBe(24);
    expect(document.activeElement).toBe(size);
    await userEvent.tab();
    expect(nodeOf('a').fontSize).toBe(24);
    expect(pastLen()).toBe(before + 1);
  });

  it('Esc devuelve el tamaño que había al entrar', async () => {
    openPartDoc(FLOW, 'flow', ['a']);
    render(<Inspector />);
    await userEvent.type(screen.getByLabelText('Tamaño'), '24{Escape}');
    expect('fontSize' in nodeOf('a')).toBe(false);
    expect(screen.getByLabelText('Tamaño')).toHaveProperty('value', '');
  });

  it('elige el color del texto y Restablecer limpia todo', async () => {
    openPartDoc(FLOW, 'flow', ['b']);
    render(<Inspector />);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color del texto' })).getByRole('radio', { name: 'Rojo' }));
    expect(nodeOf('b').textColor).toBe('#b23a48');
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer' }));
    const b = nodeOf('b');
    expect(['textColor', 'align', 'font', 'fontSize', 'valign'].some((k) => k in b)).toBe(false);
  });

  it('con varios nodos escribe a todos en un solo paso de deshacer', async () => {
    openPartDoc(FLOW, 'flow', ['a', 'b']);
    render(<Inspector />);
    const before = pastLen();
    await userEvent.click(screen.getByRole('button', { name: 'Alineación vertical: medio' }));
    expect(nodeOf('a').valign).toBe('middle');
    expect(nodeOf('b').valign).toBe('middle');
    expect(pastLen()).toBe(before + 1);
    useDoc.getState().undo();
    expect(currentDoc()).toBeDefined();
    expect('valign' in nodeOf('a') || 'valign' in nodeOf('b')).toBe(false);
  });

  it('con varias formas salta las flechas', async () => {
    openShape(['r1', 'ar']);
    await userEvent.click(screen.getByRole('button', { name: 'Alineación horizontal: derecha' }));
    const shapes = docNow().shapes as JsonObject[];
    expect(shapes.find((s) => s.id === 'r1')?.align).toBe('right');
    expect(shapes.find((s) => s.id === 'ar')?.align).toBeUndefined();
  });
});
