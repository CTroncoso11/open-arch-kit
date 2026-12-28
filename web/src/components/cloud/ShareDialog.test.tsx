// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShareLink } from '../../api/cloud';
import { useMode } from '../../sync/mode';
import { placesOf, rememberSent, usePlaces } from './connectors/places';
import { closeCloudDialog, openCloudDialog } from './doc-actions';
import { useCloud } from './state';
import { useUi } from '../../store/ui';
import { json, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { ShareDialog } from './ShareDialog';

const copied = vi.hoisted(() => ({ texts: [] as string[] }));

vi.mock('../../export/clipboard', () => ({
  copyText: async (text: string): Promise<void> => {
    copied.texts.push(text);
  },
  copyTextLater: async (text: Promise<string>): Promise<void> => {
    copied.texts.push(await text);
  },
  copyPng: async (): Promise<'image'> => 'image',
}));

setupDom();

const URL_VIEW = 'http://oak.test/#/s/t-new';

function server(initial: ShareLink[]): FetchCall[] {
  let links = [...initial];
  return stubFetch(({ url, method, body }) => {
    if (url === '/api/cloud/docs/d1/links' && method === 'GET') return json(links);
    if (url === '/api/cloud/docs/d1/links' && method === 'POST') {
      links = [...links, { token: 't-new', role: 'view', url: URL_VIEW, expiresAt: '2026-12-20T00:00:00Z' }];
      return json({ token: 't-new', url: URL_VIEW, echo: body }, 201);
    }
    if (url.startsWith('/api/cloud/docs/d1/links/') && method === 'DELETE') return json({});
    return new Response('inesperado', { status: 500 });
  });
}

/** What the browser does with a dialog when Escape is pressed. */
const escape = (dialog: HTMLElement): 'closes' | 'stays' => (fireEvent(dialog, new Event('cancel', { cancelable: true })) ? 'closes' : 'stays');

beforeEach(() => {
  copied.texts = [];
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: { id: 'u1', name: 'Ana', kind: 'google' }, docs: [], listed: false, listError: '', current: undefined, teams: [], space: null });
});

describe('ShareDialog', () => {
  it('opens on the connector that a quick action asks for, also the same one twice', async () => {
    server([]);
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    for (let times = 0; times < 2; times++) {
      act(() => openCloudDialog('share', 'obsidian'));
      expect(await screen.findByRole('region', { name: 'Obsidian' })).toBeTruthy();
      act(closeCloudDialog);
      await userEvent.click(screen.getByRole('radio', { name: 'Con un link' }));
    }
  });

  it('revoking the link of the connectors forgets the page that got the document', async () => {
    server([{ token: 'conn1234', role: 'view', url: URL_VIEW, sites: ['notion'], expiresAt: null, createdAt: '2026-12-17T10:00:00Z' }]);
    rememberSent('u1', 'd1', { id: 'p1', title: 'Guía', icon: null, url: null });
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revocar link para ver, para conectores' }));
    await userEvent.click(screen.getByRole('button', { name: 'Sí, revocar' }));
    await waitFor(() => expect(placesOf(usePlaces.getState().places, 'u1').sent).toEqual({}));
  });

  it('is labelled by its title', async () => {
    server([]);
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    expect(await screen.findByRole('dialog', { name: 'Compartir' })).toBeTruthy();
  });

  it('creates a view link that expires and copies its URL', async () => {
    const calls = server([]);
    const user = userEvent.setup();
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await screen.findByText('Todavía no hay links.');
    expect(screen.getByRole('radio', { name: 'Ver' }).getAttribute('aria-checked')).toBe('true');
    const days = screen.getByLabelText('Expira en (días)');
    expect((days as HTMLInputElement).value).toBe('7');
    expect(days.getAttribute('max')).toBe('365');
    await user.clear(days);
    await user.type(days, '3');
    await user.click(screen.getByRole('button', { name: 'Crear link' }));
    const field = await screen.findByRole('textbox', { name: 'Link creado' });
    expect((field as HTMLTextAreaElement).value).toBe(URL_VIEW);
    await waitFor(() => expect(document.activeElement).toBe(field));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ role: 'view', expiresInDays: 3 });

    await user.click(screen.getByRole('button', { name: 'Copiar' }));
    await waitFor(() => expect(copied.texts).toEqual([URL_VIEW]));
    expect(useUi.getState().toast).toBe('Link copiado');
  });

  it('sends no expiry when the days are empty', async () => {
    const calls = server([]);
    const user = userEvent.setup();
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await user.click(screen.getByRole('radio', { name: 'Editar' }));
    await user.clear(screen.getByLabelText('Expira en (días)'));
    await user.click(screen.getByRole('button', { name: 'Crear link' }));
    await screen.findByRole('textbox', { name: 'Link creado' });
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ role: 'edit' });
  });

  it('lists the links and revokes one only after confirming', async () => {
    const calls = server([{ token: 'abcd1234', role: 'comment', expiresAt: null, createdAt: '2026-12-17T10:00:00Z' }]);
    const user = userEvent.setup();
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    const list = within(await screen.findByRole('region', { name: 'Links activos' }));
    expect(list.getByText(/…1234 · No expira$/)).toBeTruthy();
    await user.click(list.getByRole('button', { name: 'Revocar link para comentar' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(within(list.getByRole('group', { name: 'Confirmar revocación' })).getByRole('button', { name: 'Sí, revocar' }));
    await waitFor(() => expect(screen.getByText('Todavía no hay links.')).toBeTruthy());
    expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/cloud/docs/d1/links/abcd1234')).toBe(true);
    expect(useUi.getState().toast).toBe('Link revocado');
  });

  it('revoking the link just created also clears its field', async () => {
    server([]);
    const user = userEvent.setup();
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await user.click(screen.getByRole('button', { name: 'Crear link' }));
    await screen.findByRole('textbox', { name: 'Link creado' });
    const list = within(screen.getByRole('region', { name: 'Links activos' }));
    await user.click(await list.findByRole('button', { name: 'Revocar link para ver' }));
    await user.click(list.getByRole('button', { name: 'Sí, revocar' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Link creado' })).toBeNull());
  });

  it('closes on Escape', () => {
    server([]);
    const onClose = vi.fn();
    render(<ShareDialog open onClose={onClose} docId="d1" />);
    const dialog = screen.getByRole('dialog', { name: 'Compartir' });
    if (!(dialog instanceof HTMLDialogElement)) throw new Error('Se esperaba un <dialog>');
    dialog.close();
    expect(onClose).toHaveBeenCalled();
  });

  it('says why the links could not be listed instead of claiming there are none', async () => {
    stubFetch(() => json({ message: 'Solo el dueño del documento puede hacer esto.' }, 403));
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    expect(await screen.findByText(/No se pudieron cargar los links: Solo el dueño/)).toBeTruthy();
    expect(screen.queryByText('Todavía no hay links.')).toBeNull();
  });

  it('shows the two tabs in the cloud and none in local mode', async () => {
    stubFetch(() => json([]));
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    expect(await screen.findByRole('radiogroup', { name: 'Forma de compartir' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Con un link' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Conectores' })).toBeTruthy();

    useMode.setState({ mode: 'local' });
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    expect(screen.queryByRole('radiogroup', { name: 'Forma de compartir' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Conectores' })).toBeNull();
  });

  it('opens again on the tab that was used last', async () => {
    server([]);
    const user = userEvent.setup();
    const { rerender } = render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await user.click(screen.getByRole('radio', { name: 'Conectores' }));
    rerender(<ShareDialog open={false} onClose={() => undefined} docId="d1" />);
    rerender(<ShareDialog open onClose={() => undefined} docId="d1" />);
    expect(screen.getByRole('radio', { name: 'Conectores' }).getAttribute('aria-checked')).toBe('true');
    expect(await screen.findByRole('navigation', { name: 'Sitios' })).toBeTruthy();
  });

  it('closes the question on the first Escape and the dialog on the second', async () => {
    server([{ token: 'abcd1234', role: 'comment', expiresAt: null }]);
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<ShareDialog open onClose={onClose} docId="d1" />);
    const list = within(await screen.findByRole('region', { name: 'Links activos' }));
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    await user.click(await list.findByRole('button', { name: 'Revocar link para comentar' }));
    expect(scroll.mock.contexts).toContain(list.getByRole('group', { name: 'Confirmar revocación' }));
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    const dialog = screen.getByRole('dialog', { name: 'Compartir' });
    expect(escape(dialog)).toBe('stays');
    expect(list.queryByRole('group', { name: 'Confirmar revocación' })).toBeNull();
    expect(document.activeElement).toBe(list.getByRole('button', { name: 'Revocar link para comentar' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(escape(dialog)).toBe('closes');
  });

  it('names the connector link, says where it was copied and copies its address', async () => {
    const url = 'http://oak.test/e/conn1234';
    server([{ token: 'conn1234', role: 'view', url, sites: ['notion', 'slack'], expiresAt: null, createdAt: '2026-12-17T10:00:00Z' }]);
    const user = userEvent.setup();
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    const list = within(await screen.findByRole('region', { name: 'Links activos' }));
    expect(await list.findByText('Ver, para conectores')).toBeTruthy();
    expect(list.getByText(/Lo llevaste a: Notion, Slack/)).toBeTruthy();
    await user.click(list.getByRole('button', { name: 'Copiar link para ver, para conectores' }));
    await waitFor(() => expect(copied.texts).toEqual([url]));
    await user.click(list.getByRole('button', { name: 'Revocar link para ver, para conectores' }));
    expect(list.getByText('Dejará de verse en todos los sitios donde lo pegaste. Las imágenes que ya pegaste se quedan.')).toBeTruthy();
  });

  it('closes on Escape while a link is being copied', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => (input.endsWith('/connector-link') ? new Promise<Response>(() => undefined) : json([]))));
    const user = userEvent.setup();
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await user.click(screen.getByRole('radio', { name: 'Conectores' }));
    await user.click(screen.getByRole('button', { name: 'Copiar link' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Copiando…' }));
    expect(escape(screen.getByRole('dialog', { name: 'Compartir' }))).toBe('closes');
  });

  it('shows the notices of the app in its head, because they stay behind the dialog', async () => {
    server([]);
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await screen.findByText('Todavía no hay links.');
    act(() => useUi.getState().notify('No se pudo copiar', 'bad'));
    expect(within(screen.getByRole('dialog', { name: 'Compartir' })).getByRole('status').textContent).toBe('No se pudo copiar');
  });

  it('says why a link was not revoked, and keeps the focus in the list', async () => {
    const link: ShareLink = { token: 'abcd1234', role: 'comment', expiresAt: null };
    let refuses = true;
    stubFetch(({ method }) => (method !== 'DELETE' ? json([link]) : refuses ? json({ message: 'Sin conexión con la base.' }, 500) : json({})));
    const user = userEvent.setup();
    render(<ShareDialog open onClose={() => undefined} docId="d1" />);
    await user.click(await screen.findByRole('button', { name: 'Revocar link para comentar' }));
    await user.click(screen.getByRole('button', { name: 'Sí, revocar' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Sin conexión con la base.');
    refuses = false;
    await user.click(screen.getByRole('button', { name: 'Sí, revocar' }));
    await screen.findByText('Todavía no hay links.');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Links activos' }));
  });
});
