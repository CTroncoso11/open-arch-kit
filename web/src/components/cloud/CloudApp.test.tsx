// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudDoc } from '../../api/cloud';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { CloudDocRef, OpenOptions } from '../../sync/session';
import { useDoc } from '../../store/doc';
import { useWorkspace } from '../../store/workspace';
import { useMode } from '../../sync/mode';
import { panelDataUrl, resetPanelDataCache } from '../../api/client';
import { json, notFound, setupDom, stubFetch, type FetchCall } from '../../test/setup-dom';
import { NoticeSlot } from '../shell/isles/places';
import { openAhead } from './ahead';
import { CloudApp } from './CloudApp';
import { useCloud } from './state';

const session = vi.hoisted(() => ({
  openCloudDoc: vi.fn(async (_doc: CloudDocRef, _options?: OpenOptions): Promise<void> => undefined),
  closeCloudDoc: vi.fn(),
  readLocalCopy: vi.fn(async (): Promise<JsonObject | undefined> => undefined),
  connectAhead: vi.fn(),
  AHEAD_MS: 15_000,
}));

vi.mock('../../sync/session', () => session);

setupDom();

const ANA = { id: 'u1', name: 'Ana', kind: 'guest' };
const DOC: CloudDoc = { id: 'd1', title: 'Pedidos', format: 'oak', kind: 'flow', updatedAt: '2026-12-17T10:00:00Z', expiresAt: new Date(Date.now() + 2.5 * 86_400_000).toISOString(), role: 'comment' };

function server(me: object | 'none' = ANA): FetchCall[] {
  return stubFetch(({ url, method }) => {
    if (url === '/api/cloud/me') return me === 'none' ? json({ message: 'Sin sesión' }, 401) : json(me);
    if (url === '/api/cloud/docs/d1') return json(DOC);
    if (url === '/api/cloud/docs') return json([DOC]);
    if (url === '/api/cloud/links/tok/open' && method === 'POST') return json({ docId: 'd1', role: 'comment' });
    if (url === '/api/cloud/docs/d1/claim' && method === 'POST') return json({});
    if (url === panelDataUrl('vocab/es.json')) return json({ tech: [], icons: [], enums: {} });
    return notFound();
  });
}

/** The workbench holds the stack where the notices of the shared document go. */
const WORKBENCH = (
  <>
    <p>lienzo</p>
    <NoticeSlot />
  </>
);

beforeEach(() => {
  resetPanelDataCache();
  vi.clearAllMocks();
  sessionStorage.clear();
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({ user: undefined, docs: [], listed: false, listError: '', current: undefined });
});

describe('an agent that waits for the user', () => {
  const REQUEST = { agents: ['claude', 'codex'], computer: 'MY-PC' };
  const withConnect = (me: object | 'none', find: () => Response = () => json(REQUEST)): FetchCall[] =>
    stubFetch(({ url, method }) => {
      if (url === '/api/cloud/me') return me === 'none' ? json({ message: 'Sin sesión' }, 401) : json(me);
      if (url === '/api/cloud/connect/ABCD-EFGH') return method === 'DELETE' ? new Response(null, { status: 204 }) : find();
      if (url === '/api/cloud/connect/ABCD-EFGH/approve') return new Response(null, { status: 204 });
      if (url === '/api/cloud/docs') return json([]);
      return notFound();
    });

  it('shows who asks, the code and the account, and lets it in only with a press', async () => {
    location.hash = '#/c/ABCD-EFGH';
    const calls = withConnect(ANA);
    render(<CloudApp workbench={WORKBENCH} />);
    const approve = await screen.findByRole('button', { name: 'Autorizar' });
    expect(screen.getByText('Pide entrar a tu cuenta: Claude Code y Codex, desde el computador MY-PC.')).toBeTruthy();
    expect(screen.getByText('ABCD-EFGH')).toBeTruthy();
    expect(screen.getByText('Tu cuenta: Ana')).toBeTruthy();
    expect(calls.some(({ method }) => method === 'POST')).toBe(false);
    act(() => approve.click());
    expect(await screen.findByText('Autorizado')).toBeTruthy();
    expect(calls.filter(({ method }) => method === 'POST').map(({ url }) => url)).toEqual(['/api/cloud/connect/ABCD-EFGH/approve']);
  });

  it('comes back to the code after a Google login, which returns to the start', async () => {
    location.hash = '#/c/ABCD-EFGH';
    withConnect('none');
    const { unmount } = render(<CloudApp workbench={WORKBENCH} />);
    await screen.findByRole('button', { name: 'Continuar como invitado' });
    unmount();
    location.hash = '';
    useCloud.setState({ user: undefined });
    withConnect(ANA);
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByRole('button', { name: 'Autorizar' })).toBeTruthy();
    expect(location.hash).toBe('#/c/ABCD-EFGH');
  });

  it('cancels, and says when the code is no longer good', async () => {
    location.hash = '#/c/ABCD-EFGH';
    const calls = withConnect(ANA);
    const { unmount } = render(<CloudApp workbench={WORKBENCH} />);
    const cancel = await screen.findByRole('button', { name: 'Cancelar' });
    act(() => cancel.click());
    await waitFor(() => expect(calls.some(({ method, url }) => method === 'DELETE' && url === '/api/cloud/connect/ABCD-EFGH')).toBe(true));
    unmount();
    location.hash = '#/c/ABCD-EFGH';
    withConnect(ANA, () => json({ error: 'Este código venció.' }, 404));
    render(<CloudApp workbench={WORKBENCH} />);
    expect((await screen.findByRole('alert')).textContent).toBe('Este código venció.');
    expect(screen.queryByRole('button', { name: 'Autorizar' })).toBeNull();
  });
});

describe('CloudApp', () => {
  it('shows the login screen without a session', async () => {
    server('none');
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByRole('button', { name: 'Continuar como invitado' })).toBeTruthy();
  });

  it('lists the documents on an empty hash', async () => {
    server();
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByRole('heading', { name: 'Tus diagramas' })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /Pedidos/ })).toBeTruthy();
  });

  it('opens #/d/<id> with the row the server gives', async () => {
    server();
    history.replaceState(null, '', '/#/d/d1');
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(session.openCloudDoc).toHaveBeenCalledWith({ id: 'd1', title: 'Pedidos', format: 'oak', role: 'comment', kind: 'flow' }, expect.objectContaining({ onTitle: expect.any(Function) }));
    expect(useCloud.getState().current?.id).toBe('d1');
    expect(await screen.findByText('Este diagrama compartido se borra en 3 días', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull();
  });

  it('offers the owner of an expiring document a way to download it from memory', async () => {
    stubFetch(({ url }) => (url === '/api/cloud/me' ? json(ANA) : url === '/api/cloud/docs/d1' ? json({ ...DOC, role: 'owner' }) : notFound()));
    useMode.setState({ google: false });
    history.replaceState(null, '', '/#/d/d1');
    const content = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };
    useDoc.setState({ file: 'd1.json', text: JSON.stringify(content) });
    const blobs: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((blob: Blob) => { blobs.push(blob); return 'blob:oak'; }) });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<CloudApp workbench={WORKBENCH} />);
    await screen.findByText('lienzo');
    expect(screen.getByText('Este diagrama se borra en 3 días', { exact: false })).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Descargar copia (.json)' });
    expect(screen.queryByRole('link', { name: 'Descargar copia (.json)' })).toBeNull();
    button.click();
    await waitFor(() => expect(click.mock.contexts).toHaveLength(1));
    const link = click.mock.contexts[0];
    if (!(link instanceof HTMLAnchorElement)) throw new Error('missing download link');
    expect(link.download).toBe('pedidos.json');
    expect(await blobs[0]?.text()).toBe(`${JSON.stringify(content, null, 2)}\n`);
  });

  it('closes the open document when the session ends', async () => {
    server();
    history.replaceState(null, '', '/#/d/d1');
    render(<CloudApp workbench={WORKBENCH} />);
    await screen.findByText('lienzo');
    session.closeCloudDoc.mockClear();
    act(() => useCloud.setState({ user: null, current: undefined }));
    expect(session.closeCloudDoc).toHaveBeenCalled();
  });

  it('opens a share link and goes to its document', async () => {
    const calls = server();
    history.replaceState(null, '', '/#/s/tok');
    render(<CloudApp workbench={WORKBENCH} />);
    await waitFor(() => expect(location.hash).toBe('#/d/d1'));
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(calls.find((c) => c.url.startsWith('/api/cloud/'))?.url).toBe('/api/cloud/links/tok/open');
    expect(session.openCloudDoc).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1' }), expect.anything());
  });

  it('a share link to a page goes to that page of its document', async () => {
    server();
    history.replaceState(null, '', '/#/s/tok?page=dos');
    render(<CloudApp workbench={WORKBENCH} />);
    await waitFor(() => expect(location.hash).toBe('#/d/d1?page=dos'));
    expect(await screen.findByText('lienzo')).toBeTruthy();
  });

  it.each([
    ['#/d/d1', ['/api/cloud/me', '/api/cloud/docs/d1']],
    ['#/s/tok', ['/api/cloud/links/tok/open', '/api/cloud/me', '/api/cloud/docs/d1']],
  ])('%s asked ahead: each request goes out once', async (hash, expected) => {
    const calls = server();
    history.replaceState(null, '', `/${hash}`);
    openAhead();
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByText('lienzo')).toBeTruthy();
    expect(session.connectAhead).toHaveBeenCalledExactlyOnceWith('d1');
    const urls = calls.map((c) => c.url);
    for (const url of expected) expect(urls.filter((u) => u === url)).toHaveLength(1);
  });

  it('a document asked ahead without a session is asked again after the login', async () => {
    let me: object | undefined;
    stubFetch(({ url }) => {
      if (url === '/api/cloud/auth/guest') me = ANA;
      if (!me) return json({ message: 'Sin sesión' }, 401);
      return url === '/api/cloud/me' ? json(me) : url === '/api/cloud/docs/d1' ? json(DOC) : json({});
    });
    history.replaceState(null, '', '/#/d/d1');
    openAhead();
    render(<CloudApp workbench={WORKBENCH} />);
    (await screen.findByRole('button', { name: 'Continuar como invitado' })).click();
    expect(await screen.findByText('lienzo')).toBeTruthy();
  });

  it('closes the document when going back to the list', async () => {
    server();
    history.replaceState(null, '', '/#/d/d1');
    render(<CloudApp workbench={WORKBENCH} />);
    await screen.findByText('lienzo');
    act(() => {
      history.replaceState(null, '', '/#/');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByRole('heading', { name: 'Tus diagramas' })).toBeTruthy();
    expect(session.closeCloudDoc).toHaveBeenCalled();
    expect(useCloud.getState().current).toBeUndefined();
  });

  it('claims the guest document remembered before the Google login', async () => {
    const calls = server({ ...ANA, kind: 'google' });
    sessionStorage.setItem('oak-claim', 'd1');
    render(<CloudApp workbench={WORKBENCH} />);
    await waitFor(() => expect(location.hash).toBe('#/d/d1'));
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/cloud/docs/d1/claim')).toBe(true);
    expect(sessionStorage.getItem('oak-claim')).toBeNull();
  });

  it('shows the server error when the document cannot be opened, and drops its browser copy', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('indexedDB', { deleteDatabase: (name: string) => deleted.push(name) });
    stubFetch(({ url }) => (url === '/api/cloud/me' ? json(ANA) : json({ message: 'No tienes acceso' }, 403)));
    history.replaceState(null, '', '/#/d/d9');
    render(<CloudApp workbench={WORKBENCH} />);
    expect((await screen.findByRole('alert')).textContent).toContain('No tienes acceso');
    expect(deleted).toContain('oak-d9');
  });

  it('loads the tech catalog in collaboration mode too', async () => {
    useWorkspace.setState({ vocab: undefined });
    const calls = server();
    render(<CloudApp workbench={WORKBENCH} />);
    await waitFor(() => expect(useWorkspace.getState().vocab).toEqual({ tech: [], icons: [], enums: {} }));
    expect(calls.some((c) => c.url === panelDataUrl('vocab/es.json'))).toBe(true);
  });

  it('gives the workbench the whole place, with no row for the banners', async () => {
    stubFetch(({ url }) => (url === '/api/cloud/me' ? json(ANA) : url === '/api/cloud/docs/d1' ? json({ ...DOC, expiresAt: null }) : notFound()));
    history.replaceState(null, '', '/#/d/d1');
    const { container } = render(<CloudApp workbench={WORKBENCH} />);
    expect((await screen.findByText('lienzo')).parentElement).toBe(container);
  });

  it('a rename pushed by the room retitles the open document and the list', async () => {
    server();
    history.replaceState(null, '', '/#/d/d1');
    render(<CloudApp workbench={WORKBENCH} />);
    await screen.findByText('lienzo');
    useCloud.setState({ docs: [DOC] });
    const onTitle = session.openCloudDoc.mock.calls.at(-1)?.[1]?.onTitle;
    if (!onTitle) throw new Error('sin onTitle');
    act(() => onTitle('Pedidos v2'));
    expect(useCloud.getState().current?.title).toBe('Pedidos v2');
    expect(useCloud.getState().docs[0]?.title).toBe('Pedidos v2');
  });

  it('a share link closes the document still open before following it', async () => {
    server();
    history.replaceState(null, '', '/#/d/d1');
    render(<CloudApp workbench={WORKBENCH} />);
    await screen.findByText('lienzo');
    session.closeCloudDoc.mockClear();
    act(() => {
      history.replaceState(null, '', '/#/s/gone');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(session.closeCloudDoc).toHaveBeenCalled();
    expect(useCloud.getState().current).toBeUndefined();
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudo abrir el link');
  });

  it('a failed open of another document leaves the previous one closed', async () => {
    stubFetch(({ url }) => (url === '/api/cloud/me' ? json(ANA) : url === '/api/cloud/docs/d1' ? json(DOC) : json({ message: 'No existe' }, 404)));
    vi.stubGlobal('indexedDB', { deleteDatabase: () => undefined });
    history.replaceState(null, '', '/#/d/d1');
    render(<CloudApp workbench={WORKBENCH} />);
    await screen.findByText('lienzo');
    session.closeCloudDoc.mockClear();
    act(() => {
      history.replaceState(null, '', '/#/d/d2');
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect((await screen.findByRole('alert')).textContent).toContain('No existe');
    expect(session.closeCloudDoc).toHaveBeenCalled();
  });

  it('offers the browser copy of a document that is gone before deleting it', async () => {
    const deleted: string[] = [];
    vi.stubGlobal('indexedDB', { deleteDatabase: (name: string) => deleted.push(name) });
    session.readLocalCopy.mockResolvedValueOnce({ type: 'flow', nodes: [{ id: 'a' }] });
    stubFetch(({ url }) => (url === '/api/cloud/me' ? json(ANA) : json({ message: 'El documento no existe' }, 404)));
    history.replaceState(null, '', '/#/d/d9');
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByRole('button', { name: 'Descargar la copia de este navegador' })).toBeTruthy();
    expect(session.readLocalCopy).toHaveBeenCalledWith('d9');
    expect(deleted).toContain('oak-d9');
  });

  it('a session the server forgot goes back to the login screen', async () => {
    stubFetch(({ url }) => (url === '/api/cloud/me' ? json(ANA) : json({ message: 'Sin sesión' }, 401)));
    history.replaceState(null, '', '/#/d/d1');
    render(<CloudApp workbench={WORKBENCH} />);
    expect(await screen.findByRole('button', { name: 'Continuar como invitado' })).toBeTruthy();
    expect(useCloud.getState().user).toBeNull();
  });
});
