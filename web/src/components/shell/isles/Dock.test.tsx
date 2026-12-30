// @vitest-environment jsdom
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { useDoc } from '../../../store/doc';
import { usePopups } from '../../../store/popup';
import { useSelection } from '../../../store/selection';
import { useTools } from '../../../store/tools';
import { computeLayout, useUi } from '../../../store/ui';
import { setupDom } from '../../../test/setup-dom';
import { usePlayer } from '../../canvas/player/store';
import { openPartDoc } from '../../inspector/parts/test-utils';
import { closeSheet } from '../panels/one-sheet';
import { Dock } from './Dock';
import { renderWithActions } from './test-utils';

vi.mock('../../canvas/player/PlayerDock', () => ({ PlayerDock: () => <div>reproductor</div> }));
vi.mock('../../canvas/SelectionDock', () => ({ SelectionDock: () => <div>elegido<button type="button">Copiar</button></div> }));

setupDom();

const FLOW: JsonObject = { type: 'flow', title: 'Pedidos', nodes: [{ id: 'a', label: 'A' }], edges: [] };

const screenOf = (width: number, height = 900): void => useUi.getState().setViewport(width, height);
const names = (): (string | null)[] => within(screen.getByRole('toolbar', { name: 'Herramientas' })).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });
const items = (menu: string): (string | null | undefined)[] => within(screen.getByRole('menu', { name: menu })).getAllByRole('menuitemcheckbox').map((b) => b.querySelector('span')?.textContent);

beforeEach(() => openPartDoc(FLOW, 'flow'));

afterEach(() => {
  usePopups.getState().show(undefined);
  usePlayer.setState({ preset: undefined });
});

describe('the dock of each screen', () => {
  it('gives the keyboard to the first button of what takes the place of the one that had it', () => {
    screenOf(390, 664);
    renderWithActions(<Dock />);
    act(() => button('Seleccionar').focus());
    act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
    expect(document.activeElement).toBe(button('Copiar'));
  });

  it('has the tools, the history and «Reproducir» on a desktop', () => {
    screenOf(1440);
    renderWithActions(<Dock />);
    expect(names()).toEqual(['Seleccionar', 'Rectángulo', 'Elipse', 'Rombo', 'Texto', 'Flecha', 'Comentar', 'Paleta de formas', 'Deshacer', 'Rehacer', 'Reproducir']);
    expect(button('Reproducir').textContent).toBe('Reproducir');
  });

  it('has the history, «Reproducir» and the panels on a tablet', async () => {
    screenOf(820, 1100);
    renderWithActions(<Dock />);
    expect(names()).toEqual(['Deshacer', 'Rehacer', 'Reproducir', 'Paneles']);
    await userEvent.click(button('Paneles'));
    expect(button('Paneles').getAttribute('aria-expanded')).toBe('true');
    expect(items('Paneles')).toEqual(['Código', 'Propiedades', 'Biblioteca', 'Comentarios', 'Revisión visual', 'Editar los pasos']);
  });

  it('has «Agregar» and the panels on a phone', async () => {
    screenOf(390, 664);
    renderWithActions(<Dock />);
    expect(names()).toEqual(['Seleccionar', 'Agregar', 'Flecha', 'Deshacer', 'Rehacer', 'Paneles']);
    await userEvent.click(button('Paneles'));
    expect(items('Paneles')).toEqual(['Código', 'Propiedades', 'Biblioteca', 'Comentarios', 'Revisión visual', 'Editar los pasos', 'Asistente IA']);
  });

  it('«Agregar» shows the tool that was chosen in it, and Escape closes it back to its button', async () => {
    screenOf(390, 664);
    const user = userEvent.setup();
    renderWithActions(<Dock />);
    await user.click(button('Agregar'));
    await user.click(screen.getByRole('menuitemcheckbox', { name: /Rombo/ }));
    expect(useTools.getState().tool).toBe('diamond');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(button('Agregar: Rombo').dataset.chosen).toBe('true');
    await user.click(button('Agregar: Rombo'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button('Agregar: Rombo'));
  });

  it('a comment-only document only selects and comments', async () => {
    screenOf(1440);
    useDoc.setState({ access: 'comment' });
    renderWithActions(<Dock />);
    const enabled = within(screen.getByRole('toolbar')).getAllByRole('button').filter((b) => !b.hasAttribute('disabled'));
    expect(enabled.map((b) => b.getAttribute('aria-label'))).toEqual(['Seleccionar', 'Comentar', 'Paleta de formas', 'Reproducir']);
  });
});

describe('what the dock holds', () => {
  it('shows the player while something plays, and the tools until its code comes', async () => {
    screenOf(1440);
    renderWithActions(<Dock />);
    act(() => usePlayer.setState({ preset: 'build' }));
    expect(button('Rectángulo')).toBeTruthy();
    expect(await screen.findByText('reproductor')).toBeTruthy();
    expect(screen.queryByRole('toolbar')).toBeNull();
    act(() => usePlayer.setState({ preset: undefined }));
    expect(screen.queryByText('reproductor')).toBeNull();
  });

  it('shows the selection only on a phone that can edit it or comment on it', () => {
    screenOf(390, 664);
    renderWithActions(<Dock />);
    act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
    expect(screen.getByText('elegido')).toBeTruthy();
    act(() => useDoc.setState({ access: 'comment' }));
    expect(screen.getByText('elegido')).toBeTruthy();
    act(() => useDoc.setState({ access: 'view' }));
    expect(screen.queryByText('elegido')).toBeNull();
    act(() => {
      useDoc.setState({ access: 'edit' });
      screenOf(1440);
    });
    expect(screen.queryByText('elegido')).toBeNull();
  });
});

describe('the panels on a narrow screen', () => {
  const layout = () => computeLayout({ ...useUi.getState(), width: 390, height: 664 });

  beforeEach(() => screenOf(390, 664));

  const tabs = (): HTMLElement => screen.getByRole('toolbar', { name: 'Paneles' });
  const inTabs = (): (string | null)[] => within(tabs()).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
  const chosen = (): (string | null)[] => within(tabs()).getAllByRole('button').filter((b) => b.dataset.chosen).map((b) => b.getAttribute('aria-label'));
  const openSteps = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
    await user.click(button('Paneles'));
    await user.click(screen.getByRole('menuitemcheckbox', { name: /Editar los pasos/ }));
  };

  afterEach(() => act(closeSheet));

  it('with one open, the dock has the panels, the history and the way back', async () => {
    const user = userEvent.setup();
    renderWithActions(<Dock />);
    useTools.getState().setTool('rect');
    await openSteps(user);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(inTabs()).toEqual(['Animación', 'Propiedades', 'Biblioteca', 'Comentarios', 'Deshacer', 'Rehacer', 'Volver a las herramientas']);
    expect(chosen()).toEqual(['Animación']);
    expect(document.activeElement).toBe(button('Animación'));
    expect(useTools.getState().tool).toBe('select');
    await user.click(button('Propiedades'));
    expect(layout().side).toBe('drawer');
    expect(chosen()).toEqual(['Propiedades']);
    await user.click(button('Comentarios'));
    expect(chosen()).toEqual(['Comentarios']);
    await user.click(button('Volver a las herramientas'));
    expect(layout().hasPanel).toBe(false);
    expect(document.activeElement).toBe(button('Paneles'));
  });

  it('a press on the open one does not close it, and brings a low sheet up', async () => {
    const user = userEvent.setup();
    renderWithActions(<Dock />);
    await openSteps(user);
    act(() => useUi.getState().setSheet('peek'));
    await user.click(button('Animación'));
    expect(chosen()).toEqual(['Animación']);
    expect(useUi.getState().sheet).toBe('half');
    await user.keyboard('{Escape}');
    expect(layout().hasPanel).toBe(false);
  });

  it('what is chosen in the drawing does not hide them', () => {
    renderWithActions(<Dock />);
    act(() => useUi.getState().setSide(true));
    act(() => useSelection.getState().select({ kind: 'node', ids: ['a'] }));
    expect(tabs()).toBeTruthy();
    expect(screen.queryByText('elegido')).toBeNull();
    act(() => useUi.setState({ picking: true }));
    expect(tabs()).toBeTruthy();
    act(closeSheet);
    expect(screen.getByText('elegido')).toBeTruthy();
  });

  it('«Rehacer» goes where there is no room for it', () => {
    screenOf(340, 600);
    renderWithActions(<Dock />);
    act(() => useUi.getState().toggleCode());
    expect(inTabs()).not.toContain('Rehacer');
    expect(chosen()).toEqual([]);
  });
});

describe('a desktop with little room', () => {
  /** jsdom measures nothing: each button is as wide as given, and one with its name three times that. */
  const measureWith = (button: number): void => {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return [...this.querySelectorAll('button')].reduce((sum, b) => sum + (b.textContent ? button * 3 : button), 0);
      },
    });
  };

  beforeEach(() => {
    screenOf(1100);
    useUi.setState({ showCode: true, showSide: true });
  });

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
  });

  it('«Reproducir» loses its name first', () => {
    measureWith(38);
    renderWithActions(<Dock />);
    expect(button('Reproducir').textContent).toBe('');
    expect(names()).toContain('Rombo');
  });

  it('then the basic shapes go inside «Agregar», and come back with the room', async () => {
    measureWith(45);
    renderWithActions(<Dock />);
    expect(names()).toEqual(['Seleccionar', 'Agregar', 'Texto', 'Flecha', 'Comentar', 'Paleta de formas', 'Deshacer', 'Rehacer', 'Reproducir']);
    act(() => useUi.setState({ showCode: false, showSide: false, viewport: 1440 }));
    expect(names()).toContain('Rombo');
    expect(button('Reproducir').textContent).toBe('Reproducir');
  });
});
