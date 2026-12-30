// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject, Selection } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { useDoc } from '../../store/doc';
import { useSelection } from '../../store/selection';
import { setupDom } from '../../test/setup-dom';
import { Inspector } from './Inspector';
import { docNow, openPartDoc } from './parts/test-utils';

setupDom();

type Kind = Parameters<typeof openPartDoc>[1];
function show(doc: JsonObject, kind: Kind, select: string[] | Selection = []): void {
  openPartDoc(doc, kind, Array.isArray(select) ? select : []);
  if (!Array.isArray(select)) useSelection.getState().select(select);
  render(<Inspector />);
}
const FLOW: JsonObject = { type: 'flow', lanes: [{ id: 'l', title: 'L' }], nodes: [{ id: 'a', label: 'A', lane: 'l' }, { id: 'b', label: 'B', lane: 'l' }], edges: [{ from: 'a', to: 'b' }] };
const SEQUENCE: JsonObject = { type: 'sequence', participants: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], steps: [{ from: 'a', to: 'b', label: 'x' }] };
const list = (name: string): HTMLElement => screen.getByRole('combobox', { name });
const steps = (): number => useDoc.getState().past.length;

describe('the look of the page', () => {
  it.each<[string, JsonObject, Kind]>([
    ['a graph', FLOW, 'flow'],
    ['a drawing without boxes', SEQUENCE, 'sequence'],
  ])('puts a ready look on %s in one step, and takes it out', async (_, doc, kind) => {
    show(doc, kind);
    await userEvent.click(screen.getByRole('button', { name: 'Poner el aspecto Señal' }));
    expect(docNow()).toMatchObject({ format: 5, styles: { page: { pattern: 'grid' }, node: {}, edge: {}, zone: {} } });
    expect(steps()).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar el aspecto' }));
    expect(docNow()).not.toHaveProperty('styles');
  });

  it('changes its background part by part', async () => {
    show(FLOW, 'flow');
    await userEvent.selectOptions(list('Dibujo del fondo'), 'dots');
    expect(getAt(docNow(), 'styles.page.pattern')).toBe('dots');
    await userEvent.click(screen.getByRole('button', { name: 'Añadir color' }));
    expect(getAt(docNow(), 'styles.page.series')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Quitar el color 1' }));
    expect(getAt(docNow(), 'styles.page.series')).toBeUndefined();
  });
});

describe('the look of each piece', () => {
  it.each<[string, JsonObject, Kind, string[] | Selection, string]>([
    ['a box', FLOW, 'flow', ['a'], 'nodes.0'],
    ['a lane', FLOW, 'flow', { kind: 'lane', id: 'l' }, 'lanes.0'],
    ['a participant', SEQUENCE, 'sequence', ['participants.0'], 'participants.0'],
    ['an idea', { type: 'mindmap', root: { label: 'R', children: [{ label: 'H' }] } }, 'mindmap', ['root.children.0'], 'root.children.0'],
  ])('gives another outline to %s', async (_, doc, kind, select, path) => {
    show(doc, kind, select);
    await userEvent.selectOptions(list('Silueta'), 'hexagon');
    expect(getAt(docNow(), `${path}.figure`)).toBe('hexagon');
    expect(docNow().format).toBe(5);
  });

  it.each<[string, JsonObject, Kind, string[] | Selection, string]>([
    ['a connection', FLOW, 'flow', { kind: 'edge', index: 0 }, 'edges.0'],
    ['a message', SEQUENCE, 'sequence', ['steps.0'], 'steps.0'],
  ])('dresses the label of %s', async (_, doc, kind, select, path) => {
    show(doc, kind, select);
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Fondo de la etiqueta' })).getByRole('radio', { name: 'Azul claro' }));
    expect(getAt(docNow(), `${path}.labelFill`)).toBeDefined();
  });

  it('gives a piece of a drawing without boxes an animation of the file', async () => {
    show({ ...SEQUENCE, format: 5, motions: { latido: { durationMs: 500, frames: [{ at: 50, scale: 1.1 }] } } }, 'sequence', ['participants.0']);
    await userEvent.selectOptions(list('Animación propia'), 'latido');
    expect(getAt(docNow(), 'participants.0.motion')).toBe('latido');
  });

  it('gives the outline to several boxes in one step', async () => {
    show(FLOW, 'flow', ['a', 'b']);
    await userEvent.selectOptions(list('Silueta'), 'pill');
    expect(docNow().nodes).toMatchObject([{ figure: 'pill' }, { figure: 'pill' }]);
    expect(steps()).toBe(1);
  });
});
