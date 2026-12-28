// @vitest-environment jsdom
import { StrictMode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudDocRef, OpenOptions } from '../../sync/session';
import { useMode } from '../../sync/mode';
import { json, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { CloudApp } from './CloudApp';
import { docOfText, MAX_NEW_TEXT } from './new-text';
import { useCloud } from './state';

vi.mock('../../sync/session', () => ({
  openCloudDoc: vi.fn(async (_doc: CloudDocRef, _options?: OpenOptions): Promise<void> => undefined),
  closeCloudDoc: vi.fn(),
  readLocalCopy: vi.fn(async () => undefined),
  connectAhead: vi.fn(),
  AHEAD_MS: 15_000,
}));

setupDom();

const ORDERS = 'flow right\ntitle "Orders & 100% / más"\n\na "Buy"\nb "Pay"\na -> b\n';
const linkOf = (text: string): string => `/#/new/${encodeURIComponent(text)}`;
const row = (id: string, title: string) => ({ id, title, format: 'oak', kind: 'flow', updatedAt: '2026-12-28T10:00:00Z', expiresAt: null, role: 'owner', team: null });

interface Server {
  calls: FetchCall[];
  signIn: (kind: 'guest' | 'google') => void;
  made: () => FetchCall[];
}

function server({ kind, titles = [], create = () => json({ id: 'n1' }, 201) }: { kind?: 'guest' | 'google'; titles?: string[]; create?: () => Response } = {}): Server {
  let me = kind;
  const calls = stubFetch(({ url, method }) => {
    if (url === '/api/cloud/auth/guest') me = 'guest';
    if (!me && url.startsWith('/api/cloud/')) return json({ message: 'Sin sesión' }, 401);
    if (url === '/api/cloud/me' || url === '/api/cloud/auth/guest') return json({ id: 'u1', name: 'Ana', kind: me });
    if (url === '/api/cloud/docs' && method === 'POST') return create();
    if (url === '/api/cloud/docs' || url.startsWith('/api/cloud/docs?team=')) return json(titles.map((title, i) => row(`d${i}`, title)));
    if (url === '/api/cloud/teams') return json([{ id: 't1', name: 'Pagos', role: 'member', members: 2, createdAt: '2026-12-28T10:00:00Z' }]);
    if (url.startsWith('/api/cloud/docs/')) return json(row(url.slice('/api/cloud/docs/'.length), 'Orders'));
    return notFound();
  });
  return { calls, signIn: (next) => (me = next), made: () => calls.filter(({ url, method }) => method === 'POST' && url === '/api/cloud/docs') };
}

const open = () =>
  render(
    <StrictMode>
      <CloudApp workbench={<p>lienzo</p>} />
    </StrictMode>,
  );

const goTo = (hash: string): void =>
  act(() => {
    history.replaceState(null, '', `/${hash}`);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

beforeEach(() => {
  sessionStorage.clear();
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: undefined, docs: [], listed: false, listError: '', current: undefined, teams: [], space: null });
});

describe('the link with the text of a diagram', () => {
  it('makes one diagram and opens it in the place of the link', async () => {
    const { made } = server({ kind: 'google' });
    history.replaceState(null, '', linkOf(ORDERS));
    const entries = history.length;
    const { unmount } = open();
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect([location.hash, history.length]).toEqual(['#/d/n1', entries]);
    expect(made().map(({ body }) => body)).toEqual([
      { title: 'Orders & 100% / más', format: 'oak', content: { type: 'flow', direction: 'right', title: 'Orders & 100% / más', nodes: [{ id: 'a', label: 'Buy' }, { id: 'b', label: 'Pay' }], edges: [{ from: 'a', to: 'b' }] } },
    ]);
    unmount();
    open();
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(made()).toHaveLength(1);
  });

  it('takes the text out of the address before the diagram exists, and goes to the list when it is loaded again', async () => {
    const { made } = server();
    history.replaceState(null, '', linkOf(ORDERS));
    open();
    await screen.findByRole('button', { name: 'Continuar como invitado' });
    expect(location.hash).toBe('#/new');
    sessionStorage.clear();
    act(() => useCloud.setState({ user: { id: 'u1', name: 'Ana', kind: 'guest' } }));
    await waitFor(() => expect(location.hash).toBe('#/'));
    expect(made()).toHaveLength(0);
  });

  it('waits for a guest to get in', async () => {
    const { made } = server();
    history.replaceState(null, '', linkOf(ORDERS));
    open();
    const guest = await screen.findByRole('button', { name: 'Continuar como invitado' });
    expect(made()).toHaveLength(0);
    act(() => guest.click());
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(made()).toHaveLength(1);
  });

  it('waits through the trip to Google, which comes back to the start', async () => {
    const { made, signIn } = server();
    history.replaceState(null, '', linkOf(ORDERS));
    const { unmount } = open();
    await screen.findByRole('button', { name: 'Continuar como invitado' });
    unmount();
    history.replaceState(null, '', '/');
    useCloud.setState({ user: undefined });
    signIn('google');
    open();
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(location.hash).toBe('#/d/n1');
    expect(made()).toHaveLength(1);
    goTo('#/');
    expect(await screen.findByRole('heading', { name: 'Tus diagramas' })).toBeTruthy();
    expect(made()).toHaveLength(1);
  });

  it('a link opened later wins over a text that waits', async () => {
    const { made } = server();
    history.replaceState(null, '', linkOf(ORDERS));
    open();
    await screen.findByRole('button', { name: 'Continuar como invitado' });
    goTo('#/d/d7');
    act(() => screen.getByRole('button', { name: 'Continuar como invitado' }).click());
    expect(await screen.findByText('lienzo')).toBeTruthy();
    goTo('#/');
    expect(await screen.findByRole('heading', { name: 'Tus diagramas' })).toBeTruthy();
    expect(made()).toHaveLength(0);
  });

  it('numbers a repeated title and keeps the diagram out of the team on screen', async () => {
    const { made } = server({ kind: 'google', titles: ['Flujo'] });
    useCloud.setState({ space: 't1' });
    history.replaceState(null, '', linkOf('flow\na -> b'));
    open();
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(made()[0]?.body).toMatchObject({ title: 'Flujo (2)' });
    expect(made()[0]?.body).not.toHaveProperty('teamId');
  });

  it.each([
    ['a text that is not .oak', linkOf('<img src=x onerror=alert(1)>'), /no es un diagrama \.oak válido y no se creó nada\. Línea 1: ./],
    ['a broken %', '/#/new/flow%0Aa%20-%3E%20b%', /no es un diagrama \.oak válido/],
    ['a text that is too long', linkOf(`flow\n# ${'x'.repeat(MAX_NEW_TEXT)}`), /demasiado largo y no se creó nada\. El máximo es de 100\.000/],
  ])('says so with %s, creates nothing and shows the way to the list', async (_name, address, message) => {
    const { made } = server({ kind: 'guest' });
    history.replaceState(null, '', address);
    const { container } = open();
    expect((await screen.findByRole('alert')).textContent).toMatch(message);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Volver a tus diagramas' }).getAttribute('href')).toBe('#/');
    goTo('#/');
    expect(await screen.findByRole('heading', { name: 'Tus diagramas' })).toBeTruthy();
    expect(made()).toHaveLength(0);
  });

  it('tries again when the server fails', async () => {
    const answers = [json({ message: 'Demasiados pedidos' }, 429), json({ id: 'n1' }, 201)];
    const { made } = server({ kind: 'guest', create: () => answers.shift() ?? notFound() });
    history.replaceState(null, '', linkOf(ORDERS));
    open();
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudo crear el diagrama: Demasiados pedidos');
    act(() => screen.getByRole('button', { name: 'Reintentar' }).click());
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(made()).toHaveLength(2);
  });

  it('keeps the text when the server forgot the session', async () => {
    const answers = [json({ message: 'Sin sesión' }, 401), json({ id: 'n1' }, 201)];
    const { made } = server({ kind: 'guest', create: () => answers.shift() ?? notFound() });
    history.replaceState(null, '', linkOf(ORDERS));
    open();
    const guest = await screen.findByRole('button', { name: 'Continuar como invitado' });
    act(() => guest.click());
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(made()).toHaveLength(2);
  });
});

describe('docOfText', () => {
  it('names a diagram without a title after its type', async () => {
    expect((await docOfText('er\nentity users\n  id int')).title).toBe('Entidad-relación');
    expect((await docOfText('flow\ntitle "  "\na -> b')).title).toBe('Flujo');
  });

  it('makes a title that the server takes', async () => {
    const { title } = await docOfText(`flow\ntitle "${'x'.repeat(199)}😀 y más"\na -> b`);
    expect(title).toBe('x'.repeat(199));
  });

  it('keeps a file with pages as JSON, the only form it has on the server', async () => {
    expect(await docOfText('pages "Tienda"\n\npage inicio "Inicio"\n  flow\n  a -> b')).toMatchObject({ title: 'Tienda', format: 'json', content: { type: 'pages' } });
  });

  it('refuses a text that reads but cannot be drawn', async () => {
    await expect(docOfText('flow\na [size: huge]')).rejects.toThrow(/Línea 2: ./);
    await expect(docOfText('flow format 99\na -> b')).rejects.toThrow(/no se creó nada/);
    await expect(docOfText(' ')).rejects.toThrow(/no se creó nada/);
  });
});
