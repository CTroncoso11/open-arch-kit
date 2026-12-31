// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackageCopy } from 'oak-format/engine/model/four/types.js';
import type { CloudDoc } from '../../api/cloud';
import type { PackageSummary, PackageVersion } from '../../api/packages';
import { currentFileDoc, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { useCloud } from '../cloud/state';
import { pkgHash } from '../cloud/route';
import { json, notFound, setupDom, stubFetch } from '../../test/setup-dom';
import { PackagePage } from './PackagePage';
import { TryBanner } from './TryBanner';
import { writePack } from 'oak-format/engine/model/four/pack.js';
import { resetPackageCopyCache } from './preview-cache';
import { applyPendingPackageUse, resetPendingPackageUses, useTry } from './package-actions';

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
const preview = vi.hoisted(() => vi.fn<(copy: PackageCopy, name: string, animated: boolean, signal?: AbortSignal) => Promise<string>>());
vi.mock('./preview-render', () => ({ renderPackagePreview: preview }));

setupDom();

const ANA = { id: 'u1', name: 'Ana', kind: 'google' as const };
const GUEST = { id: 'u2', name: 'Invitado 1', kind: 'guest' as const };
const DOC: CloudDoc = { id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-28T10:00:00Z', expiresAt: null, role: 'owner' };

const copyOf = (version: number): PackageCopy => ({
  version,
  order: 1,
  title: 'Brand',
  author: 'Oak',
  license: 'CC0-1.0',
  palette: { teal: ['#0b4f59', '#7fd1de'] },
  colors: { brand: '#c33c00' },
  styles: { '.soft': { order: 1, fill: 'brand' } },
  motions: { beat: { durationMs: 400, frames: [{ at: 0, scale: 1 }, { at: 50, scale: 1.1 }] } },
  packets: { mail: { label: 'Mail' } },
  icons: { box: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>' },
  values: { version: '2.1' },
  templates: { service: { tech: 'nestjs' } },
  transitions: { drop: { durationMs: 500, frames: [{ at: 0, y: -60, opacity: 0 }] } },
  effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target' }] } },
});

const summaryOf = (overrides: Partial<PackageSummary> = {}): PackageSummary => ({
  owner: 'oak',
  name: 'brand',
  title: 'Brand',
  description: 'Un look de marca',
  author: 'Oak',
  license: 'CC0-1.0',
  level: 'public',
  kinds: ['styles', 'effects'],
  version: 2,
  likes: 3,
  uses: 5,
  liked: false,
  favourite: false,
  mine: false,
  official: true,
  available: true,
  updatedAt: '2026-12-28T10:00:00Z',
  ...overrides,
});

function versionOf(version = 2, latest = 2, summary = summaryOf({ version }), copy = copyOf(version)): PackageVersion {
  return {
    package: summary,
    version,
    latest,
    text: writePack({ name: 'oak/brand', copy: { ...copy, version } }),
    notes: version === 2 ? 'Mejoras' : '',
    createdAt: '2026-12-28T10:00:00Z',
    basedOn: version === 2 ? 'acme/original' : null,
    hidden: null,
  };
}

function server(version = versionOf(), versionRows = [{ version: 2, notes: 'Mejoras', createdAt: '2026-12-28T10:00:00Z' }, { version: 1, notes: '', createdAt: '2026-12-27T10:00:00Z' }]) {
  const calls = stubFetch(({ url, method }) => {
    if (url === '/api/cloud/packages/oak/brand' && method === 'GET') return json(version);
    if (url === '/api/cloud/packages/oak/brand/versions/1' && method === 'GET') return json(versionOf(1, 2));
    if (url === '/api/cloud/packages/oak/brand/versions/2' && method === 'GET') return json(version);
    if (url === '/api/cloud/packages/oak/brand/versions' && method === 'GET') return json(versionRows);
    if (url === '/api/cloud/packages/oak/brand/like' && method === 'POST') return json({ likes: 4, liked: true });
    if (url === '/api/cloud/packages/oak/brand/like' && method === 'DELETE') return json({ likes: 3, liked: false });
    if (url === '/api/cloud/packages/oak/brand/favourite' && (method === 'PUT' || method === 'DELETE')) return new Response(null, { status: 204 });
    if (url === '/api/cloud/packages/oak/brand/reports' && method === 'POST') return new Response(null, { status: 204 });
    if (url === '/api/cloud/packages/oak/brand/use' && method === 'POST') return new Response(null, { status: 204 });
    if (url === '/api/cloud/docs' && method === 'GET') return json([DOC, { ...DOC, id: 'd2', title: 'Plan' }]);
    if (url === '/api/cloud/docs/d1/export?format=json') return json({ type: 'flow', format: 4, nodes: [{ id: 'a', label: 'A' }], edges: [] });
    return notFound();
  });
  return calls;
}

function openDiagram(id = 'd1', title = 'Pedidos', text = JSON.stringify({ type: 'flow', format: 4, nodes: [{ id: 'a', label: 'A' }], edges: [] })): void {
  useCloud.setState({ current: { ...DOC, id, title } });
  useDoc.setState({ file: `${id}.json`, text, saved: text, loading: false, saveState: 'saved', access: 'edit', comparing: false });
}

beforeEach(() => {
  copied.texts = [];
  preview.mockReset();
  preview.mockResolvedValue('<svg data-oak="flow"></svg>');
  resetPackageCopyCache();
  resetPendingPackageUses();
  useTry.setState({ active: undefined });
  useUi.setState({ motion: 'full' });
  useCloud.setState({ user: ANA, docs: [], listed: false, listError: '', current: undefined, teams: [], space: null });
});

describe('PackagePage', () => {
  it('shows the package, its big preview, what it holds, licence, versions and based on', async () => {
    server();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    expect(screen.getByRole('status').textContent).toBe('Cargando el paquete.');
    expect(await screen.findByRole('heading', { name: 'Brand' })).toBeTruthy();
    expect(screen.getByText('por Oak')).toBeTruthy();
    expect(screen.getByText(/Licencia: CC0-1.0/)).toBeTruthy();
    expect(screen.getByText(/Hecho a partir de/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'acme/original' }).getAttribute('href')).toBe('#/p/acme/original');
    await waitFor(() => expect(screen.getByText('.soft')).toBeTruthy());
    for (const name of ['brand', 'beat', 'mail', 'box', 'version', 'service', 'drop', 'alert']) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    const versions = screen.getByRole('region', { name: 'Versiones' });
    expect(within(versions).getByRole('link', { name: 'Versión 1' }).getAttribute('href')).toBe('#/p/oak/brand/1');
    expect(within(versions).getByRole('link', { name: 'Versión 2' }).getAttribute('aria-current')).toBe('page');
    expect(within(versions).getByText('Mejoras')).toBeTruthy();
    await waitFor(() => expect(preview).toHaveBeenCalledWith(expect.any(Object), 'oak/brand', { animated: true, dark: false }, expect.any(AbortSignal)));
  });

  it('says there is a newer version when an exact old version is open', async () => {
    server();
    render(<PackagePage owner="oak" name="brand" version={1} />);
    const notice = await screen.findByText('Hay una versión más nueva: la 2.');
    expect(notice.closest('[role="status"]')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver la última' }).getAttribute('href')).toBe('#/p/oak/brand');
  });

  it('likes and unlikes, keeps and removes a favourite', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    const like = screen.getByRole('button', { name: 'Me gusta (3)' });
    await user.click(like);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Me gusta (4)' }).getAttribute('aria-pressed')).toBe('true'));
    expect(calls.some((call) => call.method === 'POST' && call.url === '/api/cloud/packages/oak/brand/like')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Me gusta (4)' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Me gusta (3)' }).getAttribute('aria-pressed')).toBe('false'));
    expect(calls.some((call) => call.method === 'DELETE' && call.url === '/api/cloud/packages/oak/brand/like')).toBe(true);

    const favourite = screen.getByRole('button', { name: 'Favorito' });
    await user.click(favourite);
    await waitFor(() => expect(favourite.getAttribute('aria-pressed')).toBe('true'));
    expect(calls.some((call) => call.method === 'PUT' && call.url === '/api/cloud/packages/oak/brand/favourite')).toBe(true);
    await user.click(favourite);
    await waitFor(() => expect(favourite.getAttribute('aria-pressed')).toBe('false'));
    expect(calls.some((call) => call.method === 'DELETE' && call.url === '/api/cloud/packages/oak/brand/favourite')).toBe(true);
  });

  it('shares the exact link of the version and downloads the .oakpack file', async () => {
    server();
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:oak'; }) });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: () => undefined });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    await user.click(screen.getByRole('button', { name: 'Compartir' }));
    const expected = new URL(pkgHash('oak', 'brand', 2), location.href).href;
    await waitFor(() => expect(copied.texts).toEqual([expected]));
    expect(useUi.getState().toast).toBe('Enlace copiado');
    await user.click(screen.getByRole('button', { name: 'Descargar .oakpack' }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const anchor = click.mock.contexts[0];
    if (!(anchor instanceof HTMLAnchorElement)) throw new Error('missing download link');
    expect(anchor.download).toBe('oak-brand-2.oakpack');
    expect(await blobs[0]?.text()).toBe(versionOf().text);
  });

  it('sends the key of its link with everything it asks about the package, and never in an address', async () => {
    const calls = server(versionOf(2, 2, summaryOf({ level: 'link', official: false })));
    openDiagram();
    const user = userEvent.setup();
    render(<PackagePage owner="oak" name="brand" version={undefined} linkKey="the-key" />);
    await screen.findByRole('heading', { name: 'Brand' });
    expect(screen.getByText(/Guárdalo como favorito/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Compartir' }));
    await waitFor(() => expect(copied.texts).toEqual([new URL('#/p/oak/brand/2?key=the-key', location.href).href]));
    expect((await screen.findByRole('link', { name: 'Versión 1' })).getAttribute('href')).toBe('#/p/oak/brand/1?key=the-key');
    await user.click(screen.getByRole('button', { name: 'Me gusta (3)' }));
    await screen.findByRole('button', { name: 'Me gusta (4)' });
    await user.click(screen.getByRole('button', { name: 'Favorito' }));
    await user.click(await screen.findByRole('button', { name: /^Diagrama abierto/ }));
    await user.click(screen.getByRole('button', { name: 'Reportar' }));
    await user.click(screen.getByRole('button', { name: 'Enviar reporte' }));
    await waitFor(() => expect(new Set(calls.map(({ url }) => url.split('/brand')[1]))).toEqual(new Set(['', '/versions', '/like', '/favourite', '/use', '/reports', undefined])));
    const about = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith('/api/cloud/packages/'));
    for (const [url, init] of about) expect(new Headers(init?.headers).get('x-oak-package-key'), String(url)).toBe('the-key');
    expect(calls.some(({ url }) => url.includes('the-key'))).toBe(false);
    expect(useDoc.getState().text).toContain('oak/brand');
    expect(useDoc.getState().text).not.toContain('the-key');
  });

  it('sends a report with a reason and a text', async () => {
    const calls = server();
    const user = userEvent.setup();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    await user.click(screen.getByRole('button', { name: 'Reportar' }));
    const dialog = screen.getByRole('dialog', { name: 'Reportar paquete' });
    await user.selectOptions(within(dialog).getByLabelText('Motivo'), 'offensive');
    await user.type(within(dialog).getByLabelText('Explicación (opcional)'), 'No es mío');
    await user.click(within(dialog).getByRole('button', { name: 'Enviar reporte' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/cloud/packages/oak/brand/reports')).toBe(true));
    expect(calls.find((call) => call.method === 'POST' && call.url === '/api/cloud/packages/oak/brand/reports')?.body).toEqual({ reason: 'offensive', text: 'No es mío' });
    expect(useUi.getState().toast).toBe('Reporte enviado. Gracias.');
  });

  it('a guest can look, share and download, but sees why the other actions need an account', async () => {
    server();
    useCloud.setState({ user: GUEST });
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    for (const name of ['Me gusta (3)', 'Favorito', 'Reportar', 'Hacer mi versión']) {
      expect(screen.getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    }
    expect(screen.getByRole('button', { name: 'Compartir' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByRole('button', { name: 'Descargar .oakpack' }).hasAttribute('disabled')).toBe(false);
    expect(screen.getByText('Entra con Google para dar me gusta, guardar favoritos, reportar o publicar.')).toBeTruthy();
  });

  it('does not let people make a version of an all-rights-reserved package', async () => {
    const summary = summaryOf({ license: 'all-rights-reserved' });
    const copy = { ...copyOf(2), license: 'all-rights-reserved' };
    server(versionOf(2, 2, summary, copy));
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    const remix = screen.getByRole('button', { name: 'Hacer mi versión' });
    expect(remix.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('La licencia de este paquete no permite hacer otra versión.')).toBeTruthy();
  });

  it('uses the package in the open diagram and counts the use', async () => {
    const calls = server();
    openDiagram();
    const user = userEvent.setup();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    await user.click(screen.getByRole('button', { name: /Diagrama abierto: Pedidos/ }));
    await waitFor(() => expect(currentFileDoc()?.packages).toMatchObject({ 'oak/brand': { version: 2 } }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/cloud/packages/oak/brand/use')).toBe(true));
    expect(useUi.getState().toast).toBe('Paquete agregado a «Pedidos»');
  });

  it('uses the package in another own diagram by opening it and adding it once loaded', async () => {
    server();
    const user = userEvent.setup();
    history.replaceState(null, '', '/');
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    await user.click(screen.getByRole('button', { name: /^Plan/ }));
    await waitFor(() => expect(location.hash).toBe('#/d/d2'));
    openDiagram('d2', 'Plan');
    expect(applyPendingPackageUse('d2')).toBe(true);
    expect(currentFileDoc()?.packages).toMatchObject({ 'oak/brand': { version: 2 } });
  });

  it('shows five diagrams of many, and the rest with a button', async () => {
    const many = Array.from({ length: 8 }, (_, index) => ({ ...DOC, id: `m${index}`, title: `Plan ${index}` }));
    stubFetch(({ url }) => {
      if (url === '/api/cloud/packages/oak/brand') return json(versionOf());
      if (url === '/api/cloud/packages/oak/brand/versions') return json([]);
      return url === '/api/cloud/docs' ? json(many) : notFound();
    });
    const user = userEvent.setup();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await user.click(await screen.findByRole('button', { name: 'Ver 3 más' }));
    expect(screen.getAllByRole('button', { name: /^Plan \d/ })).toHaveLength(8);
    expect(screen.queryByRole('button', { name: /^Ver / })).toBeNull();
  });

  it('tries the package on the open diagram and goes back with one button', async () => {
    server();
    const before = JSON.stringify({ type: 'flow', format: 4, nodes: [{ id: 'a', label: 'A' }], edges: [] });
    openDiagram('d1', 'Pedidos', before);
    const user = userEvent.setup();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    await user.click(screen.getByRole('button', { name: 'Probar' }));
    await waitFor(() => expect(location.hash).toBe('#/d/d1'));
    expect(currentFileDoc()?.packages).toMatchObject({ 'oak/brand': { version: 2 } });
    render(<TryBanner />);
    expect(screen.getByRole('status').textContent).toContain('Probando «Brand» sin guardar');
    await user.click(screen.getByRole('button', { name: 'Volver al diagrama original' }));
    expect(useDoc.getState().text).toBe(before);
    expect(useTry.getState().active).toBeUndefined();
    expect(useUi.getState().toast).toBe('El diagrama volvió a como estaba.');
  });

  it('shows an author why the package is hidden and lets them answer once', async () => {
    const base = versionOf();
    const hidden = { ...base, hidden: { reason: 'Tiene datos privados', answer: null } };
    const answered = { ...base, hidden: { reason: 'Tiene datos privados', answer: 'Ya lo corregí' } };
    const calls = stubFetch(({ url, method }) => {
      if (url === '/api/cloud/packages/oak/brand' && method === 'GET') return json(hidden);
      if (url === '/api/cloud/packages/oak/brand/versions' && method === 'GET') return json([{ version: 2, notes: '', createdAt: '2026-12-28T10:00:00Z' }]);
      if (url === '/api/cloud/packages/oak/brand/answer' && method === 'POST') return json(answered);
      if (url === '/api/cloud/docs' && method === 'GET') return json([]);
      return notFound();
    });
    const user = userEvent.setup();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    const alert = await screen.findByText('Este paquete está oculto hasta que se revise.');
    expect(alert.closest('[role="alert"]')?.textContent).toContain('Motivo: Tiene datos privados');
    await user.type(screen.getByLabelText('Tu respuesta'), 'Ya lo corregí');
    await user.click(screen.getByRole('button', { name: 'Responder' }));
    await waitFor(() => expect(calls.some((call) => call.method === 'POST' && call.url === '/api/cloud/packages/oak/brand/answer')).toBe(true));
    expect(calls.find((call) => call.method === 'POST' && call.url === '/api/cloud/packages/oak/brand/answer')?.body).toEqual({ text: 'Ya lo corregí' });
    expect(await screen.findByText('Tu respuesta: Ya lo corregí')).toBeTruthy();
  });

  it('draws the big preview once the box that shows up after loading is in sight', async () => {
    let watched: Element | undefined;
    let intersect: (() => void) | undefined;
    class FakeObserver {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        intersect = () => callback([{ isIntersecting: true }]);
      }
      observe(element: Element): void {
        watched = element;
      }
      disconnect(): void {}
    }
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    server();
    render(<PackagePage owner="oak" name="brand" version={undefined} />);
    await screen.findByRole('heading', { name: 'Brand' });
    expect(watched).toBeTruthy();
    expect(preview).not.toHaveBeenCalled();
    act(() => intersect?.());
    await waitFor(() => expect(preview).toHaveBeenCalled());
  });

  it('says when the package does not exist', async () => {
    stubFetch(() => json({ message: 'No existe' }, 404));
    render(<PackagePage owner="oak" name="missing" version={undefined} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Este paquete no existe o no está disponible.');
  });
});
