// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import type { PackageSummary, PackageVersion, ReviewRow } from '../../api/packages';
import { useUi } from '../../store/ui';
import { useCloud } from '../cloud/state';
import { json, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { PackagesExplore } from './Explore';
import { writePack } from 'oak-format/engine/model/four/pack.js';
import { resetPackageCopyCache } from './preview-cache';

const preview = vi.hoisted(() => vi.fn<(copy: PackageCopy, name: string, animated: boolean, signal?: AbortSignal) => Promise<string>>());
vi.mock('./preview-render', () => ({ renderPackagePreview: preview }));

setupDom();

const ANA = { id: 'u1', name: 'Ana', kind: 'google' as const };
const GUEST = { id: 'u2', name: 'Invitado 1', kind: 'guest' as const };

const summaryOf = (overrides: Partial<PackageSummary> = {}): PackageSummary => ({
  owner: 'oak',
  name: 'one',
  title: 'Brand',
  description: 'A look',
  author: 'Oak',
  license: 'CC0-1.0',
  level: 'public',
  kinds: ['styles'],
  version: 2,
  likes: 3,
  uses: 4,
  liked: false,
  favourite: false,
  mine: false,
  official: true,
  available: true,
  updatedAt: '2026-12-28T10:00:00Z',
  ...overrides,
});

const copyOf = (): PackageCopy => ({ version: 2, order: 1, title: 'Brand', styles: { '.brand': { order: 1, fill: '#c33c00' } } });

const versionOf = (summary: PackageSummary): PackageVersion => ({
  package: summary,
  version: summary.version,
  latest: summary.version,
  text: writePack({ name: `${summary.owner}/${summary.name}`, copy: { ...copyOf(), version: summary.version } }),
  notes: '',
  createdAt: '2026-12-28T10:00:00Z',
  basedOn: null,
  hidden: null,
});

const REVIEW: ReviewRow = {
  package: summaryOf(),
  hidden: false,
  answer: null,
  reports: [{ reason: 'spam', text: 'Parece publicidad', createdAt: '2026-12-28T10:00:00Z' }],
};

const searchUrl = (calls: readonly FetchCall[]): URL[] =>
  calls.filter((call) => call.url.startsWith('/api/cloud/packages?')).map((call) => new URL(call.url, 'http://oak.test'));

beforeEach(() => {
  preview.mockReset();
  preview.mockImplementation(async (_copy, _name, animated) => `<svg data-animated="${String(animated)}"></svg>`);
  resetPackageCopyCache();
  useUi.setState({ motion: 'full' });
  useCloud.setState({ user: ANA, docs: [], listed: false, listError: '', current: undefined, teams: [], space: null });
});

function emptyServer(): FetchCall[] {
  return stubFetch(({ url }) => {
    if (url.startsWith('/api/cloud/packages?')) return json({ items: [], cursor: null });
    if (url === '/api/cloud/packages-review') return json({ error: 'No autorizado' }, 404);
    return notFound();
  });
}

describe('PackagesExplore', () => {
  it('lists package cards with title, author, likes, version, made by Oak and preview drawn from the package', async () => {
    const item = summaryOf();
    const calls = stubFetch(({ url }) => {
      if (url.startsWith('/api/cloud/packages?')) return json({ items: [item], cursor: null });
      if (url === '/api/cloud/packages/oak/one/versions/2') return json(versionOf(item));
      if (url === '/api/cloud/packages-review') return json({ error: 'No autorizado' }, 404);
      return notFound();
    });
    render(<PackagesExplore />);
    expect(screen.getByRole('status').textContent).toBe('Cargando paquetes.');
    const link = await screen.findByRole('link', { name: /Brand/ });
    expect(link.getAttribute('href')).toBe('#/p/oak/one');
    const card = within(link);
    expect(card.queryByText('por Oak')).toBeNull();
    expect(card.getByText('3 me gusta')).toBeTruthy();
    expect(card.getByText('versión 2')).toBeTruthy();
    expect(card.getByText('Hecho por Oak')).toBeTruthy();
    expect(card.getByText('Estilos')).toBeTruthy();
    await waitFor(() => expect(preview).toHaveBeenCalled());
    expect(preview.mock.calls.at(-1)?.[1]).toBe('oak/one');
    expect(preview.mock.calls.at(-1)?.[2]).toMatchObject({ animated: true });
    const params = new URL(calls.find((call) => call.url.startsWith('/api/cloud/packages?'))?.url ?? '', 'http://oak.test').searchParams;
    expect(params.get('list')).toBe('community');
    expect(params.get('order')).toBe('likes');
  });

  it('searches, chooses a kind, a list and an order', async () => {
    const calls = emptyServer();
    const user = userEvent.setup();
    render(<PackagesExplore />);
    await screen.findByText('Todavía no hay paquetes en la comunidad.');
    await user.click(screen.getByRole('button', { name: 'Efectos' }));
    await waitFor(() => expect(searchUrl(calls).at(-1)?.searchParams.get('kind')).toBe('effects'));
    await user.click(screen.getByRole('tab', { name: 'Favoritos' }));
    await waitFor(() => expect(searchUrl(calls).at(-1)?.searchParams.get('list')).toBe('favourites'));
    await user.selectOptions(screen.getByLabelText('Ordenar por'), 'uses');
    await waitFor(() => expect(searchUrl(calls).at(-1)?.searchParams.get('order')).toBe('uses'));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar paquetes' }), 'logo');
    await waitFor(() => expect(searchUrl(calls).at(-1)?.searchParams.get('q')).toBe('logo'));
    const last = searchUrl(calls).at(-1)?.searchParams;
    expect([last?.get('kind'), last?.get('list'), last?.get('order')]).toEqual(['effects', 'favourites', 'uses']);
  });

  it('shows the empty state per list and the empty result of a search', async () => {
    const user = userEvent.setup();
    emptyServer();
    const { unmount } = render(<PackagesExplore />);
    expect(await screen.findByText('Todavía no hay paquetes en la comunidad.')).toBeTruthy();
    await user.click(screen.getByRole('tab', { name: 'Míos' }));
    expect(await screen.findByText('Todavía no publicaste paquetes.')).toBeTruthy();
    unmount();
    stubFetch(({ url }) => (url.startsWith('/api/cloud/packages?') ? json({ items: [], cursor: null }) : json({ error: 'No' }, 404)));
    render(<PackagesExplore />);
    await user.type(screen.getByRole('searchbox', { name: 'Buscar paquetes' }), 'zzz');
    expect(await screen.findByText('Ningún paquete coincide con «zzz».')).toBeTruthy();
  });

  it('shows a failed load with retry', async () => {
    let failed = true;
    stubFetch(({ url }) => {
      if (url.startsWith('/api/cloud/packages?') && failed) {
        failed = false;
        return json({ message: 'Servidor caído' }, 500);
      }
      if (url.startsWith('/api/cloud/packages?')) return json({ items: [summaryOf()], cursor: null });
      if (url === '/api/cloud/packages/oak/one/versions/2') return json(versionOf(summaryOf()));
      return json({ error: 'No' }, 404);
    });
    const user = userEvent.setup();
    render(<PackagesExplore />);
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron cargar los paquetes: Servidor caído');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('link', { name: /Brand/ })).toBeTruthy();
  });

  it('loads more with the cursor and says when there are no more packages', async () => {
    const first = summaryOf({ name: 'one', title: 'Uno' });
    const second = summaryOf({ name: 'two', title: 'Dos', owner: 'acme' });
    const calls = stubFetch(({ url }) => {
      if (url.startsWith('/api/cloud/packages?')) {
        const cursor = new URL(url, 'http://oak.test').searchParams.get('cursor');
        return cursor ? json({ items: [second], cursor: null }) : json({ items: [first], cursor: 'next' });
      }
      if (url === '/api/cloud/packages/oak/one/versions/2') return json(versionOf(first));
      if (url === '/api/cloud/packages/acme/two/versions/2') return json(versionOf(second));
      return json({ error: 'No' }, 404);
    });
    const user = userEvent.setup();
    render(<PackagesExplore />);
    await screen.findByRole('link', { name: /Uno/ });
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByRole('link', { name: /Dos/ })).toBeTruthy();
    expect(searchUrl(calls).at(-1)?.searchParams.get('cursor')).toBe('next');
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
    expect(screen.getByText('No hay más paquetes.')).toBeTruthy();
  });

  it('a guest sees why publishing and private lists need an account', async () => {
    const calls = stubFetch(({ url }) => {
      if (url.startsWith('/api/cloud/packages?')) return json({ items: [], cursor: null });
      return notFound();
    });
    useCloud.setState({ user: GUEST });
    const user = userEvent.setup();
    render(<PackagesExplore />);
    expect(await screen.findByText('Todavía no hay paquetes en la comunidad.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Publicar paquete' }).disabled).toBe(true);
    expect(screen.getByText('Entra con Google para publicar un paquete.')).toBeTruthy();
    const before = calls.length;
    await user.click(screen.getByRole('tab', { name: 'Favoritos' }));
    expect(await screen.findByText('Entra con Google para ver tus paquetes y favoritos.')).toBeTruthy();
    expect(calls).toHaveLength(before);
    expect(calls.some((call) => call.url === '/api/cloud/packages-review')).toBe(false);
  });

  it('draws a card preview only once it is in sight, and still with less motion', async () => {
    class FakeObserver {
      static callback: ((entries: { isIntersecting: boolean }[]) => void) | undefined;
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        FakeObserver.callback = callback;
      }
      observe(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    useUi.setState({ motion: 'reduced' });
    const item = summaryOf();
    const calls = stubFetch(({ url }) => {
      if (url.startsWith('/api/cloud/packages?')) return json({ items: [item], cursor: null });
      if (url === '/api/cloud/packages/oak/one/versions/2') return json(versionOf(item));
      return json({ error: 'No' }, 404);
    });
    render(<PackagesExplore />);
    await screen.findByRole('link', { name: /Brand/ });
    expect(calls.some((call) => call.url.includes('/versions/2'))).toBe(false);
    expect(preview).not.toHaveBeenCalled();
    act(() => FakeObserver.callback?.([{ isIntersecting: true }]));
    await waitFor(() => expect(calls.some((call) => call.url === '/api/cloud/packages/oak/one/versions/2')).toBe(true));
    await waitFor(() => expect(preview).toHaveBeenCalled());
    expect(preview.mock.calls.at(-1)?.[2]).toMatchObject({ animated: false });
  });

  it('drops the next page of a search that is not on screen any more', async () => {
    let answer: ((res: Response) => void) | undefined;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL): Promise<Response> => {
      const url = String(input);
      if (!url.startsWith('/api/cloud/packages?')) return notFound();
      const params = new URL(url, 'http://oak.test').searchParams;
      if (params.get('cursor')) return new Promise<Response>((resolve) => (answer = resolve));
      return json({ items: [summaryOf({ name: 'one', title: params.get('order') === 'newest' ? 'Nuevo' : 'Uno' })], cursor: 'next' });
    });
    const user = userEvent.setup();
    render(<PackagesExplore />);
    await screen.findByRole('link', { name: /Uno/ });
    await user.click(screen.getByRole('button', { name: 'Cargar más' }));
    await user.selectOptions(screen.getByRole('combobox'), 'newest');
    await screen.findByRole('link', { name: /Nuevo/ });
    await act(async () => answer?.(json({ items: [summaryOf({ name: 'two', title: 'Dos' })], cursor: null })));
    expect(screen.queryByRole('link', { name: /Dos/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cargar más' })).toBeTruthy();
  });

  it('says a filter has no results instead of saying the community is empty', async () => {
    emptyServer();
    const user = userEvent.setup();
    render(<PackagesExplore />);
    await user.click(screen.getByRole('button', { name: 'Iconos' }));
    expect(await screen.findByText('Ningún paquete de este tipo aquí.')).toBeTruthy();
  });

  it('takes a package that is not available out of the favourites', async () => {
    const calls = stubFetch(({ url, method }) => {
      if (url.startsWith('/api/cloud/packages?')) return json({ items: [summaryOf({ available: false })], cursor: null });
      if (url === '/api/cloud/packages/oak/one/favourite' && method === 'DELETE') return new Response(null, { status: 204 });
      return notFound();
    });
    const user = userEvent.setup();
    render(<PackagesExplore />);
    await user.click(await screen.findByRole('button', { name: 'Quitar de favoritos' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE')).toBe(true));
    await waitFor(() => expect(calls.filter((call) => call.url.startsWith('/api/cloud/packages?')).length).toBeGreaterThan(1));
  });

  it('lets a reviewer see the reports and hide a package with a reason', async () => {
    const calls = stubFetch(({ url, method }) => {
      if (url.startsWith('/api/cloud/packages?')) return json({ items: [], cursor: null });
      if (url === '/api/cloud/packages-review' && method === 'GET') return json([REVIEW]);
      if (url === '/api/cloud/packages-review/oak/one' && method === 'POST') return new Response(null, { status: 204 });
      return notFound();
    });
    const user = userEvent.setup();
    render(<PackagesExplore />);
    const button = await screen.findByRole('button', { name: 'Reportes (1)' });
    await user.click(button);
    const section = screen.getByRole('region', { name: 'Reportes para revisar' });
    expect(section.textContent).toContain('Parece publicidad');
    expect(section.textContent).toContain('Spam o engaño');
    await user.type(within(section).getByLabelText('Motivo de la decisión (opcional)'), '  enseña datos  ');
    await user.click(within(section).getByRole('button', { name: 'Ocultar' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/cloud/packages-review/oak/one' && JSON.stringify(call.body) === JSON.stringify({ decision: 'hide', reason: 'enseña datos' }))).toBe(true));
    await waitFor(() => expect(calls.filter((call) => call.url === '/api/cloud/packages-review').length).toBeGreaterThan(1));
    expect(section.isConnected).toBe(true);
    await user.click(screen.getByRole('tab', { name: 'Míos' }));
    expect(section.isConnected).toBe(false);
  });
});
