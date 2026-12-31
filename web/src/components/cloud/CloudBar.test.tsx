// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudDoc, DocRole } from '../../api/cloud';
import { useDoc } from '../../store/doc';
import { useMode } from '../../sync/mode';
import { IDLE_SYNC, useSync } from '../../sync/status';
import { json, setupDom, stubFetch } from '../../test/setup-dom';
import { usePopups } from '../../store/popup';
import { ActionsProvider } from '../shell/actions/catalog';
import { IsleLeft } from '../shell/isles/IsleLeft';
import { IsleRight } from '../shell/isles/IsleRight';
import { CloudDialogs } from './CloudBar';
import { useCloudDialog } from './doc-actions';
import { useCloud } from './state';

setupDom();

const doc = (role: DocRole): CloudDoc => ({ id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: '2026-12-20T10:00:00Z', role });

function Bar() {
  return (
    <>
      <ActionsProvider>
        <IsleLeft />
        <IsleRight />
      </ActionsProvider>
      <CloudDialogs />
    </>
  );
}

beforeEach(() => {
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: { id: 'u1', name: 'Invitado 77', kind: 'guest' }, docs: [doc('owner')], listed: true, listError: '', current: doc('owner') });
  useSync.setState({ ...IDLE_SYNC, docId: 'd1', role: 'owner', status: 'online', synced: true });
  useCloudDialog.setState({ open: undefined });
  usePopups.getState().show(undefined);
});

describe('Compartir', () => {
  it.each([
    ['cloud', 'owner', true],
    ['cloud', 'edit', false],
    ['local', 'edit', true],
    ['local', 'comment', false],
  ] as const)('in %s mode the %s role sees it: %s', (mode, role, shown) => {
    useMode.setState({ mode });
    useSync.setState({ role });
    render(<Bar />);
    expect(screen.queryByRole('button', { name: 'Compartir' }) !== null).toBe(shown);
  });
});

describe('Salir as a guest', () => {
  it('asks first, says what is lost, and only the dialog button logs out', async () => {
    const calls = stubFetch(({ url }) => (url === '/api/cloud/docs' ? json([doc('owner')]) : json({})));
    const user = userEvent.setup();
    render(<Bar />);
    await user.click(screen.getByRole('button', { name: 'Cuenta: Invitado 77' }));
    await user.click(screen.getByRole('menuitem', { name: 'Salir' }));
    const dialog = within(await screen.findByRole('dialog', { name: '¿Salir de la sesión de invitado?' }));
    expect(dialog.getByText(/pierdes el acceso a tu diagrama de invitado/)).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Descargar copia (.json)' })).toBeTruthy();
    expect(dialog.queryByRole('link', { name: 'Descargar copia (.json)' })).toBeNull();
    expect(dialog.getByRole('button', { name: 'Entrar con Google' })).toBeTruthy();
    expect(calls.some((c) => c.url === '/api/cloud/auth/logout')).toBe(false);

    await user.click(dialog.getByRole('button', { name: 'Cancelar' }));
    expect(useCloud.getState().user).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Cuenta: Invitado 77' }));
    await user.click(screen.getByRole('menuitem', { name: 'Salir' }));
    await user.click(within(await screen.findByRole('dialog', { name: '¿Salir de la sesión de invitado?' })).getByRole('button', { name: 'Salir' }));
    await waitFor(() => expect(useCloud.getState().user).toBeNull());
    expect(calls.some((c) => c.url === '/api/cloud/auth/logout')).toBe(true);
  });

  it('downloads the open document as JSON from the logout dialog without calling the server', async () => {
    const calls = stubFetch(({ url }) => (url === '/api/cloud/docs' ? json([doc('owner')]) : json({})));
    const content = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };
    useDoc.setState({ file: 'd1.json', text: JSON.stringify(content) });
    const blobs: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:oak'; }) });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(<Bar />);
    await user.click(screen.getByRole('button', { name: 'Cuenta: Invitado 77' }));
    await user.click(screen.getByRole('menuitem', { name: 'Salir' }));
    const dialog = within(await screen.findByRole('dialog', { name: '¿Salir de la sesión de invitado?' }));
    await user.click(dialog.getByRole('button', { name: 'Descargar copia (.json)' }));
    await waitFor(() => expect(click.mock.contexts).toHaveLength(1));
    const link = click.mock.contexts[0];
    if (!(link instanceof HTMLAnchorElement)) throw new Error('missing download link');
    expect(link.download).toBe('pedidos.json');
    expect(await blobs[0]?.text()).toBe(`${JSON.stringify(content, null, 2)}\n`);
    expect(calls.some((c) => c.url.includes('/export'))).toBe(false);
  });
});

describe('changing document', () => {
  const other: CloudDoc = { ...doc('owner'), id: 'd2', title: 'Envíos' };

  it.each([
    ['Compartir', 'share'],
    ['Versiones', 'versions'],
  ] as const)('%s closes when another document opens (a link, back/forward)', async (label, open) => {
    stubFetch(() => json([]));
    const user = userEvent.setup();
    render(<Bar />);
    if (open === 'versions') await user.click(screen.getByRole('button', { name: 'Menú de Oak' }));
    await user.click(screen.getByRole(open === 'versions' ? 'menuitem' : 'button', { name: label }));
    expect(useCloudDialog.getState().open).toBe(open);

    act(() => useCloud.setState({ current: undefined }));
    act(() => useCloud.setState({ current: other }));
    expect(useCloudDialog.getState().open).toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Tokens closes too, even when the bar was not mounted while the document changed', () => {
    stubFetch(() => json([]));
    const { unmount } = render(<Bar />);
    act(() => useCloudDialog.setState({ open: 'tokens' }));
    unmount();
    useCloud.setState({ current: other });
    render(<Bar />);
    expect(useCloudDialog.getState().open).toBeUndefined();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays open when the same document only changes its title or role', () => {
    stubFetch(() => json([]));
    useCloudDialog.setState({ open: 'share' });
    useCloud.getState().retitle('d1', 'Pedidos 2');
    useCloud.getState().setRole('d1', 'edit');
    expect(useCloudDialog.getState().open).toBe('share');
  });
});
