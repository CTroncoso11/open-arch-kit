// @vitest-environment jsdom
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useUi } from '../../store/ui';
import { setupDom } from '../../test/setup-dom';
import { DIAGRAM_TYPES } from '../../api/schemas';
import { codecFor, loadCodecs } from '../../spec/codec';
import { ActionsProvider, useActions } from './actions/catalog';
import { CheatSheet, ShortcutSheet, shortcutsOf } from './CheatSheet';

setupDom();

const shortcuts = () => shortcutsOf(renderHook(useActions, { wrapper: ActionsProvider }).result.current);
const rowsOf = () => shortcuts().flatMap(([, rows]) => rows);
const keys = (): string[] => rowsOf().map(([k]) => k);

describe('ShortcutSheet', () => {
  it('«?» opens the sheet, but not while typing in a field', () => {
    render(
      <>
        <input aria-label="campo" />
        <ShortcutSheet />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('campo'), { key: '?' });
    expect(useUi.getState().shortcutsOpen).toBe(false);
    fireEvent.keyDown(document.body, { key: '?' });
    expect(useUi.getState().shortcutsOpen).toBe(true);
    expect(screen.getByRole('heading', { name: 'Atajos de teclado' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'General' }).textContent).toContain('Ctrl KBuscar una acción');
  });

  it('takes names and keys from the catalogue of actions, and adds Ctrl K', () => {
    expect(rowsOf()).toEqual(
      expect.arrayContaining([
        ['?', 'Atajos de teclado'],
        ['Ctrl K', 'Buscar una acción'],
        ['Ctrl S', 'Guardar ahora'],
        ['Alt C', 'Código'],
        ['Ctrl J', 'Asistente IA'],
        ['V R O D T A', 'seleccionar · rectángulo · elipse · rombo · texto · flecha'],
        ['C', 'comentario: clic en el lienzo o en un elemento'],
        ['Ctrl Z / Ctrl Y', 'deshacer / rehacer (también Ctrl Shift Z)'],
      ]),
    );
  });

  it('closes with its button', async () => {
    useUi.setState({ shortcutsOpen: true });
    render(<ShortcutSheet />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(useUi.getState().shortcutsOpen).toBe(false);
  });

  it('lists the new editing shortcuts once each', () => {
    for (const k of ['?', 'Ctrl C / Ctrl X / Ctrl V', 'Ctrl D', 'Doble clic en el texto · F2 · Enter', 'Doble clic en la caja', 'Alt Shift H / Alt Shift V', 'Botón +', 'Alt + Flecha', 'Punta', 'Quiebre', 'Ctrl J']) {
      expect(keys()).toContain(k);
    }
    expect(new Set(keys()).size).toBe(keys().length);
  });

  it('lists the route gestures in their own group', () => {
    const route = shortcuts().find(([group]) => group === 'Trazado')?.[1].map(([k]) => k);
    expect(route).toEqual(['Tramo', 'Punto medio', 'Quiebre', 'Etiqueta', 'Punta', 'Inspector']);
  });

  it('lists the file drawer, palette and resize shortcuts', () => {
    expect(rowsOf()).toEqual(
      expect.arrayContaining([
        ['Ctrl O', 'Archivos'],
        ['Alt B', 'Paleta de formas'],
        ['/', 'buscar formas'],
        ['Shift + esquina', 'mantener la proporción'],
      ]),
    );
  });
});

describe('CheatSheet format 3 examples', () => {
  const GROUPS = [
    'Datos, tabla viva y acciones nuevas',
    'Cuerpos, campos de paquetes y endpoints',
    'Escenarios y toques',
    'Latencias, trazas y mapa de calor',
    'Gráfico con datos',
    'Gráfico junto al dibujo',
  ];

  it('shows a group for each new thing and every example reads back', async () => {
    await loadCodecs();
    const { container } = render(<CheatSheet current={undefined} />);
    for (const title of GROUPS) expect(screen.getByText(title), title).toBeTruthy();
    const examples = [...container.querySelectorAll('pre')].map((pre) => pre.textContent ?? '');
    expect(examples.length).toBe(GROUPS.length + DIAGRAM_TYPES.length + 3);
    for (const text of examples) expect(codecFor('example.oak').parse(text), text).toBeDefined();
    const all = examples.join('\n');
    for (const word of ['dataset ', 'body ', 'packet ', 'endpoint ', 'scenario ', 'on tap ', 'trace ', 'heat ', 'shape ventas chart', 'data pedidos', 'count ', 'write ', 'camera ', 'insert ', 'update ', 'delete ', 'select ', 'sankey ', 'topic ', '[on: base]', '[travels: true]', 'value stock 2']) {
      expect(all, word).toContain(word);
    }
  });

  it('writes every new example as .oak, with its tips', async () => {
    await loadCodecs();
    const { container } = render(<CheatSheet current={undefined} />);
    const blocks = [...container.querySelectorAll('details')].filter((block) => GROUPS.includes(block.querySelector('summary')?.textContent ?? ''));
    expect(blocks).toHaveLength(GROUPS.length);
    for (const block of blocks) {
      const text = block.querySelector('pre')?.textContent ?? '';
      expect(text, text).toContain('format 3');
      expect(block.querySelectorAll('li').length, text).toBeGreaterThan(0);
    }
  });
});
