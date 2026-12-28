// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { currentFileDoc, useDoc } from '../../store/doc';
import { setupDom } from '../../test/setup-dom';
import { docNow, openPartDoc } from '../inspector/parts/test-utils';
import { withBrand } from './pack-fixture';
import { StylesPanel } from './StylesPanel';
import { useStylesPanel } from './store';

setupDom();

const LATIDO: Json = { durationMs: 600, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] };
const FLOW: JsonObject = {
  type: 'flow',
  format: 2,
  motions: { latido: LATIDO },
  packets: { pedido: { label: 'Pedido' } },
  styles: { node: { order: 1 }, edge: { order: 2 }, '.x': { order: 3 }, '.lleno': { order: 4, shadow: 'hard', shadowX: 9, motion: 'latido', carry: 'pedido', every: 900 } },
  nodes: [{ id: 'a', label: 'A', class: 'x' }],
  edges: [],
};

async function edit(name: string, doc: JsonObject = FLOW, kind: 'flow' | 'pages' = 'flow'): Promise<void> {
  openPartDoc(doc, kind);
  render(<StylesPanel />);
  await userEvent.click(screen.getByRole('button', { name: `Cambiar el estilo ${name}` }));
}
const rule = (name: string): Json | undefined => (getAt(docNow(), 'styles') as Record<string, Json>)[name];
const steps = (): number => useDoc.getState().past.length;
const box = (label: string): HTMLInputElement => screen.getByLabelText(label, { selector: 'input:not([type=range])' });
const list = (label: string): HTMLSelectElement => screen.getByRole('combobox', { name: label });
const options = (label: string): string[] => within(list(label)).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);

async function write(label: string, text: string): Promise<void> {
  await userEvent.clear(box(label));
  await userEvent.type(box(label), `${text}{Enter}`);
}

beforeEach(() => useStylesPanel.setState({ open: false, editing: undefined }));

describe('the full look in a style', () => {
  it('has the corners, the own dashes and the gradient of the boxes', async () => {
    await edit('Todas las cajas');
    await write('Radio de esquina', '14');
    await write('Trazos del borde a medida', '8 2');
    await userEvent.click(within(screen.getByRole('radiogroup', { name: 'Degradado hacia' })).getByRole('radio', { name: 'Azul claro' }));
    await write('Ángulo del degradado', '45');
    expect(rule('node')).toEqual({ order: 1, radius: 14, dash: [8, 2], fillTo: expect.stringMatching(/^#/), fillAngle: 45 });
    expect(steps()).toBe(4);
  });

  it('sets the shadow in detail, and can also write its usual value', async () => {
    await edit('.x');
    expect(screen.queryByRole('group', { name: 'Ajustes de la sombra' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Sombra: suave' }));
    const usual = box('Sombra arriba o abajo').placeholder;
    await write('Sombra a los lados', '6');
    await write('Desenfoque de la sombra', '20');
    await write('Fuerza de la sombra (%)', '40');
    expect(rule('.x')).toEqual({ order: 3, shadow: 'soft', shadowX: 6, shadowBlur: 20, shadowOpacity: 0.4 });
    await write('Sombra arriba o abajo', usual);
    expect(rule('.x')).toMatchObject({ shadowY: Number(usual) });
  });

  it('says what a connection carries, how often and the size of its tips', async () => {
    await edit('Todas las conexiones');
    await write('Tamaño de las puntas', '2');
    await userEvent.selectOptions(list('Paquete que pasa siempre'), 'pedido');
    expect(rule('edge')).toEqual({ order: 2, headSize: 2, carry: 'pedido' });
    expect(screen.queryByLabelText('Trazos del borde a medida')).toBeNull();
    expect(screen.queryByLabelText('Radio de esquina')).toBeNull();
  });

  it('gives an own animation, and takes out one property at a time', async () => {
    await edit('Todas las cajas');
    await userEvent.selectOptions(list('Animación propia'), 'latido');
    expect(rule('node')).toEqual({ order: 1, motion: 'latido' });
    await userEvent.selectOptions(list('Animación propia'), '');
    expect(rule('node')).toEqual({ order: 1 });
  });

  it('knows that an animation of boxes changes nothing in the connections, but not what a style with a name is for', async () => {
    await edit('Todas las conexiones');
    expect(within(list('Animación propia')).getByRole('option', { name: 'latido (no cambia nada aquí)' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: 'Volver a la lista' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar el estilo .x' }));
    expect(within(list('Animación propia')).getByRole('option', { name: 'latido' })).toHaveProperty('disabled', false);
  });

  it('takes out the shadow with its settings, and the movement with what it carries', async () => {
    await edit('.lleno');
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer sombra' }));
    expect(rule('.lleno')).toEqual({ order: 4, motion: 'latido', carry: 'pedido', every: 900 });
    await userEvent.click(screen.getByRole('button', { name: 'Restablecer movimiento' }));
    expect(rule('.lleno')).toEqual({ order: 4 });
  });

  it('a style of all the pages offers only the names of the file, and one of a page also those of the page', async () => {
    const pages: JsonObject = {
      type: 'pages',
      format: 2,
      motions: { comun: LATIDO },
      styles: { '.todas': { order: 1 } },
      pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'flow', motions: { solo: LATIDO }, styles: { '.una': { order: 1 } }, nodes: [{ id: 'a' }], edges: [] } }],
    };
    await edit('.todas', pages, 'pages');
    expect(options('Animación propia')).toEqual(['', 'comun']);
    await userEvent.selectOptions(list('Animación propia'), 'comun');
    expect(currentFileDoc()).toMatchObject({ styles: { '.todas': { motion: 'comun' } } });
    await userEvent.click(screen.getByRole('button', { name: 'Volver a la lista' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar el estilo .una' }));
    expect(options('Animación propia').sort()).toEqual(['', 'comun', 'solo']);
  });
});

describe('a style based on others', () => {
  const BASED: JsonObject = withBrand({ ...FLOW, styles: { '.base': { order: 1, fill: '#ff0000' }, '.otro': { order: 2, bold: true }, '.critico': { order: 3, weight: 3 } } });

  it('takes one or more, also of a package, each in one step, and lets one go', async () => {
    await edit('.critico', BASED);
    await userEvent.selectOptions(list('Basado en'), 'base');
    expect(rule('.critico')).toMatchObject({ class: 'base' });
    await userEvent.selectOptions(list('Basado en'), 'big');
    expect(rule('.critico')).toMatchObject({ class: ['base', 'big'] });
    expect(steps()).toBe(2);
    expect(options('Basado en')).not.toContain('critico');
    await userEvent.click(screen.getByRole('button', { name: 'Quitar base de la base' }));
    expect(rule('.critico')).toMatchObject({ class: 'big' });
    expect(document.activeElement).toBe(list('Basado en'));
  });
});
