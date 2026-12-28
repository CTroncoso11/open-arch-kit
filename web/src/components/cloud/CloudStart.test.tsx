// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cloud, type CloudDoc } from '../../api/cloud';
import { panelDataUrl, resetPanelDataCache } from '../../api/client';
import { json, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { resetTemplateCache } from '../shell/start/templates';
import { useMode } from '../../sync/mode';
import { CloudFiles, CloudStart } from './CloudStart';
import { expiryLabel, LIST_POLL_MS, useCloud } from './state';

setupDom();

const NOW = Date.parse('2026-12-17T12:00:00Z');
const DAY = 86_400_000;

const DOCS: CloudDoc[] = [
  { id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: new Date(NOW + 3 * DAY).toISOString(), role: 'owner' },
  { id: 'd2', title: 'Plan', format: 'oak', kind: 'gantt', updatedAt: '2026-12-16T10:00:00Z', expiresAt: null, role: 'view' },
];

function server(): FetchCall[] {
  return stubFetch(({ url, method }) => {
    if (url === '/api/cloud/docs' && method === 'GET') return json(DOCS);
    if (url === '/api/cloud/docs/d1' && method === 'PATCH') return json({});
    if (url === '/api/cloud/docs/d1' && method === 'DELETE') return json({});
    if (url === panelDataUrl('templates/es.json')) return json([]);
    if (url === panelDataUrl('vocab/es.json')) return json({ tech: [], icons: [], enums: {} });
    return new Response('inesperado', { status: 500 });
  });
}

beforeEach(() => {
  resetPanelDataCache();
  resetTemplateCache();
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  useCloud.setState({ user: { id: 'u1', name: 'Ana', kind: 'guest' }, docs: [], listed: false, listError: '', current: undefined });
});

afterEach(() => vi.restoreAllMocks());

describe('CloudStart', () => {
  it('lists the documents with their role and the expiry of guest documents', async () => {
    server();
    render(<CloudStart />);
    const list = within(await screen.findByRole('list', { name: 'Documentos' }));
    const links = list.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['#/d/d1', '#/d/d2']);
    expect(links[0]?.textContent).toContain('Expira en 3 días');
    expect(links[0]?.textContent).toContain('Dueño');
    expect(links[1]?.textContent).not.toContain('Expira');
    expect(links[1]?.textContent).toContain('Lectura');
  });

  it('lets only the owner delete and only editors rename', async () => {
    server();
    render(<CloudStart />);
    await screen.findByRole('list', { name: 'Documentos' });
    expect(screen.getByRole('button', { name: 'Borrar Pedidos' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Renombrar Pedidos' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Borrar Plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Renombrar Plan' })).toBeNull();
  });

  it('renames a document inline', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<CloudStart />);
    await user.click(await screen.findByRole('button', { name: 'Renombrar Pedidos' }));
    const input = screen.getByRole('textbox', { name: 'Nuevo nombre para Pedidos' });
    await user.clear(input);
    await user.type(input, 'Pedidos 2{Enter}');
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({ url: '/api/cloud/docs/d1', method: 'PATCH', body: { title: 'Pedidos 2' } });
  });

  it('deletes only after confirming in the panel\'s own dialog', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<CloudStart />);
    await user.click(await screen.findByRole('button', { name: 'Borrar Pedidos' }));
    const dialog = within(screen.getByRole('dialog', { name: '¿Borrar «Pedidos»?' }));
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Borrar Pedidos' }));
    await user.click(within(screen.getByRole('dialog', { name: '¿Borrar «Pedidos»?' })).getByRole('button', { name: 'Borrar' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/cloud/docs/d1')).toBe(true));
  });

  it('shows the server error when the list fails', async () => {
    stubFetch(({ url }) => (url === '/api/cloud/docs' ? json({ message: 'Sesión vencida' }, 500) : notFound()));
    render(<CloudStart />);
    expect(await screen.findByText(/No se pudieron cargar los diagramas: Sesión vencida/)).toBeTruthy();
  });
});

describe('list refresh', () => {
  it('a failed refresh is shown above the list it could not update', async () => {
    useCloud.setState({ docs: DOCS, listed: true });
    stubFetch(({ url }) => (url === '/api/cloud/docs' ? json({ message: 'Servidor caído' }, 502) : notFound()));
    render(<CloudStart />);
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron cargar los diagramas: Servidor caído');
    expect(screen.getByRole('list', { name: 'Documentos' })).toBeTruthy();
  });

  it('a session the server forgot ends it: back to the login, nothing of the old list kept', async () => {
    useCloud.setState({ docs: DOCS, listed: true });
    stubFetch(({ url }) => (url === '/api/cloud/docs' ? json({ message: 'Sin sesión' }, 401) : notFound()));
    render(<CloudStart />);
    await waitFor(() => expect(useCloud.getState().user).toBeNull());
    expect(useCloud.getState().docs).toEqual([]);
  });

  it('on a local server every editor may delete, as the server allows', async () => {
    useMode.setState({ mode: 'local' });
    stubFetch(({ url }) => (url === '/api/cloud/docs' ? json([{ ...DOCS[0], role: 'edit' }]) : notFound()));
    render(<CloudStart />);
    expect(await screen.findByRole('button', { name: 'Borrar Pedidos' })).toBeTruthy();
    act(() => useMode.setState({ mode: 'cloud' }));
    expect(screen.queryByRole('button', { name: 'Borrar Pedidos' })).toBeNull();
    useMode.setState({ mode: undefined });
  });
});

describe('live lists', () => {
  it('lists again as soon as the server announces a change, without waiting for the poll, with one stream for every list', async () => {
    let announce: (() => void) | undefined;
    const stop = vi.fn();
    const watch = vi.spyOn(cloud, 'watchDocs').mockImplementation((onChange) => {
      announce = onChange;
      return stop;
    });
    let docs = DOCS.slice(0, 1);
    stubFetch(({ url }) => (url === '/api/cloud/docs' ? json(docs) : notFound()));
    const { unmount } = render(
      <>
        <CloudStart />
        <CloudFiles />
      </>,
    );
    const hrefs = (): (string | null)[] => screen.getAllByRole('list', { name: 'Documentos' }).flatMap((l) => within(l).getAllByRole('link').map((a) => a.getAttribute('href')));
    await waitFor(() => expect(hrefs()).toEqual(['#/d/d1', '#/d/d1']));
    docs = DOCS;
    act(() => announce?.());
    await waitFor(() => expect(hrefs()).toEqual(['#/d/d1', '#/d/d2', '#/d/d1', '#/d/d2']));
    expect(watch).toHaveBeenCalledTimes(1);
    unmount();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe('CloudFiles', () => {
  it('filters the documents by title', async () => {
    server();
    const user = userEvent.setup();
    render(<CloudFiles />);
    await screen.findByRole('list', { name: 'Documentos' });
    await user.type(screen.getByRole('searchbox', { name: 'Filtrar diagramas' }), 'plan');
    expect(screen.getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['#/d/d2']);
  });
});

describe('expiryLabel', () => {
  it('asks for the list again while it is visible, on focus and every while, so documents others add show up', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const calls = server();
      const { unmount } = render(<CloudStart />);
      await screen.findByRole('list', { name: 'Documentos' });
      const lists = (): number => calls.filter((c) => c.url === '/api/cloud/docs' && c.method === 'GET').length;
      expect(lists()).toBe(1);
      vi.advanceTimersByTime(LIST_POLL_MS);
      await waitFor(() => expect(lists()).toBe(2));
      window.dispatchEvent(new Event('focus'));
      await waitFor(() => expect(lists()).toBe(3));
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      vi.advanceTimersByTime(LIST_POLL_MS);
      document.dispatchEvent(new Event('visibilitychange'));
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await waitFor(() => expect(lists()).toBe(4));
      unmount();
      vi.advanceTimersByTime(LIST_POLL_MS);
      window.dispatchEvent(new Event('focus'));
      expect(lists()).toBe(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts whole days and says today on the last one', () => {
    expect(expiryLabel(new Date(NOW + DAY).toISOString(), NOW)).toBe('Expira en 1 día');
    expect(expiryLabel(new Date(NOW + 6.2 * DAY).toISOString(), NOW)).toBe('Expira en 7 días');
    expect(expiryLabel(new Date(NOW - DAY).toISOString(), NOW)).toBe('Expira hoy');
  });
});
