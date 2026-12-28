// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import indexHtml from '../../../../index.html?raw';
import { usePopups } from '../../../store/popup';
import { useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { IDLE_SYNC, useSync } from '../../../sync/status';
import { setupDom } from '../../../test/setup-dom';
import { useCloud } from '../../cloud/state';
import { HomeBar } from './HomeBar';

setupDom();

beforeEach(() => {
  useMode.setState({ mode: 'local', google: false, guestDays: 7 });
  useCloud.setState({ user: { id: 'u1', name: 'Ana Pérez', kind: 'local' }, current: undefined });
  useSync.setState(IDLE_SYNC);
  usePopups.getState().show(undefined);
});

describe('HomeBar', () => {
  it('la página se llama Oak antes de cargar el panel', () => {
    expect(indexHtml).toContain('<title>Oak · editor</title>');
  });

  it('dice Inicio, con ajustes, atajos y cuenta; sin asistente ni compartir', () => {
    render(<HomeBar />);
    expect(screen.getByText('Inicio')).toBeTruthy();
    expect(document.title).toBe('Oak');
    for (const name of ['Tema: Sistema', 'Animaciones de la interfaz', 'Switch to English', 'Atajos de teclado', 'Cuenta: Ana Pérez']) expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Asistente IA' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull();
    expect(screen.getByRole('banner').className).not.toMatch(/overflow(-y)?-(hidden|auto|scroll)/);
  });

  it('cambia el tema y abre los atajos', async () => {
    render(<HomeBar />);
    await userEvent.click(screen.getByRole('button', { name: 'Tema: Sistema' }));
    expect(useUi.getState().theme).toBe('light');
    await userEvent.click(screen.getByRole('button', { name: 'Atajos de teclado' }));
    expect(useUi.getState().shortcutsOpen).toBe(true);
  });

  it('en el teléfono con sesión los ajustes van en el menú de la cuenta', async () => {
    useUi.getState().setViewport(390, 664);
    render(<HomeBar />);
    expect(screen.queryByRole('button', { name: 'Tema: Sistema' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cuenta: Ana Pérez' }));
    const menu = within(screen.getByRole('menu', { name: 'Cuenta' }));
    expect(menu.getByRole('menuitem', { name: /^Tema/ })).toBeTruthy();
    expect(menu.getByRole('menuitemcheckbox', { name: /^Animaciones/ })).toBeTruthy();
    expect(menu.getByRole('menuitem', { name: /Switch to English/ })).toBeTruthy();
    expect(menu.getByRole('menuitem', { name: 'Salir' })).toBeTruthy();
  });

  it('en modo archivos no muestra nada de la nube y avisa sin conexión', () => {
    useMode.setState({ mode: 'files' });
    useWorkspace.setState({ online: false });
    render(<HomeBar />);
    expect(screen.queryByRole('button', { name: /^Cuenta/ })).toBeNull();
    expect(screen.getByText('sin conexión')).toBeTruthy();
  });
});
