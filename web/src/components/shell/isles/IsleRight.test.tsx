// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CloudDoc, DocRole } from '../../../api/cloud';
import { useAssist } from '../../../store/assist';
import { usePopups } from '../../../store/popup';
import { useUi } from '../../../store/ui';
import { useWorkspace } from '../../../store/workspace';
import { useMode } from '../../../sync/mode';
import { IDLE_SYNC, useSync } from '../../../sync/status';
import { json, liveFile, setupDom, stubFetch } from '../../../test/setup-dom';
import { CloudDialogs } from '../../cloud/CloudBar';
import { useCloudDialog } from '../../cloud/doc-actions';
import { useCloud } from '../../cloud/state';
import { ActionsProvider } from '../actions/catalog';
import { IsleRight } from './IsleRight';

setupDom();

const doc = (role: DocRole): CloudDoc => ({ id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: null, role });

beforeEach(() => {
  useMode.setState({ mode: 'local', google: false, guestDays: 7 });
  useCloud.setState({ user: { id: 'u1', name: 'Ana Pérez', kind: 'local' }, current: doc('owner') });
  useSync.setState({ ...IDLE_SYNC, docId: 'd1', role: 'owner', status: 'online', synced: true });
  useCloudDialog.setState({ open: undefined });
  usePopups.getState().show(undefined);
});

const renderIsle = () =>
  render(
    <>
      <ActionsProvider>
        <IsleRight />
      </ActionsProvider>
      <CloudDialogs />
    </>,
  );

describe('IsleRight', () => {
  it('no muestra el chip de nombre del modo archivos: la cuenta es una sola', () => {
    renderIsle();
    expect(screen.queryByRole('button', { name: /^Tu nombre/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cuenta: Ana Pérez' })).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('abre el diálogo de compartir', async () => {
    stubFetch(() => json([]));
    renderIsle();
    await userEvent.click(screen.getByRole('button', { name: 'Compartir' }));
    expect((await screen.findByRole('dialog', { name: 'Compartir' })).hasAttribute('open')).toBe(true);
  });

  it('en el teléfono deja reproducir y Compartir, que se apaga sin conexión y no sale para quien solo mira', async () => {
    useUi.getState().setViewport(390, 664);
    stubFetch(() => json([]));
    renderIsle();
    expect(screen.getByRole('button', { name: 'Reproducir' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Cuenta/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Asistente IA' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Compartir' }));
    expect((await screen.findByRole('dialog', { name: 'Compartir' })).hasAttribute('open')).toBe(true);
    act(() => useCloudDialog.setState({ open: undefined }));
    act(() => useSync.setState({ status: 'offline' }));
    const share = screen.getByRole('button', { name: 'Compartir' });
    expect(share).toHaveProperty('disabled', true);
    expect(share.getAttribute('title')).toBe('Necesita conexión con el servidor');
    act(() => useSync.setState({ status: 'online', role: 'view', access: 'view' }));
    expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull();
  });

  it('abre y cierra el asistente', async () => {
    renderIsle();
    const button = screen.getByRole('button', { name: 'Asistente IA' });
    await userEvent.click(button);
    expect(useAssist.getState().open).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(button);
    expect(useAssist.getState().open).toBe(false);
  });

  it.each([
    ['view', 'Solo lectura'],
    ['comment', 'Solo comentarios'],
  ] as const)('marca el rol %s como «%s» y oculta Compartir', async (role, label) => {
    useSync.setState({ role, access: role });
    renderIsle();
    expect(screen.getByRole('note').textContent).toBe(label);
    expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cuenta: Ana Pérez' }));
    expect(screen.getByRole('menu', { name: 'Cuenta' }).textContent).toContain(`${label.toLowerCase()} en este diagrama`);
  });

  it('el menú de la cuenta dice quién eres y cierra la sesión con Salir', async () => {
    const calls = stubFetch(() => json({}));
    const user = userEvent.setup();
    renderIsle();
    const account = screen.getByRole('button', { name: 'Cuenta: Ana Pérez' });
    await user.click(account);
    const menu = screen.getByRole('menu', { name: 'Cuenta' });
    expect(menu.textContent).toContain('Local');
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent)).toEqual(['Conectar IA', 'Tokens', 'Salir']);
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(account);
    await user.click(account);
    await user.click(screen.getByRole('menuitem', { name: 'Salir' }));
    await waitFor(() => expect(useCloud.getState().user).toBeNull());
    expect(calls.map((c) => c.url)).toEqual(['/api/cloud/auth/logout']);
  });

  it('en modo archivos no muestra nada de la nube y avisa sin conexión', () => {
    useMode.setState({ mode: 'files' });
    useCloud.setState({ current: undefined });
    useWorkspace.setState({ files: [liveFile('a.oak', 'flow', 'oak')], current: 'a.oak', online: false });
    renderIsle();
    expect(screen.queryByRole('button', { name: 'Compartir' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Cuenta/ })).toBeNull();
    expect(screen.getByRole('button', { name: /^Tu nombre/ })).toBeTruthy();
    expect(screen.getByText('sin conexión')).toBeTruthy();
  });
});
