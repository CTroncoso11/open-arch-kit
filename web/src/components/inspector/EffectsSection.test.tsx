// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject, VisualKind } from 'oak-format/engine/model/model.js';
import { findNode, findZone } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { attachCollab, detachCollab, receiveCollab, useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';

setupDom();

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', shadow: 'deep', rotate: -90 }],
  edges: [{ from: 'a', to: 'b' }],
  shapes: [
    { id: 'r1', kind: 'rect', x: 0, y: 0, width: 80, height: 40 },
    { id: 'r2', kind: 'rect', x: 90, y: 0, width: 80, height: 40 },
    { id: 'ar', kind: 'arrow', x: 0, y: 0, x2: 50, y2: 50 },
  ],
};
const FAMILIES: readonly (readonly [JsonObject, VisualKind, string])[] = [
  [FLOW, 'flow', 'a'],
  [{ type: 'architecture', title: 'Arq', zones: [], nodes: [{ id: 'a', title: 'A' }], edges: [] }, 'architecture', 'a'],
  [{ type: 'er', entities: [{ id: 'a', columns: [] }], relations: [] }, 'er', 'a'],
  [{ type: 'class', classes: [{ id: 'a' }], relations: [] }, 'class', 'a'],
  [{ type: 'state', states: [{ id: 'a' }], transitions: [] }, 'state', 'a'],
];

const steps = (): number => useDoc.getState().past.length;
const node = (id: string): JsonObject | undefined => findNode(docNow(), id);
const shadowButton = (name: string): HTMLElement => within(screen.getByRole('group', { name: 'Sombra' })).getByRole('button', { name: `Sombra: ${name}` });
const pressed = (el: HTMLElement): boolean => el.getAttribute('aria-pressed') === 'true';
const angleInput = (): HTMLElement => screen.getByLabelText('Giro en grados');

describe('Inspector · sombra y giro', () => {
  it.each(FAMILIES)('pone la sombra y el giro a un nodo de cada familia (%#)', async (doc, kind, id) => {
    openPartDoc(doc, kind, [id]);
    render(<Inspector />);
    await userEvent.click(shadowButton('suave'));
    await userEvent.click(screen.getByRole('button', { name: 'Girar a 45°' }));
    expect(node(id)).toMatchObject({ shadow: 'soft', rotate: 45 });
    expect(pressed(shadowButton('suave'))).toBe(true);
  });

  it('muestra cuatro sombras dibujadas y pulsar la activa la quita', async () => {
    openPartDoc(FLOW, 'flow', ['a']);
    render(<Inspector />);
    const all = within(screen.getByRole('group', { name: 'Sombra' })).getAllByRole('button');
    expect(all.map((b) => b.textContent)).toEqual(['Ninguna', 'Suave', 'Profunda', 'Dura']);
    const filters = all.map((b) => b.querySelector('rect')?.style.filter ?? '');
    expect(filters[0]).toBe('');
    expect(new Set(filters).size).toBe(4);
    expect(all.some(pressed)).toBe(false);
    await userEvent.click(shadowButton('ninguna'));
    expect(node('a')?.shadow).toBe('none');
    await userEvent.click(shadowButton('ninguna'));
    expect(node('a')?.shadow).toBeUndefined();
  });

  it('el giro escrito se guarda al salir del campo como un solo paso y vacío lo quita', async () => {
    openPartDoc(FLOW, 'flow', ['b']);
    render(<Inspector />);
    expect(angleInput()).toHaveProperty('value', '270');
    await userEvent.clear(angleInput());
    await userEvent.type(angleInput(), '-15{Enter}');
    expect(node('b')?.rotate).toBe(345);
    expect(steps()).toBe(1);
    await userEvent.clear(angleInput());
    await userEvent.tab();
    expect(node('b')?.rotate).toBeUndefined();
    expect(pressed(screen.getByRole('button', { name: 'Girar a 0°' }))).toBe(true);
  });

  it('restablecer quita la sombra y el giro en un solo paso', async () => {
    openPartDoc(FLOW, 'flow', ['b']);
    render(<Inspector />);
    const reset = screen.getByRole('button', { name: 'Restablecer sombra y giro' });
    await userEvent.click(reset);
    expect(node('b')).toEqual({ id: 'b', label: 'B' });
    expect(steps()).toBe(1);
    expect(reset).toHaveProperty('disabled', true);
  });

  it('cambia varios nodos, varias formas y una selección mixta a la vez', async () => {
    openPartDoc(FLOW, 'flow', ['a', 'b']);
    const { rerender } = render(<Inspector />);
    await userEvent.click(shadowButton('dura'));
    await userEvent.click(screen.getByRole('button', { name: 'Girar a 180°' }));
    for (const id of ['a', 'b']) expect(node(id)).toMatchObject({ shadow: 'hard', rotate: 180 });

    useSelection.getState().select({ kind: 'shape', ids: ['r1', 'r2', 'ar'] });
    rerender(<Inspector />);
    await userEvent.click(shadowButton('suave'));
    await userEvent.click(screen.getByRole('button', { name: 'Girar a 90°' }));
    for (const id of ['r1', 'r2']) expect(findShape(docNow(), id)).toMatchObject({ shadow: 'soft', rotate: 90 });
    expect(findShape(docNow(), 'ar')).toEqual({ id: 'ar', kind: 'arrow', x: 0, y: 0, x2: 50, y2: 50 });

    useSelection.getState().select({ kind: 'mixed', nodes: ['a'], shapes: ['r1', 'ar'], zones: [] });
    rerender(<Inspector />);
    await userEvent.click(shadowButton('profunda'));
    expect([node('a')?.shadow, findShape(docNow(), 'r1')?.shadow, findShape(docNow(), 'ar')?.shadow]).toEqual(['deep', 'deep', undefined]);
  });

  it('girar deja la selección mixta como estaba', async () => {
    openPartDoc(FLOW, 'flow');
    const mixed = { kind: 'mixed', nodes: ['a'], shapes: ['r1', 'ar'], zones: [] } as const;
    useSelection.getState().select({ ...mixed, nodes: [...mixed.nodes], shapes: [...mixed.shapes], zones: [] });
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Girar a 90°' }));
    expect([node('a')?.rotate, findShape(docNow(), 'r1')?.rotate]).toEqual([90, 90]);
    expect(useSelection.getState().selection).toEqual(mixed);
  });

  it('un nodo bloqueado no se gira pero sí cambia de sombra', async () => {
    openPartDoc({ ...FLOW, positions: { a: { x: 0, y: 0, locked: true } } }, 'flow', ['a']);
    render(<Inspector />);
    expect(angleInput()).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Girar a 45°' })).toHaveProperty('disabled', true);
    await userEvent.click(shadowButton('suave'));
    expect(node('a')).toMatchObject({ shadow: 'soft' });
  });

  it('restablecer solo el giro no se junta con el cambio anterior', async () => {
    openPartDoc({ ...FLOW, nodes: [{ id: 'a', label: 'A' }], edges: [] }, 'flow', ['a']);
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Girar a 45°' }));
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer sombra y giro' }));
    expect(steps()).toBe(2);
  });

  it('un estado compuesto tiene sombra pero no giro', async () => {
    openPartDoc({ type: 'state', states: [{ id: 'c', states: [{ id: 'x' }] }], transitions: [] }, 'state');
    useSelection.getState().select({ kind: 'zone', id: 'c' });
    render(<Inspector />);
    await userEvent.click(shadowButton('suave'));
    expect(findZone(docNow(), 'c')?.shadow).toBe('soft');
    expect(screen.queryByLabelText('Giro en grados')).toBeNull();
  });
});

describe('Inspector · movimiento', () => {
  const edge = (): JsonObject | undefined => (docNow().edges as JsonObject[])[0];
  const pick = (group: string, name: string): HTMLElement => within(screen.getByRole('group', { name: group })).getByRole('button', { name: `${group}: ${name}` });

  it('cambia el movimiento y la velocidad de una conexión y la muestra los sigue', async () => {
    useUi.setState({ motion: 'full' });
    openPartDoc(FLOW, 'flow');
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<Inspector />);
    expect(screen.getByRole('img', { name: /Muestra del movimiento/ }).querySelector('animate, animateMotion')).toBeNull();
    await userEvent.click(pick('Movimiento de la línea', 'punto'));
    await userEvent.click(pick('Velocidad', 'rápida'));
    expect(edge()).toMatchObject({ motion: 'dot', speed: 'fast' });
    const sample = screen.getByRole('img', { name: 'Muestra del movimiento: punto, rápida' });
    expect(sample.querySelector('animateMotion')).not.toBeNull();
    await userEvent.click(pick('Movimiento de la línea', 'punto'));
    expect(edge()?.motion).toBeUndefined();
  });

  it('la muestra queda quieta con las animaciones reducidas', () => {
    useUi.setState({ motion: 'reduced' });
    openPartDoc({ ...FLOW, edges: [{ from: 'a', to: 'b', motion: 'glow' }] }, 'flow');
    useSelection.getState().select({ kind: 'edge', index: 0 });
    render(<Inspector />);
    expect(screen.getByRole('img', { name: /Muestra del movimiento: brillo/ }).querySelector('animate')).toBeNull();
  });

  it('también en flechas libres, y restablecer quita los dos campos de una vez', async () => {
    openPartDoc(FLOW, 'flow');
    useSelection.getState().select({ kind: 'shape', ids: ['ar'] });
    render(<Inspector />);
    expect(screen.queryByRole('group', { name: 'Sombra' })).toBeNull();
    await userEvent.click(pick('Movimiento de la línea', 'guiones'));
    await userEvent.click(pick('Velocidad', 'lenta'));
    expect(findShape(docNow(), 'ar')).toMatchObject({ motion: 'dashes', speed: 'slow' });
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer movimiento' }));
    expect(findShape(docNow(), 'ar')).toEqual({ id: 'ar', kind: 'arrow', x: 0, y: 0, x2: 50, y2: 50 });
    expect(steps()).toBe(3);
  });

  it('en solo lectura los controles están desactivados', () => {
    openPartDoc(FLOW, 'flow', ['a']);
    attachCollab('x.json', { access: 'view', online: () => true, push: () => undefined, hold: () => undefined, undo: () => undefined, redo: () => undefined });
    receiveCollab(FLOW);
    useSelection.getState().select({ kind: 'node', ids: ['a'] });
    render(<Inspector />);
    expect(shadowButton('suave').closest('fieldset')).toHaveProperty('disabled', true);
    detachCollab();
  });
});
