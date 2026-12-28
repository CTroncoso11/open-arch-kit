// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRequest } from '../../../../src/connect/contract.ts';
import { resetPanelDataCache } from '../../api/client';
import { useMode } from '../../sync/mode';
import { json, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { CloudApp } from './CloudApp';
import { useCloud } from './state';

vi.mock('../../sync/session', () => ({ openCloudDoc: vi.fn(), closeCloudDoc: vi.fn(), readLocalCopy: vi.fn(), connectAhead: vi.fn(), AHEAD_MS: 15_000 }));
const leaveTo = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('./route', async (original) => ({ ...(await original<typeof import('./route')>()), leaveTo }));

setupDom();

const ANA = { id: 'u1', name: 'Ana', kind: 'google' };
const GUEST = { id: 'u2', name: 'Invitado', kind: 'guest' };
const CLAUDE: AppRequest = { app: 'Claude', site: 'claude.ai', returnsTo: 'claude.ai', isLocal: false };
const HASH = '#/a/req-1';
const PATH = '/api/cloud/app-requests/req-1';
const BACK = 'https://claude.ai/api/mcp/auth_callback?code=c1&state=s1';
const REFUSED = 'https://claude.ai/api/mcp/auth_callback?error=access_denied&state=s1';

const withRequest = (me: object | 'none', found: () => Response = () => json(CLAUDE), approved: () => Response = () => json({ redirect: BACK })): FetchCall[] =>
  stubFetch(({ url, method }) => {
    if (url === '/api/cloud/me') return me === 'none' ? json({ message: 'Sin sesión' }, 401) : json(me);
    if (url === PATH) return method === 'DELETE' ? json({ redirect: REFUSED }) : found();
    if (url === `${PATH}/approve` && method === 'POST') return approved();
    if (url === '/api/cloud/docs' || url === '/api/cloud/teams') return json([]);
    return notFound();
  });

const open = () => render(<CloudApp workbench={<p>lienzo</p>} />);
const button = (name: string) => screen.findByRole('button', { name });
const press = async (name: string): Promise<void> => {
  const found = await button(name);
  act(() => found.click());
};

beforeEach(() => {
  resetPanelDataCache();
  sessionStorage.clear();
  leaveTo.mockClear();
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: undefined, docs: [], listed: false, listError: '', current: undefined });
  location.hash = HASH;
});

describe('an app of the internet that asks to come in', () => {
  it('shows who asks, what it can do and for which account, and lets it in only with a press', async () => {
    const calls = withRequest(ANA);
    open();
    const approve = await button('Autorizar');
    expect(screen.getByRole('heading', { name: 'Claude quiere usar tus diagramas de Oak.' })).toBeTruthy();
    expect(screen.getByText('El sitio claude.ai responde por esta app.')).toBeTruthy();
    expect(screen.getByText('Borrar un diagrama ni compartirlo: eso lo haces tú')).toBeTruthy();
    expect(screen.getByText('Tu cuenta de Oak: Ana')).toBeTruthy();
    expect(calls.some(({ method }) => method === 'POST')).toBe(false);
    act(() => approve.click());
    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(BACK));
    expect(screen.getByRole('status').textContent).toBe('Listo. Volviendo a la app…');
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
  });

  it('warns when nobody answers for the name of the app', async () => {
    withRequest(ANA, () => json({ app: 'Claude', returnsTo: 'localhost', isLocal: true }));
    open();
    expect(await screen.findByText(/Oak no puede comprobar quién hizo esta app/)).toBeTruthy();
    expect(screen.getByText(/localhost, un programa de este computador/)).toBeTruthy();
    expect(screen.queryByText(/responde por esta app/)).toBeNull();
  });

  it('goes back to the app with a no when the person cancels', async () => {
    const calls = withRequest(ANA);
    open();
    await press('Cancelar');
    await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(REFUSED));
    expect(calls.some(({ method }) => method === 'POST')).toBe(false);
  });

  it('asks to sign in first, and comes back to the request after a login that returns to the start', async () => {
    withRequest('none');
    const { unmount } = open();
    await button('Continuar como invitado');
    unmount();
    location.hash = '';
    useCloud.setState({ user: undefined });
    withRequest(ANA);
    open();
    expect(await button('Autorizar')).toBeTruthy();
    expect(location.hash).toBe(HASH);
  });

  it('sends a guest to Google and remembers the request', async () => {
    withRequest(GUEST);
    open();
    const link = await screen.findByRole('link', { name: 'Entrar con Google' });
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
    link.addEventListener('click', (event) => event.preventDefault());
    act(() => link.click());
    expect(sessionStorage.getItem('oak-connect')).toBe(HASH);
  });

  it('lets a guest answer where there is no Google login', async () => {
    useMode.setState({ google: false });
    withRequest(GUEST);
    open();
    expect(await button('Autorizar')).toBeTruthy();
  });

  it('says when the request is no longer good, and offers the way out', async () => {
    withRequest(ANA, () => json({ message: 'Este permiso venció o ya se usó.' }, 404));
    open();
    expect((await screen.findByRole('alert')).textContent).toBe('Este permiso venció o ya se usó.');
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
    await press('Volver a tus diagramas');
    expect(location.hash).toBe('#/');
  });

  it('stays on the page when the answer fails', async () => {
    withRequest(ANA, undefined, () => json({ message: 'Este permiso venció o ya se usó.' }, 404));
    open();
    await press('Autorizar');
    expect((await screen.findByRole('alert')).textContent).toBe('Este permiso venció o ya se usó.');
    expect(leaveTo).not.toHaveBeenCalled();
  });

  it('never follows an answer that is not a web address', async () => {
    withRequest(ANA, undefined, () => json({ redirect: 'javascript:alert(1)' }));
    open();
    await press('Autorizar');
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(leaveTo).not.toHaveBeenCalled();
  });
});
