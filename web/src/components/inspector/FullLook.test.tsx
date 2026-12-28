// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FRAME_KEYS, SUDDEN_KEYS } from 'oak-format/engine/model/look/animated.js';
import type { Json, JsonObject, Selection } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { useMotionPanel } from '../motion/store';
import { useDataPanel } from '../data/store';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';
import { PropertyField, propertyLabel } from './PropertyField';

setupDom();

const NAMED: JsonObject = {
  format: 2,
  motions: {
    latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] },
    brilla: { durationMs: 600, frames: [{ at: 0, opacity: 1, scale: 1 }, { at: 50, opacity: 0.4 }] },
    tinta: { durationMs: 600, frames: [{ at: 0, color: 'red' }, { at: 50, color: 'blue' }] },
  },
  packets: { pedido: { label: 'Pedido', color: 'amber' }, recibo: { color: 'green' } },
};
const FLOW: JsonObject = {
  type: 'flow',
  ...NAMED,
  styles: { '.vivo': { order: 1, shadow: 'deep', shadowX: 12, radius: 20, dash: [9, 3], fillTo: '#ffeeaa', motion: 'latido' }, '.camino': { order: 2, carry: 'pedido', every: 2000, headSize: 2 } },
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', class: 'vivo' }],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a', class: 'camino' }],
  shapes: [
    { id: 'nota', kind: 'rect', x: 0, y: 0, width: 80, height: 40, radius: 999 },
    { id: 'flecha', kind: 'arrow', x: 0, y: 0, x2: 50, y2: 50 },
  ],
};
const edge = (index: number): Selection => ({ kind: 'edge', index });
const shape = (id: string): Selection => ({ kind: 'shape', ids: [id] });

function show(doc: JsonObject, select: string[] | Selection, kind: Parameters<typeof openPartDoc>[1] = 'flow'): void {
  openPartDoc(doc, kind, Array.isArray(select) ? select : []);
  if (!Array.isArray(select)) useSelection.getState().select(select);
  render(<Inspector />);
}
const steps = (): number => useDoc.getState().past.length;
const node = (id: string): JsonObject | undefined => findNode(docNow(), id);
const edgeNow = (index: number): Json | undefined => getAt(docNow(), `edges.${index}`);
const box = (label: string): HTMLInputElement => screen.getByLabelText(label, { selector: 'input:not([type=range])' });
const list = (label: string): HTMLSelectElement => screen.getByRole('combobox', { name: label });
const origin = (field: string, selector: string): HTMLElement | null => screen.queryByTitle(`${field}: viene del estilo ${selector}`);

async function write(label: string, text: string): Promise<void> {
  await userEvent.clear(box(label));
  await userEvent.type(box(label), `${text}{Enter}`);
}

describe('the look of a box', () => {
  it('rounds its corners and draws its border with own dashes, each with one step', async () => {
    show(FLOW, ['a']);
    await write('Radio de esquina', '12');
    await write('Trazos del borde a medida', '8 2 1 2');
    expect(node('a')).toMatchObject({ radius: 12, dash: [8, 2, 1, 2] });
    expect(steps()).toBe(2);
  });

  it('has no radius on a figure without corners', () => {
    show({ type: 'flow', nodes: [{ id: 'a', label: 'A', kind: 'decision' }], edges: [] }, ['a']);
    expect(screen.queryByLabelText('Radio de esquina', { selector: 'input:not([type=range])' })).toBeNull();
    expect(screen.getByLabelText('Trazos del borde a medida', { selector: 'input:not([type=range])' })).toBeTruthy();
  });

  it('a pick of the line takes out the dashes, which would hide it, in the same step', async () => {
    show({ ...FLOW, nodes: [{ id: 'a', label: 'A', dash: [6, 4] }], edges: [] }, ['a']);
    const line = screen.getByRole('radiogroup', { name: 'Línea del borde' });
    expect(within(line).queryByRole('radio', { checked: true })).toBeNull();
    await userEvent.click(within(line).getByRole('radio', { name: 'Puntos' }));
    expect(node('a')).toEqual({ id: 'a', label: 'A', line: 'dotted' });
    expect(steps()).toBe(1);
  });

  it('an own line wins over the dashes of a style, also the solid one', async () => {
    show(FLOW, ['b']);
    const line = screen.getByRole('radiogroup', { name: 'Línea del borde' });
    expect(within(line).queryByRole('radio', { checked: true })).toBeNull();
    await userEvent.click(within(line).getByRole('radio', { name: 'Continua' }));
    expect(node('b')?.line).toBe('solid');
    expect(within(line).getByRole('radio', { name: 'Continua' }).getAttribute('aria-checked')).toBe('true');
    await write('Trazos del borde a medida', '4 4');
    expect(node('b')?.dash).toEqual([4, 4]);
    expect(within(line).queryByRole('radio', { checked: true })).toBeNull();
  });

  it('a gradient has its angle only when there is one, and the usual angle is not written', async () => {
    show(FLOW, ['a']);
    expect(screen.queryByLabelText('Ángulo del degradado')).toBeNull();
    const to = within(screen.getByRole('radiogroup', { name: 'Degradado hacia' }));
    await userEvent.click(to.getByRole('radio', { name: 'Azul claro' }));
    expect(node('a')?.fillTo).toMatch(/^#/);
    await write('Ángulo del degradado', '45');
    expect(node('a')?.fillAngle).toBe(45);
    await write('Ángulo del degradado', '90');
    expect(node('a')?.fillAngle).toBeUndefined();
    await userEvent.click(to.getByRole('radio', { name: 'Sin degradado' }));
    expect(node('a')).toEqual({ id: 'a', label: 'A' });
  });

  it('dragging a slider is one step', () => {
    show(FLOW, ['a']);
    const slider = screen.getByRole('slider', { name: 'Radio de esquina, deslizador' });
    for (const value of ['4', '9', '15']) fireEvent.change(slider, { target: { value } });
    expect(node('a')?.radius).toBe(15);
    expect(steps()).toBe(1);
  });
});

describe('the settings of a shadow', () => {
  const settings = (): HTMLElement | null => screen.queryByRole('group', { name: 'Ajustes de la sombra' });
  const press = (name: string): Promise<void> => userEvent.click(screen.getByRole('button', { name: `Sombra: ${name}` }));

  it('are there when it casts one, and start from the numbers of its name', async () => {
    show(FLOW, ['a']);
    expect(settings()).toBeNull();
    await press('dura');
    expect(settings()).not.toBeNull();
    expect(Number(box('Desenfoque de la sombra').placeholder)).toBe(0);
    await press('ninguna');
    expect(settings()).toBeNull();
  });

  it('change its colour, its place, its blur and its strength', async () => {
    show(FLOW, ['a']);
    await press('suave');
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Color de la sombra' })).getByRole('radio', { name: 'Rojo' }));
    await write('Sombra a los lados', '-10');
    await write('Sombra arriba o abajo', '0');
    await write('Desenfoque de la sombra', '20');
    await write('Fuerza de la sombra (%)', '70');
    expect(node('a')).toMatchObject({ shadow: 'soft', shadowX: -10, shadowY: 0, shadowBlur: 20, shadowOpacity: 0.7 });
    expect(node('a')?.shadowColor).toMatch(/^#/);
  });

  it('go away with it, in one step', async () => {
    const own = { id: 'a', label: 'A', shadow: 'soft', shadowX: 3, shadowColor: '#ff0000' };
    show({ ...FLOW, nodes: [own], edges: [] }, ['a']);
    await press('suave');
    expect(node('a')).toEqual({ id: 'a', label: 'A' });
    act(() => useDoc.getState().undo());
    expect(node('a')).toEqual(own);
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer sombra y giro' }));
    expect(node('a')).toEqual({ id: 'a', label: 'A' });
  });

  it('alone they also give a shadow', () => {
    show({ ...FLOW, nodes: [{ id: 'a', label: 'A', shadowX: 0, shadowY: 0 }], edges: [] }, ['a']);
    expect(settings()).not.toBeNull();
  });
});

describe('what comes from a style', () => {
  it('says from which one, in every new control', () => {
    show(FLOW, ['b']);
    for (const field of ['Radio de esquina', 'Trazos del borde a medida', 'Degradado hacia', 'Sombra', 'Sombra a los lados', 'Animación propia']) expect(origin(field, '.vivo')?.textContent, field).toBe('de .vivo');
    expect([box('Radio de esquina').value, box('Trazos del borde a medida').value, box('Sombra a los lados').value]).toEqual(['20', '9 3', '12']);
    expect(list('Animación propia').value).toBe('latido');
    expect(screen.getByLabelText('Ángulo del degradado')).toBeTruthy();
  });

  it('gives way to the own value, and «Quitar» goes back', async () => {
    show(FLOW, ['b']);
    await write('Sombra a los lados', '4');
    expect(node('b')?.shadowX).toBe(4);
    expect(origin('Sombra a los lados', '.vivo')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Quitar Sombra a los lados propio y volver al de .vivo' }));
    expect(node('b')?.shadowX).toBeUndefined();
    expect(box('Sombra a los lados').value).toBe('12');
  });

  it('also in a connection', () => {
    show(FLOW, edge(1));
    for (const field of ['Tamaño de las puntas', 'Paquete que pasa siempre', 'Sale uno cada']) expect(origin(field, '.camino')?.textContent, field).toBe('de .camino');
    expect([list('Paquete que pasa siempre').value, box('Sale uno cada').value, box('Tamaño de las puntas').value]).toEqual(['pedido', '2000', '2']);
  });
});

describe('the own animation of a box', () => {
  it('is one of the file, and leaves with «Ninguna»', async () => {
    show(FLOW, ['a']);
    expect([...list('Animación propia').options].map((o) => o.text)).toEqual(['Ninguna', 'latido', 'brilla', 'tinta (no cambia nada aquí)']);
    await userEvent.selectOptions(list('Animación propia'), 'latido');
    expect(node('a')?.motion).toBe('latido');
    await userEvent.selectOptions(list('Animación propia'), '');
    expect(node('a')?.motion).toBeUndefined();
  });

  it('can stay still although its style moves it', async () => {
    show(FLOW, ['b']);
    await userEvent.selectOptions(list('Animación propia'), 'none');
    expect(node('b')?.motion).toBe('none');
  });

  it('several boxes and shapes get it at once, but not the arrows', async () => {
    show(FLOW, { kind: 'mixed', nodes: ['a', 'b'], shapes: ['nota', 'flecha'], zones: [] });
    await userEvent.selectOptions(list('Animación propia'), 'latido');
    expect([node('a')?.motion, node('b')?.motion, findShape(docNow(), 'nota')?.motion, findShape(docNow(), 'flecha')?.motion]).toEqual(['latido', 'latido', 'latido', undefined]);
    expect(steps()).toBe(1);
  });

  it('says when the file has none, or when its name is lost, and leads to the panel', async () => {
    show({ type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] }, ['a']);
    expect(screen.getByText('Este archivo no tiene animaciones propias.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ver y crear animaciones' }));
    expect(useMotionPanel.getState().open).toBe(true);
    act(() => useMotionPanel.getState().setOpen(false));
  });

  it('shows a lost name', () => {
    show({ ...FLOW, nodes: [{ id: 'a', label: 'A', motion: 'perdida' }], edges: [] }, ['a']);
    expect(list('Animación propia').value).toBe('perdida');
    expect(screen.getByText('La animación perdida no existe en este archivo.')).toBeTruthy();
  });
});

describe('the movement of a connection', () => {
  const line = (name: string): HTMLElement => screen.getByRole('button', { name: `Movimiento de la línea: ${name}` });

  it('always carries a packet of the file, and says how often', async () => {
    show(FLOW, edge(0));
    expect(screen.queryByLabelText('Sale uno cada')).toBeNull();
    expect([...list('Paquete que pasa siempre').options].map((o) => o.text)).toEqual(['Ninguno', 'Pedido (pedido)', 'recibo']);
    await userEvent.selectOptions(list('Paquete que pasa siempre'), 'recibo');
    await write('Sale uno cada', '800');
    expect(edgeNow(0)).toEqual({ from: 'a', to: 'b', carry: 'recibo', every: 800 });
    expect(screen.getByRole('img', { name: /Muestra del movimiento/ }).querySelector('[data-carries]')).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Sentido' })).toBeTruthy();
    await userEvent.selectOptions(list('Paquete que pasa siempre'), '');
    expect(edgeNow(0)).toEqual({ from: 'a', to: 'b' });
  });

  it('a packet and the dot take each other out', async () => {
    show(FLOW, edge(0));
    await userEvent.click(line('punto'));
    await userEvent.selectOptions(list('Paquete que pasa siempre'), 'pedido');
    expect(edgeNow(0)).toEqual({ from: 'a', to: 'b', carry: 'pedido' });
    await userEvent.click(line('punto'));
    expect(edgeNow(0)).toEqual({ from: 'a', to: 'b', motion: 'dot' });
    await userEvent.click(line('guiones'));
    await userEvent.selectOptions(list('Paquete que pasa siempre'), 'pedido');
    expect(edgeNow(0)).toEqual({ from: 'a', to: 'b', motion: 'dashes', carry: 'pedido' });
  });

  it('an own animation has its own time: the speed goes away', async () => {
    show({ ...FLOW, edges: [{ from: 'a', to: 'b', motion: 'glow', speed: 'fast' }] }, edge(0));
    await userEvent.selectOptions(list('Animación propia'), 'brilla');
    expect(edgeNow(0)).toEqual({ from: 'a', to: 'b', motion: 'brilla' });
    expect(screen.queryByRole('group', { name: 'Velocidad' })).toBeNull();
    expect(line('brillo').getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer movimiento' }));
    expect(edgeNow(0)).toEqual({ from: 'a', to: 'b' });
  });

  it.each<[string, string[] | Selection, string[]]>([
    ['a connection', edge(0), ['latido']],
    ['a free arrow', shape('flecha'), ['latido']],
    ['a box', ['a'], ['tinta']],
    ['a free shape', shape('nota'), []],
  ])('%s cannot take an animation that changes nothing in it, and the list says it', (_what, select, unseen) => {
    show(FLOW, select);
    const options = within(list('Animación propia')).getAllByRole<HTMLOptionElement>('option');
    expect(options.filter((o) => o.disabled).map((o) => o.value)).toEqual(unseen);
    for (const o of options) expect(o.textContent?.includes('no cambia nada aquí')).toBe(o.disabled);
  });

  it('leads to the packets, and a free arrow carries none', async () => {
    show({ ...FLOW, packets: {} }, edge(0));
    expect(screen.getByText('Este archivo no tiene paquetes.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Ver y crear paquetes' }));
    expect(useDataPanel.getState()).toMatchObject({ open: true, kind: 'packet' });
    act(() => {
      useDataPanel.getState().setOpen(false);
      useSelection.getState().select(shape('flecha'));
    });
    expect(screen.queryByRole('button', { name: 'Ver y crear paquetes' })).toBeNull();
    await write('Tamaño de las puntas', '2.5');
    await write('Trazos a medida', '5 5');
    expect(findShape(docNow(), 'flecha')).toMatchObject({ headSize: 2.5, dash: [5, 5] });
  });

  it('a relation has the size of its tips but not other dashes', async () => {
    show({ type: 'er', ...NAMED, entities: [{ id: 'a', columns: [] }, { id: 'b', columns: [] }], relations: [{ from: 'a', to: 'b' }] }, edge(0), 'er');
    expect(screen.queryByLabelText('Trazos a medida')).toBeNull();
    await write('Tamaño de las puntas', '1.5');
    await userEvent.selectOptions(list('Paquete que pasa siempre'), 'pedido');
    expect(getAt(docNow(), 'relations.0')).toMatchObject({ headSize: 1.5, carry: 'pedido' });
  });
});

describe('a look saved as a style', () => {
  it('rounds a pill as much as a style can', async () => {
    show(FLOW, shape('nota'));
    await userEvent.click(screen.getByRole('button', { name: 'Guardar este aspecto como estilo' }));
    await userEvent.type(screen.getByLabelText('Nombre del estilo'), 'pildora{Enter}');
    expect(getAt(currentFileDoc() ?? {}, 'styles')).toMatchObject({ '.pildora': { radius: 64 } });
    expect(findShape(docNow(), 'nota')).toMatchObject({ class: 'pildora' });
  });
});

describe('PropertyField', () => {
  it.each([...FRAME_KEYS, ...SUDDEN_KEYS])('%s has its name and its control, and leaves with «Quitar»', async (k) => {
    const values: Readonly<Record<string, Json>> = { fill: '#aabbcc', fillTo: '#aabbcc', stroke: '#aabbcc', textColor: '#aabbcc', color: '#aabbcc', shadowColor: '#aabbcc', shadow: 'deep', line: 'dashed', dash: [6, 4], opacity: 0.5, shadowOpacity: 0.5 };
    const said = vi.fn();
    const { rerender } = render(<PropertyField k={k} value={values[k] ?? 2} onChange={said} id="punto-1" />);
    expect(propertyLabel(k)).not.toBe(k);
    expect(screen.getAllByText(propertyLabel(k)).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: `Quitar ${propertyLabel(k)}` }));
    expect(said).toHaveBeenCalledWith(undefined, false);
    rerender(<PropertyField k={k} value={undefined} onChange={said} id="punto-1" />);
    expect(screen.queryByRole('button', { name: `Quitar ${propertyLabel(k)}` })).toBeNull();
  });

  it('says what changes, also while it is dragged, and keeps a value that is the usual one', () => {
    const said = vi.fn();
    render(<PropertyField k="opacity" value={0.5} onChange={said} />);
    fireEvent.change(screen.getByRole('slider'), { target: { value: '100' } });
    expect(said).toHaveBeenCalledWith(1, true);
  });

  it('has nothing for a property that does not change with time', () => {
    const { container } = render(<PropertyField k="route" value="ortho" onChange={() => undefined} />);
    expect(container.innerHTML).toBe('');
  });
});
