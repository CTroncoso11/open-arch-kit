// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject, Selection } from 'oak-format/engine/model/model.js';
import { findNode, findZone } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from '../inspector/Inspector';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { useStylesPanel } from './store';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  colors: { marca: '#c33c00' },
  styles: {
    '.critico': { order: 1, fill: '#fde8e8', stroke: 'marca', weight: 3, opacity: 0.5, shadow: 'deep', fontSize: 20 },
    '.pago': { order: 2, color: 'marca', motion: 'dot', line: 'dashed' },
  },
  nodes: [{ id: 'a', label: 'A', class: 'critico' }, { id: 'b', label: 'B' }, { id: 'c', label: 'C', class: 'critico', fill: '#ffffff' }],
  edges: [{ from: 'a', to: 'b', class: 'pago' }, { from: 'b', to: 'c' }],
  shapes: [
    { id: 'nota', kind: 'rect', x: 0, y: 0, width: 80, height: 40 },
    { id: 'flecha', kind: 'arrow', x: 0, y: 0, x2: 50, y2: 50, class: 'pago' },
  ],
};
const edge = (index: number): Selection => ({ kind: 'edge', index });

function show(doc: JsonObject, select: string[] | Selection, kind: Parameters<typeof openPartDoc>[1] = 'flow'): void {
  openPartDoc(doc, kind, Array.isArray(select) ? select : []);
  if (!Array.isArray(select)) useSelection.getState().select(select);
  render(<Inspector />);
}
const steps = (): number => useDoc.getState().past.length;
const chips = (): HTMLElement => screen.getByRole('group', { name: 'Estilos del archivo' });
const chip = (name: string): HTMLElement => within(chips()).getByRole('button', { name: new RegExp(`${name}$`) });
const node = (id: string): JsonObject | undefined => findNode(docNow(), id);

describe('the styles of what is selected', () => {
  it('shows them and gives and takes them away, each with one undo step', async () => {
    show(FLOW, ['b']);
    expect(chip('critico').getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(chip('critico'));
    expect(node('b')?.class).toBe('critico');
    expect(steps()).toBe(1);
    await userEvent.click(chip('pago'));
    expect(node('b')?.class).toEqual(['critico', 'pago']);
    await userEvent.click(chip('critico'));
    expect(node('b')?.class).toBe('pago');
    await userEvent.click(chip('pago'));
    expect(node('b')).toEqual({ id: 'b', label: 'B' });
    expect(steps()).toBe(4);
  });

  it('works on connections and free shapes', async () => {
    show(FLOW, edge(1));
    await userEvent.click(chip('pago'));
    expect(getAt(docNow(), 'edges.1.class')).toBe('pago');
  });

  it('gives one to every selected element in one step, and says when only some have it', async () => {
    show(FLOW, ['a', 'b', 'c']);
    expect(chip('critico').getAttribute('aria-pressed')).toBe('mixed');
    await userEvent.click(chip('critico'));
    expect(['a', 'b', 'c'].map((id) => node(id)?.class)).toEqual(['critico', 'critico', 'critico']);
    await userEvent.click(chip('pago'));
    expect(node('b')?.class).toEqual(['critico', 'pago']);
    expect(steps()).toBe(2);
    act(() => useDoc.getState().undo());
    expect(node('b')?.class).toBe('critico');
  });

  it('keeps the other styles of each element when several get one', async () => {
    show(FLOW, { kind: 'mixed', nodes: ['a', 'b'], shapes: ['nota'], zones: [] });
    await userEvent.click(chip('pago'));
    expect(node('a')?.class).toEqual(['critico', 'pago']);
    expect(node('b')?.class).toBe('pago');
    expect(findShape(docNow(), 'nota')?.class).toBe('pago');
    expect(steps()).toBe(1);
  });

  it('marks a style that does not exist, and a press takes it off', async () => {
    show({ ...FLOW, nodes: [{ id: 'a', label: 'A', class: ['critico', 'perdido'] }], edges: [] }, ['a']);
    await userEvent.click(screen.getByRole('button', { name: 'El estilo perdido no existe. Pulsa para quitarlo.' }));
    expect(node('a')?.class).toBe('critico');
  });

  it('is offered to a zone, which takes a style as a box does', () => {
    show({ type: 'architecture', format: 2, styles: { '.x': { order: 1 } }, nodes: [], zones: [{ id: 'z', title: 'Z', nodes: [] }], edges: [] }, { kind: 'zone', id: 'z' }, 'architecture');
    expect(screen.getByRole('heading', { name: 'Estilos' })).toBeTruthy();
  });

  it('reaches a composite state', async () => {
    show({ type: 'state', format: 2, styles: { '.x': { order: 1, shadow: 'soft' } }, states: [{ id: 's', states: [{ id: 't' }] }], transitions: [] }, { kind: 'zone', id: 's' }, 'state');
    await userEvent.click(chip('x'));
    expect(findZone(docNow(), 's')?.class).toBe('x');
  });

  it('opens the panel of the styles', async () => {
    show(FLOW, ['a']);
    await userEvent.click(screen.getByRole('button', { name: 'Ver y cambiar los estilos' }));
    expect(useStylesPanel.getState().open).toBe(true);
    useStylesPanel.getState().setOpen(false);
  });
});

describe('a value that comes from a style', () => {
  const origin = (field: string, selector: string): HTMLElement | null => screen.queryByTitle(`${field}: viene del estilo ${selector}`);

  it('shows with the style that gives it', () => {
    show(FLOW, ['a']);
    for (const field of ['Relleno', 'Borde', 'Grosor del borde', 'Opacidad (%)', 'Sombra', 'Tamaño']) expect(origin(field, '.critico')?.textContent, field).toBe('de .critico');
    expect(screen.getByLabelText('Opacidad (%)')).toHaveProperty('value', '50');
    expect(screen.getByLabelText('Grosor en píxeles')).toHaveProperty('value', '3');
    expect(screen.getByLabelText('Tamaño')).toHaveProperty('value', '20');
    expect(screen.getByRole('button', { name: 'Sombra: profunda' }).getAttribute('aria-pressed')).toBe('true');
    const paint = within(screen.getByRole('radiogroup', { name: 'Borde' }));
    expect(paint.getByRole('radio', { name: 'marca' }).getAttribute('aria-checked')).toBe('true');
  });

  it('becomes its own when it is written over, and «Quitar» goes back', async () => {
    show(FLOW, ['a']);
    const opacity = screen.getByLabelText('Opacidad (%)');
    await userEvent.clear(opacity);
    await userEvent.type(opacity, '80{Enter}');
    expect(node('a')?.opacity).toBe(0.8);
    expect(origin('Opacidad (%)', '.critico')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Opacidad (%) propio y volver al de .critico' }));
    expect(node('a')?.opacity).toBeUndefined();
    expect(screen.getByLabelText('Opacidad (%)')).toHaveProperty('value', '50');
    expect(origin('Opacidad (%)', '.critico')).not.toBeNull();
  });

  it('can be put back to the usual value, which is then written', async () => {
    show(FLOW, edge(0));
    expect(origin('Línea', '.pago')).not.toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Continua' }));
    expect(getAt(docNow(), 'edges.0.line')).toBe('solid');
    await userEvent.click(screen.getByRole('button', { name: 'Movimiento de la línea: quieta' }));
    expect(getAt(docNow(), 'edges.0.motion')).toBe('none');
  });

  it('offers the colours of the file in every paint', async () => {
    show(FLOW, ['b']);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Relleno' })).getByRole('radio', { name: 'marca' }));
    expect(node('b')?.fill).toBe('marca');
  });
});

describe('the new controls', () => {
  const has = (label: string): boolean => screen.queryByLabelText(label) !== null || screen.queryByRole('group', { name: label }) !== null;
  const RELATION = { from: 'a', to: 'a' };
  const cases: [string, JsonObject, string[] | Selection, Parameters<typeof openPartDoc>[1], Record<string, boolean>][] = [
    ['box', FLOW, ['b'], 'flow', { 'Grosor en píxeles': true, 'Opacidad (%)': true, 'Línea del borde': true, Sentido: false }],
    ['connection', FLOW, edge(0), 'flow', { 'Grosor en píxeles': true, 'Opacidad (%)': true, Línea: true, Sentido: true }],
    ['still connection', FLOW, edge(1), 'flow', { Sentido: false }],
    ['relation', { type: 'er', entities: [{ id: 'a', columns: [] }], relations: [RELATION] }, edge(0), 'er', { 'Grosor en píxeles': true, 'Opacidad (%)': true, Color: true, Línea: false }],
    ['relation of classes', { type: 'class', classes: [{ id: 'a' }], relations: [{ ...RELATION, motion: 'dashes' }] }, edge(0), 'class', { 'Grosor en píxeles': true, 'Opacidad (%)': true, Línea: false, Sentido: true }],
    ['free shape', FLOW, { kind: 'shape', ids: ['nota'] }, 'flow', { 'Grosor en píxeles': true, 'Opacidad (%)': true, Sentido: false }],
    ['free arrow', FLOW, { kind: 'shape', ids: ['flecha'] }, 'flow', { 'Grosor en píxeles': true, 'Opacidad (%)': true, Sentido: true }],
    ['zone', { type: 'architecture', nodes: [], zones: [{ id: 'z', title: 'Z', nodes: [] }], edges: [] }, { kind: 'zone', id: 'z' }, 'architecture', { 'Grosor en píxeles': true, 'Opacidad (%)': true, Sentido: false }],
  ];
  it.each(cases)('are only where they do something: %s', (_name, doc, select, kind, expected) => {
    show(doc, select, kind);
    for (const [label, there] of Object.entries(expected)) expect(has(label), label).toBe(there);
  });

  it('writes a width by number, a name, and which way the motion goes', async () => {
    show(FLOW, edge(0));
    const px = screen.getByLabelText('Grosor en píxeles');
    await userEvent.type(px, '40{Enter}');
    expect(getAt(docNow(), 'edges.0.weight')).toBe(24);
    await userEvent.click(screen.getByRole('radio', { name: 'Gruesa' }));
    expect(getAt(docNow(), 'edges.0.weight')).toBe('thick');
    expect(px).toHaveProperty('value', '');
    await userEvent.click(screen.getByRole('button', { name: 'Sentido: va y vuelve' }));
    expect(getAt(docNow(), 'edges.0.travel')).toBe('both');
  });
});

describe('«Guardar este aspecto como estilo»', () => {
  const save = (): HTMLElement => screen.getByRole('button', { name: 'Guardar este aspecto como estilo' });

  it('makes the style, gives it to the box and takes out its own fields in one undo step', async () => {
    show({ type: 'flow', nodes: [{ id: 'a', label: 'A', status: 'risk', fill: '#ffe0e0', stroke: '#b23a48', shadow: 'soft' }], edges: [] }, ['a']);
    await userEvent.click(save());
    const name = screen.getByLabelText('Nombre del estilo');
    expect(document.activeElement).toBe(name);
    await userEvent.type(name, 'Muy Crítico');
    expect(screen.getByText('Se guarda como .muy-critico')).toBeTruthy();
    await userEvent.keyboard('{Enter}');
    expect(currentFileDoc()).toEqual({
      type: 'flow',
      format: 2,
      styles: { '.muy-critico': { order: 1, fill: '#ffe0e0', stroke: '#b23a48', shadow: 'soft' } },
      nodes: [{ id: 'a', label: 'A', status: 'risk', class: 'muy-critico' }],
      edges: [],
    });
    expect(steps()).toBe(1);
    expect(document.activeElement).toBe(chip('muy-critico'));
    act(() => useDoc.getState().undo());
    expect(node('a')).toMatchObject({ fill: '#ffe0e0' });
    expect(node('a')?.class).toBeUndefined();
  });

  it('adds to the styles it has, and refuses a name that is taken or that is not a name', async () => {
    show(FLOW, ['c']);
    await userEvent.click(save());
    const name = screen.getByLabelText('Nombre del estilo');
    await userEvent.type(name, 'pago{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('El nombre .pago ya está en uso.');
    await userEvent.clear(name);
    await userEvent.type(name, '2024{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Escribe un nombre que empiece con una letra.');
    expect(steps()).toBe(0);
    await userEvent.clear(name);
    await userEvent.type(name, 'blanco{Enter}');
    expect(node('c')).toEqual({ id: 'c', label: 'C', class: ['critico', 'blanco'] });
    expect(getAt(docNow(), 'styles')).toMatchObject({ '.blanco': { order: 3, fill: '#ffffff' } });
  });

  it('has nothing to save without a look of its own', () => {
    show(FLOW, ['b']);
    expect(save()).toHaveProperty('disabled', true);
    expect(screen.getByText('Cambia antes un color, el borde o el texto de esta pieza.')).toBeTruthy();
  });

  it('leaves it with Esc, and the focus goes back to the button', async () => {
    show(FLOW, ['c']);
    await userEvent.click(save());
    await userEvent.keyboard('algo{Escape}');
    expect(screen.queryByLabelText('Nombre del estilo')).toBeNull();
    expect(document.activeElement).toBe(save());
    expect(steps()).toBe(0);
  });

  it('puts the style in the page of a file with pages, and the format in the file', async () => {
    show({ type: 'pages', pages: [{ id: 'p', name: 'P', diagram: { type: 'flow', nodes: [{ id: 'a', label: 'A', fill: '#ffe0e0' }], edges: [] } }] }, ['a'], 'pages');
    await userEvent.click(save());
    await userEvent.type(screen.getByLabelText('Nombre del estilo'), 'rosa{Enter}');
    expect(currentFileDoc()).toMatchObject({ format: 2, pages: [{ diagram: { styles: { '.rosa': { fill: '#ffe0e0' } }, nodes: [{ class: 'rosa' }] } }] });
  });
});
