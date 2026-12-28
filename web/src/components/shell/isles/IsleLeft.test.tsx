// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CloudDoc, DocRole } from '../../../api/cloud';
import { usePopups } from '../../../store/popup';
import { useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { IDLE_SYNC, useSync } from '../../../sync/status';
import { liveFile, setupDom } from '../../../test/setup-dom';
import { useCloud } from '../../cloud/state';
import { ActionsProvider } from '../actions/catalog';
import { IsleLeft } from './IsleLeft';

setupDom();

const doc = (role: DocRole): CloudDoc => ({ id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role });

beforeEach(() => {
  useMode.setState({ mode: 'local', google: false, guestDays: 7 });
  useCloud.setState({ user: { id: 'u1', name: 'Ana Pérez', kind: 'local' }, current: doc('owner') });
  useSync.setState({ ...IDLE_SYNC, docId: 'd1', role: 'owner', status: 'online', synced: true });
  usePopups.getState().show(undefined);
});

const renderIsle = () => render(<ActionsProvider><IsleLeft /></ActionsProvider>);

const openMenu = async () => {
  const user = userEvent.setup();
  renderIsle();
  await user.click(screen.getByRole('button', { name: 'Menú de Oak' }));
  return { user, menu: screen.getByRole('menu', { name: 'Menú de Oak' }) };
};

const rows = (menu: HTMLElement): string[] => [...menu.querySelectorAll('[role^="menuitem"] > span:first-of-type')].map((s) => s.textContent ?? '');

describe('IsleLeft', () => {
  it('el nombre abre el panel de archivos', async () => {
    const user = userEvent.setup();
    renderIsle();
    const name = screen.getByRole('button', { name: 'Pedidos' });
    expect(name.getAttribute('aria-haspopup')).toBe('dialog');
    expect(name.getAttribute('data-tip-keys')).toBe('Ctrl O');
    await user.click(name);
    expect(useUi.getState().filesOpen).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Guardado');
  });

  it('en modo archivos solo nombra el diagrama: sin marca, ruta, recuento ni hora', () => {
    useMode.setState({ mode: 'files' });
    useCloud.setState({ current: undefined });
    useWorkspace.setState({ dir: 'D:/trabajo', files: [liveFile('sub/pedidos.oak', 'flow', 'oak')], current: 'sub/pedidos.oak', online: true });
    renderIsle();
    expect(screen.getByRole('button', { name: 'pedidos' })).toBeTruthy();
    expect(screen.getByRole('toolbar', { name: 'Archivo' }).textContent).not.toMatch(/open-arch-kit|trabajo|\.oak|nodo|actualizado|conectado/);
  });

  it('el menú de Oak lista lo del archivo, la vista y los ajustes, con el foco en buscar', async () => {
    const { user, menu } = await openMenu();
    expect(rows(menu)).toEqual(['Buscar una acción', 'Exportar', 'Versiones', 'Auto-ordenar', 'Ver como página', 'Tema', 'Animaciones de la interfaz', 'Switch to English', 'Atajos de teclado']);
    expect(document.activeElement?.textContent).toContain('Buscar una acción');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Menú de Oak' }));
  });

  it('en modo archivos el menú tiene guardar, guardado automático y abrir en otra pestaña', async () => {
    useMode.setState({ mode: 'files' });
    useCloud.setState({ current: undefined });
    useWorkspace.setState({ files: [liveFile('a.oak', 'flow', 'oak')], current: 'a.oak', online: true });
    const { menu } = await openMenu();
    expect(rows(menu)).toEqual(expect.arrayContaining(['Guardar ahora', 'Guardado automático', 'Abrir en otra pestaña']));
    expect(rows(menu)).not.toContain('Versiones');
  });

  it('sin archivo abierto Exportar está apagado', async () => {
    const { menu } = await openMenu();
    expect(within(menu).getByRole('menuitem', { name: 'Exportar' })).toHaveProperty('disabled', true);
  });

  it('sin conexión desactiva Versiones y dice por qué', async () => {
    useSync.setState({ status: 'offline', synced: false });
    const { menu } = await openMenu();
    const versions = within(menu).getByRole('menuitem', { name: 'Versiones' });
    expect(versions).toHaveProperty('disabled', true);
    expect(versions.getAttribute('title')).toBe('Necesita conexión con el servidor');
  });

  it('buscar abre la búsqueda', async () => {
    const { user, menu } = await openMenu();
    await user.click(within(menu).getByRole('menuitem', { name: /Buscar una acción/ }));
    expect(usePopups.getState().open).toBe('search');
  });

  it('en el teléfono suma buscar, zoom y la cuenta con quién eres', async () => {
    useUi.getState().setViewport(390, 664);
    useSync.setState({ role: 'view', access: 'view' });
    const { menu } = await openMenu();
    expect(rows(menu).slice(-6)).toEqual(['Buscar en el diagrama', 'Acercar', 'Alejar', 'Conectar IA', 'Tokens', 'Salir']);
    expect(menu.textContent).toContain('Ana Pérez');
    expect(menu.textContent).toContain('solo lectura en este diagrama');
  });
});
