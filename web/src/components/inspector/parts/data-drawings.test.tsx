// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { getAt } from 'oak-format/engine/model/path.js';
import { setupDom } from '../../../test/setup-dom';
import { useSelection } from '../../../store/selection';
import { Palette } from '../../shell/Palette';
import { Inspector } from '../Inspector';
import { docNow, openPartDoc } from './test-utils';

setupDom();

const CHART: JsonObject = { type: 'chart', format: 3, categories: ['A', 'B'], series: [{ name: 'S', values: [1, 2] }] };

describe('gráficos, flujo y tema', () => {
  it('pasa un gráfico a una tabla de prueba y muestra solo los campos de su tipo', async () => {
    openPartDoc(CHART, 'chart');
    render(<Inspector />);
    await userEvent.click(screen.getByRole('radio', { name: 'De una tabla' }));
    expect(getAt(docNow(), 'data.from')).toBe('ventas');
    expect(screen.getByLabelText('Agrupar por')).toBeTruthy();
    await userEvent.click(screen.getByRole('radio', { name: 'Puntos' }));
    expect(screen.queryByLabelText('Agrupar por')).toBeNull();
    expect(screen.getByLabelText('Eje horizontal')).toBeTruthy();
  });

  it('agrega un nodo a un Sankey', async () => {
    openPartDoc({ type: 'sankey', format: 3, links: [{ from: 'a', to: 'b', value: 3 }] }, 'sankey');
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Nodo' }));
    expect(getAt(docNow(), 'nodes.0.title')).toBe('Nodo 3');
  });

  it('cambia las particiones y el ritmo de un tema', async () => {
    openPartDoc({ type: 'topic', format: 3, id: 't', partitions: 1, events: [], groups: [{ id: 'g' }] }, 'topic');
    render(<Inspector />);
    await userEvent.click(screen.getByRole('button', { name: 'Una partición más' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Lento' }));
    expect(docNow()).toMatchObject({ partitions: 2, groups: [{ paceMs: 1500 }] });
  });

  const FLOW: JsonObject = { type: 'sankey', format: 3, nodes: [{ id: 'a', title: 'Visitas' }], links: [{ from: 'a', to: 'b', value: 3 }] };
  const pick = (id: string): void => act(() => useSelection.getState().select({ kind: 'node', ids: [id] }));

  it('la paleta agrega un nodo unido al que está seleccionado', async () => {
    openPartDoc(FLOW, 'sankey');
    pick('nodes.0');
    render(<Palette />);
    await userEvent.click(screen.getByRole('button', { name: 'Nodo' }));
    expect(getAt(docNow(), 'links.1')).toMatchObject({ from: 'a' });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['nodes.1'] });
  });

  it('un nodo que solo nombra un enlace se elige, toma color y se elimina con sus enlaces', async () => {
    openPartDoc(FLOW, 'sankey');
    render(<Inspector />);
    pick('b');
    expect(screen.getByLabelText('Nombre del nodo 2').closest('li')?.hasAttribute('data-on')).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'Verde' }));
    expect(getAt(docNow(), 'nodes.1')).toMatchObject({ id: 'b', color: 'green' });
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['nodes.1'] });
    await userEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    expect(docNow()).toMatchObject({ nodes: [{ id: 'a' }], links: [] });
  });

  it('un evento seleccionado se ve en la lista y se duplica con su clave', async () => {
    openPartDoc({ type: 'topic', format: 3, id: 't', partitions: 2, events: [{ label: 'creado', key: 'Ana' }], groups: [] }, 'topic');
    render(<Inspector />);
    pick('events.0');
    expect(screen.getByLabelText('Texto del evento 1').closest('li')?.hasAttribute('data-on')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Duplicar' }));
    expect(docNow().events).toEqual([{ label: 'creado', key: 'Ana' }, { label: 'creado', key: 'Ana' }]);
  });

  it('un gráfico junto al diagrama se edita en sus propiedades', async () => {
    openPartDoc({ type: 'sankey', format: 3, links: [], shapes: [{ id: 'g', kind: 'chart', chart: 'bar', x: 0, y: 0, w: 300, h: 200 }] }, 'sankey');
    render(<Inspector />);
    act(() => useSelection.getState().select({ kind: 'shape', ids: ['g'] }));
    await userEvent.click(screen.getByRole('radio', { name: 'Líneas' }));
    expect(getAt(docNow(), 'shapes.0.chart')).toBe('line');
  });
});
