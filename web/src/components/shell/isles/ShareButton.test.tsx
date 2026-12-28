// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudDoc, Connection, SendTarget, UserKind } from '../../../api/cloud';
import { usePopups } from '../../../store/popup';
import { useUi } from '../../../store/ui';
import { useDoc } from '../../../store/doc';
import { useMode } from '../../../sync/mode';
import { IDLE_SYNC, useSync } from '../../../sync/status';
import { json, setupDom, stubFetch } from '../../../test/setup-dom';
import { forgetPlaces, forgetSent, placesOf, rememberNotion, rememberPlace, rememberSent, usePlaces } from '../../cloud/connectors/places';
import { useCloudDialog } from '../../cloud/doc-actions';
import { logout, useCloud } from '../../cloud/state';
import { ActionsProvider } from '../actions/catalog';
import { ShareButton } from './ShareButton';

const fx = vi.hoisted(() => ({
  copyText: vi.fn<(text: string) => Promise<void>>(),
  copyTextLater: vi.fn<(text: Promise<string>) => Promise<void>>(),
  newNoteUrl: vi.fn<(title: string) => string>(),
}));

vi.mock('../../../export/clipboard', async (original) => ({ ...(await original<typeof import('../../../export/clipboard')>()), copyText: fx.copyText, copyTextLater: fx.copyTextLater }));

/** jsdom goes nowhere but to another hash of the page. */
vi.mock('../../cloud/connectors/obsidian', async (original) => ({ ...(await original<typeof import('../../cloud/connectors/obsidian')>()), newNoteUrl: fx.newNoteUrl }));

setupDom();

const DOC: CloudDoc = { id: 'd1', title: 'Pedidos', format: 'oak', kind: 'flow', updatedAt: '2026-12-28T10:00:00Z', expiresAt: null, role: 'owner' };
const PAGE: SendTarget = { id: 'p1', title: 'Arquitectura', icon: null, url: 'https://notion.test/p1' };
const LINK = { token: 't1', url: 'http://oak.test/e/t1', sites: ['notion'] };
const LOST = 409;
const user = userEvent.setup();
/** Each person is asked once for their Notion since the page loaded. */
let person = 0;
let id = '';

function enter(kind: UserKind = 'google'): void {
  id = `u${++person}`;
  useCloud.setState({ user: { id, name: 'Ana', kind }, current: DOC });
}

function server({ connections = [], send = () => json(LINK) }: { connections?: Connection[]; send?: () => Response } = {}) {
  return stubFetch(({ url, method }) => {
    if (url.endsWith('/connections')) return json(connections);
    if (url.endsWith('/docs/d1/send') && method === 'POST') return send();
    if (url.endsWith('/connector-link')) return json(LINK);
    return json({});
  });
}

const show = () =>
  render(
    <ActionsProvider>
      <ShareButton named />
    </ActionsProvider>,
  );
const arrow = () => screen.queryByRole('button', { name: 'Envío rápido' });
const openMenu = async (): Promise<string[]> => {
  await user.click(screen.getByRole('button', { name: 'Envío rápido' }));
  await screen.findByRole('menu', { name: 'Envío rápido' });
  return screen.getAllByRole('menuitem').map((row) => row.textContent ?? '');
};
const row = (name: RegExp) => screen.getByRole('menuitem', { name });

beforeEach(() => {
  forgetPlaces();
  usePlaces.setState({ sending: false });
  fx.copyText.mockReset().mockResolvedValue(undefined);
  fx.copyTextLater.mockReset().mockImplementation(async (text) => void (await text));
  fx.newNoteUrl.mockReset().mockReturnValue('#nota');
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useSync.setState({ ...IDLE_SYNC, docId: 'd1', role: 'owner', status: 'online', synced: true });
  useCloudDialog.setState({ open: undefined, site: undefined });
  usePopups.getState().show(undefined);
  useUi.setState({ toast: undefined, toastAction: undefined });
  useDoc.setState({ file: 'd1.oak', text: 'a "Tienda"\n' });
  enter();
});

describe('the quick actions of «Compartir»', () => {
  it('has no menu until the person uses a place', async () => {
    const calls = server();
    show();
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(arrow()).toBeNull();
    act(() => rememberPlace(id, 'obsidian'));
    expect(arrow()).not.toBeNull();
    expect(await openMenu()).toEqual(['Enviar a ObsidianEn una nota nueva', 'Más sitios…']);
  });

  it('knows the Notion that was connected in another browser, and asks once', async () => {
    const calls = server({ connections: [{ provider: 'notion', connected: true, workspace: 'Roble' }] });
    const { unmount } = show();
    await waitFor(() => expect(arrow()).not.toBeNull());
    unmount();
    show();
    expect(calls).toHaveLength(1);
    await openMenu();
    await user.click(row(/Enviar a Notion/));
    expect(useCloudDialog.getState()).toMatchObject({ open: 'share', site: 'notion' });
  });

  it('sends to the last page in one click, then opens that page and does not send twice', async () => {
    const calls = server();
    rememberSent(id, 'other', PAGE);
    show();
    expect(await openMenu()).toEqual(['Enviar a NotionSe agrega al final de «Arquitectura».', 'Más sitios…']);
    expect(screen.getByRole('menu').textContent).toContain('Cualquiera con el link podrá verlo.');
    await user.click(row(/Enviar a Notion/));
    await waitFor(() => expect(useUi.getState().toast).toBe('Listo. Está al final de «Arquitectura».'));
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([{ provider: 'notion', target: 'p1' }]);

    const opened = vi.spyOn(window, 'open').mockReturnValue(null);
    expect(await openMenu()).toEqual(['Abrir en NotionYa está en «Arquitectura»', 'Más sitios…']);
    await user.click(row(/Abrir en Notion/));
    expect(opened).toHaveBeenCalledWith(PAGE.url, '_blank', 'noopener,noreferrer');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    act(() => forgetSent(id, 'd1'));
    expect((await openMenu())[0]).toContain('Enviar a Notion');
  });

  it('says that Notion took the permission away and stops offering to send', async () => {
    server({ send: () => json({ error: 'Conecta otra vez' }, LOST) });
    rememberSent(id, 'other', PAGE);
    show();
    await openMenu();
    await user.click(row(/Enviar a Notion/));
    await waitFor(() => expect(useUi.getState().toastTone).toBe('bad'));
    expect(placesOf(usePlaces.getState().places, id).notion).toBe(false);
    act(() => useUi.getState().toastAction?.run());
    expect(useCloudDialog.getState()).toMatchObject({ open: 'share', site: 'notion' });
  });

  it('opens a note in Obsidian; a refused copy shows the way by hand', async () => {
    server();
    rememberPlace(id, 'obsidian');
    show();
    await openMenu();
    await user.click(row(/Enviar a Obsidian/));
    await waitFor(() => expect(location.hash).toBe('#nota'));
    expect(fx.copyText).toHaveBeenCalledWith('```oak\na "Tienda"\n```\n');
    fx.copyText.mockRejectedValue(new Error('no'));
    await openMenu();
    await user.click(row(/Enviar a Obsidian/));
    await waitFor(() => expect(useUi.getState().toast).toBe('El navegador no dejó copiar.'));
  });

  it('copies the link for the places that take it, the last one used first', async () => {
    server();
    rememberPlace(id, 'web');
    rememberPlace(id, 'slack');
    show();
    expect(await openMenu()).toEqual(['Copiar linkPara Slack', 'Copiar HTMLPara otra web', 'Más sitios…']);
    await user.click(row(/Slack/));
    await waitFor(() => expect(useUi.getState().toast).toBe('Copiado. Pégalo en Slack.'));
  });

  it('gives a guest only what works without an account', async () => {
    const calls = server();
    enter('guest');
    rememberPlace(id, 'slack');
    rememberNotion(id, true);
    show();
    expect(arrow()).toBeNull();
    act(() => rememberPlace(id, 'obsidian'));
    expect(await openMenu()).toEqual(['Enviar a ObsidianEn una nota nueva', 'Más sitios…']);
    expect(calls).toHaveLength(0);
  });

  it('does not show the places of one person to another, nor after leaving', async () => {
    server();
    rememberPlace(id, 'obsidian');
    const first = id;
    enter();
    show();
    expect(arrow()).toBeNull();
    expect(placesOf(usePlaces.getState().places, first).used).toEqual(['obsidian']);
    await act(() => logout());
    expect(localStorage.getItem('oak-places')).toBeNull();
  });

  it('is off without a connection', () => {
    server();
    rememberPlace(id, 'obsidian');
    useSync.setState({ status: 'offline' });
    show();
    expect(arrow()).toHaveProperty('disabled', true);
  });
});
