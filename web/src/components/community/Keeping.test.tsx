// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PackageSummary, PackageVersion } from '../../api/packages';
import { json, notFound, setupDom, stubFetch } from '../../test/setup-dom';
import { AccountDialog } from '../cloud/AccountDialog';
import { useCloud } from '../cloud/state';
import { BlockedAuthors } from './BlockedAuthors';
import { PackagesExplore } from './Explore';
import { OwnPackage } from './OwnPackage';
import { ReviewList } from './ReviewList';

setupDom();

const summary: PackageSummary = {
  owner: 'ana', name: 'brand', title: 'Brand', description: '', author: 'ana', license: 'MIT', level: 'public', kinds: ['styles'],
  version: 1, likes: 0, uses: 0, liked: false, favourite: false, mine: true, official: false, available: true, updatedAt: '2026-12-28T10:00:00Z',
};
const versionOf = (level: PackageSummary['level']): PackageVersion => ({ package: { ...summary, level }, version: 1, latest: 1, text: '', notes: '', createdAt: '2026-12-28T10:00:00Z', basedOn: null, hidden: null });

beforeEach(() => {
  useCloud.setState({ user: { id: 'u1', name: 'Ana', kind: 'google' }, teams: [{ id: 't1', name: 'Pagos', role: 'admin', members: 2, createdAt: '2026-12-28T10:00:00Z' }], current: undefined });
});

describe('what a person does with an own package', () => {
  it('says who sees it, with the space for a team', async () => {
    const user = userEvent.setup();
    const calls = stubFetch(({ method }) => (method === 'PATCH' ? json(versionOf('team')) : notFound()));
    const onChanged = vi.fn();
    render(<OwnPackage summary={summary} onChanged={onChanged} />);
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' });
    expect(save.disabled).toBe(true);
    await user.selectOptions(screen.getByLabelText('Quién lo ve'), 'team');
    expect(save.disabled).toBe(true);
    await user.selectOptions(screen.getByLabelText('Espacio'), 't1');
    await user.click(save);
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(versionOf('team')));
    expect(calls).toEqual([{ url: '/api/cloud/packages/ana/brand', method: 'PATCH', body: { level: 'team', teamId: 't1' } }]);
  });

  it('gives the link of a package that opens with one, and makes another after a second question', async () => {
    const user = userEvent.setup();
    const linked = (linkKey: string): PackageVersion => ({ ...versionOf('link'), package: { ...summary, level: 'link', linkKey } });
    const calls = stubFetch(() => json(linked('new-key')));
    const onChanged = vi.fn();
    const { rerender } = render(<OwnPackage summary={linked('old-key').package} onChanged={onChanged} />);
    const link = (): string => screen.getByLabelText<HTMLTextAreaElement>('Enlace para compartir').value;
    expect(link()).toBe(new URL('#/p/ana/brand?key=old-key', location.href).href);
    await user.click(screen.getByRole('button', { name: 'Crear otro enlace' }));
    expect(calls).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Sí, crear otro' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(linked('new-key')));
    expect(calls).toEqual([{ url: '/api/cloud/packages/ana/brand/key', method: 'POST', body: undefined }]);
    rerender(<OwnPackage summary={linked('new-key').package} onChanged={onChanged} />);
    expect(link()).toBe(new URL('#/p/ana/brand?key=new-key', location.href).href);
    rerender(<OwnPackage summary={summary} onChanged={onChanged} />);
    expect(screen.queryByLabelText('Enlace para compartir')).toBeNull();
  });

  it('deletes it only after a second question', async () => {
    const user = userEvent.setup();
    const calls = stubFetch(() => new Response(null, { status: 204 }));
    render(<OwnPackage summary={summary} onChanged={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Borrar paquete' }));
    expect(calls).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Sí, borrar' }));
    await waitFor(() => expect(location.hash).toBe('#/p'));
    expect(calls.map(({ url, method }) => [url, method])).toEqual([['/api/cloud/packages/ana/brand', 'DELETE']]);
  });
});

describe('the blocked authors', () => {
  it('blocks after a second question', async () => {
    const user = userEvent.setup();
    const calls = stubFetch(() => json({}));
    const onChanged = vi.fn();
    render(<ReviewList rows={[{ package: summary, hidden: false, answer: null, reports: [] }]} onChanged={onChanged} />);
    await user.click(screen.getByRole('button', { name: 'Bloquear autor' }));
    expect(calls).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Sí, bloquear' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls).toMatchObject([{ method: 'POST', body: { decision: 'block' } }]);
  });

  it('are listed, and unblocked one by one', async () => {
    const user = userEvent.setup();
    const calls = stubFetch(({ method }) => (method === 'DELETE' ? new Response(null, { status: 204 }) : json([{ owner: 'mala', reason: 'spam', createdAt: '2026-12-28T10:00:00Z' }])));
    render(<BlockedAuthors turn={0} />);
    await user.click(await screen.findByRole('button', { name: 'Desbloquear a mala' }));
    expect(await screen.findByText('No hay autores bloqueados.')).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ url: '/api/cloud/packages-blocks/mala', method: 'DELETE' });
  });

  it('are not said to be none while they load, nor when they cannot be read', async () => {
    stubFetch(() => json({ error: 'no luck' }, 500));
    render(<BlockedAuthors turn={0} />);
    expect(screen.queryByText('No hay autores bloqueados.')).toBeNull();
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudo leer la lista de bloqueados');
    expect(screen.queryByText('No hay autores bloqueados.')).toBeNull();
  });
});

it('goes from list to list with the arrows, with one stop of the Tab key', async () => {
  const user = userEvent.setup();
  stubFetch(({ url }) => (url.startsWith('/api/cloud/packages?') ? json({ items: [], cursor: null }) : notFound()));
  render(<PackagesExplore />);
  const tabs = within(screen.getByRole('tablist')).getAllByRole('tab');
  const chosen = (): (string | null)[] => tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true' && tab.tabIndex === 0 && tab === document.activeElement).map((tab) => tab.textContent);
  tabs[0]?.focus();
  await user.keyboard('{ArrowRight}');
  expect(chosen()).toEqual(['Míos']);
  await user.keyboard('{End}');
  expect(chosen()).toEqual(['Favoritos']);
  await user.keyboard('{ArrowRight}');
  expect(chosen()).toEqual(['Comunidad']);
  expect(tabs.filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
});

describe('deleting the account', () => {
  it('leaves the session behind', async () => {
    const user = userEvent.setup();
    const calls = stubFetch(() => new Response(null, { status: 204 }));
    const onClose = vi.fn();
    render(<AccountDialog open onClose={onClose} />);
    await user.click(screen.getByRole('button', { name: 'Borrar mi cuenta' }));
    await waitFor(() => expect(useCloud.getState().user).toBeNull());
    expect(calls.map(({ url, method }) => [url, method])).toEqual([['/api/cloud/me', 'DELETE']]);
    expect(onClose).toHaveBeenCalled();
  });

  it('says why it cannot, and keeps the session', async () => {
    const user = userEvent.setup();
    stubFetch(() => json({ error: 'Eres el único administrador de Pagos' }, 409));
    render(<AccountDialog open onClose={() => undefined} />);
    await user.click(screen.getByRole('button', { name: 'Borrar mi cuenta' }));
    expect((await screen.findByRole('alert')).textContent).toContain('único administrador');
    expect(useCloud.getState().user).not.toBeNull();
  });
});
