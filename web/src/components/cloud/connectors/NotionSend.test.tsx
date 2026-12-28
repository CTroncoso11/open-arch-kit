// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useCallback, useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cloud, type Connection, type ConnectorLink, type SendTarget } from '../../../api/cloud';
import { json, setupDom, type FetchCall } from '../../../test/setup-dom';
import { collabTexts } from '../../../../../src/i18n/collab.ts';
import { cloudTexts } from '../../../../../src/i18n/cloud.ts';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';
import { NotionSend } from './NotionSend';

setupDom();

const t = connectorsTexts();
const s = t.send;
const common = collabTexts().common;
const CONFIRM = collabTexts().team.confirm;
const LOST = cloudTexts().connections.lost;

const CONNECTED: Connection = { provider: 'notion', connected: true, workspace: 'Tienda Roble' };
const DISCONNECTED: Connection = { provider: 'notion', connected: false, workspace: null };
const LINK: ConnectorLink = { token: 'conn1234', url: 'http://oak.test/e/conn1234', sites: ['notion'] };
const P1: SendTarget = { id: 'p1', title: 'Arquitectura de la tienda', icon: '📚', url: 'https://notion.so/p1' };
const P2: SendTarget = { id: 'p2', title: '', icon: null, url: null };

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

function serve(handler: (call: FetchCall) => Response | Promise<Response>): FetchCall[] {
  const calls: FetchCall[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const raw = init?.body;
      const call: FetchCall = { url: urlOf(input), method: init?.method ?? 'GET', body: typeof raw === 'string' ? JSON.parse(raw) : undefined };
      calls.push(call);
      return handler(call);
    }),
  );
  return calls;
}

const queryOf = (url: string): string => new URL(url, 'http://oak.test').searchParams.get('q') ?? '';
const targetCalls = (calls: FetchCall[]): FetchCall[] => calls.filter((call) => call.url.startsWith('/api/cloud/connections/notion/targets'));
const sendCalls = (calls: FetchCall[]): FetchCall[] => calls.filter((call) => call.url === '/api/cloud/docs/d1/send' && call.method === 'POST');

const noop = (): void => undefined;

interface HarnessProps {
  initialConnection?: Connection;
  initialLink?: ConnectorLink;
  onCloseSpy?: (lost: boolean) => void;
  onLinkSpy?: (link: ConnectorLink) => void;
  onSeeLink?: () => void;
}

/** What the tab keeps for the panel. «Volver de Notion» is what a reading of the connection does. */
function Harness({ initialConnection = CONNECTED, initialLink, onCloseSpy = noop, onLinkSpy = noop, onSeeLink = noop }: HarnessProps) {
  const [connection, setConnection] = useState(initialConnection);
  const [lost, setLost] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [link, setLink] = useState(initialLink);
  const [sending, setSending] = useState({ busy: false, error: '' });
  const [sentIds, setSentIds] = useState<string[]>([]);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const close = useCallback(
    (gone: boolean): void => {
      setConnection(DISCONNECTED);
      setLost(gone);
      onCloseSpy(gone);
    },
    [onCloseSpy],
  );
  return (
    <>
      <NotionSend
        docId="d1"
        title="Pedidos"
        compact={false}
        onBack={noop}
        headingRef={headingRef}
        notion={{ lost, waiting, wait: setWaiting, close }}
        connection={connection}
        status=""
        copy={{ label: t.copyLink, busy: false, start: noop, reset: noop }}
        link={link}
        onLink={(next) => {
          setLink(next);
          onLinkSpy(next);
        }}
        onSeeLink={onSeeLink}
        sending={sending}
        onSending={setSending}
        sentIds={sentIds}
        onSent={(page) => setSentIds((prev) => [...prev, page.id])}
        picture={undefined}
        failed={false}
      />
      <button type="button" onClick={() => setConnection({ ...CONNECTED })}>
        Volver de Notion
      </button>
    </>
  );
}

describe('NotionSend', () => {
  it('shows the connected workspace, its pages and nothing picked at the start', async () => {
    const calls = serve(({ url }) => {
      if (url.startsWith('/api/cloud/connections/notion/targets')) return json([P1, P2]);
      return new Response('inesperado', { status: 500 });
    });
    const user = userEvent.setup();
    render(<Harness />);

    expect(await screen.findByRole('radiogroup', { name: s.pages })).toBeTruthy();
    expect(screen.getByRole('heading', { name: t.names.notion })).toBeTruthy();
    expect(screen.getByText(s.connectedTo('Tienda Roble'))).toBeTruthy();
    expect(screen.getByRole('button', { name: s.disconnect })).toBeTruthy();
    const search = screen.getByRole('searchbox', { name: s.search });
    expect(search.getAttribute('placeholder')).toBe(s.search);
    expect(targetCalls(calls)).toHaveLength(1);
    expect(queryOf(targetCalls(calls)[0]?.url ?? '')).toBe('');

    expect(screen.getByText('📚')).toBeTruthy();
    expect(screen.getByText(P1.title)).toBeTruthy();
    expect(screen.getByText(s.untitled)).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(2);
    expect(radios.every((radio) => !(radio instanceof HTMLInputElement && radio.checked))).toBe(true);
    expect(screen.getByText(s.pickOne)).toBeTruthy();
    expect(screen.getByText(s.publicRest)).toBeTruthy();
    const send = screen.getByRole('button', { name: s.send });
    expect(send.getAttribute('aria-disabled')).toBe('true');
    await user.click(send);
    expect(sendCalls(calls)).toHaveLength(0);
  });

  it('shows the plain connected label when the workspace has no name', async () => {
    serve(({ url }) => (url.startsWith('/api/cloud/connections/notion/targets') ? json([P1]) : json({}, 500)));
    render(<Harness initialConnection={{ provider: 'notion', connected: true, workspace: null }} />);
    expect(await screen.findByText(s.connected)).toBeTruthy();
    expect(screen.queryByText(/^Conectado a /)).toBeNull();
  });

  it('searches 300 ms after typing, drops the older answer and keeps the picked page only if it is still listed', async () => {
    const resolvers: Record<string, (response: Response) => void> = {};
    const calls = serve(({ url }) => {
      if (!url.startsWith('/api/cloud/connections/notion/targets')) return new Response('inesperado', { status: 500 });
      const query = queryOf(url);
      if (!query) return json([P1, P2]);
      return new Promise<Response>((resolve) => {
        resolvers[query] = resolve;
      });
    });
    const user = userEvent.setup();
    render(<Harness />);
    const group = await screen.findByRole('radiogroup', { name: s.pages });
    await user.click(within(group).getByRole('radio', { name: /Arquitectura de la tienda/ }));
    expect(screen.getByText(s.target(P1.title))).toBeTruthy();

    const search = screen.getByRole('searchbox', { name: s.search });
    fireEvent.change(search, { target: { value: 'Guia' } });
    expect(targetCalls(calls)).toHaveLength(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(targetCalls(calls)).toHaveLength(1);
    await waitFor(() => expect(resolvers.Guia).toBeDefined());

    fireEvent.change(search, { target: { value: 'Gui' } });
    await waitFor(() => expect(resolvers.Gui).toBeDefined());
    await act(async () => {
      resolvers.Gui?.(json([{ ...P1, id: 'p3', title: 'Guia del equipo' }]));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByText('Guia del equipo')).toBeTruthy());
    expect(screen.queryByText(P1.title)).toBeNull();
    expect(screen.getByText(s.pickOne)).toBeTruthy();
    expect(screen.getAllByRole('radio').every((radio) => !(radio instanceof HTMLInputElement && radio.checked))).toBe(true);

    await act(async () => {
      resolvers.Guia?.(json([{ ...P1, id: 'p4', title: 'Arquitectura vieja' }]));
      await Promise.resolve();
    });
    await waitFor(() => expect(screen.queryByText('Arquitectura vieja')).toBeNull());
    expect(screen.getByText('Guia del equipo')).toBeTruthy();
  });

  it('keeps the picked page on refresh if it is still there and clears it when it is gone', async () => {
    let pages: SendTarget[] = [P1, P2];
    const calls = serve(({ url }) => (url.startsWith('/api/cloud/connections/notion/targets') ? json(pages) : new Response('inesperado', { status: 500 })));
    const user = userEvent.setup();
    render(<Harness />);
    const group = await screen.findByRole('radiogroup', { name: s.pages });
    await user.click(within(group).getByRole('radio', { name: /Arquitectura de la tienda/ }));
    expect(screen.getByText(s.target(P1.title))).toBeTruthy();

    await user.click(screen.getByRole('button', { name: s.refresh }));
    await waitFor(() => expect(targetCalls(calls)).toHaveLength(2));
    expect(screen.getByRole('radio', { name: /Arquitectura de la tienda/ })).toHaveProperty('checked', true);

    pages = [P2];
    await user.click(screen.getByRole('button', { name: s.refresh }));
    await waitFor(() => expect(targetCalls(calls)).toHaveLength(3));
    await waitFor(() => expect(screen.queryByRole('radio', { name: /Arquitectura de la tienda/ })).toBeNull());
    expect(screen.getAllByRole('radio').every((radio) => !(radio instanceof HTMLInputElement && radio.checked))).toBe(true);
    expect(screen.getByText(s.pickOne)).toBeTruthy();
  });

  it('says when a search has no match', async () => {
    serve(({ url }) => {
      if (!url.startsWith('/api/cloud/connections/notion/targets')) return new Response('inesperado', { status: 500 });
      return queryOf(url) ? json([]) : json([P1]);
    });
    render(<Harness />);
    const search = await screen.findByRole('searchbox', { name: s.search });
    fireEvent.change(search, { target: { value: '  zzz  ' } });
    expect(await screen.findByText(s.noMatch('zzz'), undefined, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('shows the empty workspace help, refreshes and chooses pages again', async () => {
    const calls = serve(({ url }) => (url.startsWith('/api/cloud/connections/notion/targets') ? json([]) : new Response('inesperado', { status: 500 })));
    const open = vi.fn<(url: string, target?: string) => object | null>();
    vi.stubGlobal('open', open);
    open.mockReturnValue({});
    const user = userEvent.setup();
    render(<Harness />);

    expect(await screen.findByText(s.emptyTitle)).toBeTruthy();
    expect(screen.getByText(s.emptyText)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: s.refresh }));
    await waitFor(() => expect(targetCalls(calls)).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: s.choosePages }));
    expect(open).toHaveBeenCalledWith(cloud.connectionUrl('notion'), '_blank');
  });

  it('sends once, disables while sending, shows the sent state and goes back to the list with the search focused', async () => {
    let resolveSend!: (response: Response) => void;
    const pendingSend = new Promise<Response>((resolve) => {
      resolveSend = resolve;
    });
    const calls = serve(({ url }) => {
      if (url.startsWith('/api/cloud/connections/notion/targets')) return json([P1, P2]);
      if (url === '/api/cloud/docs/d1/send') return pendingSend;
      return new Response('inesperado', { status: 500 });
    });
    const onLinkSpy = vi.fn<(link: ConnectorLink) => void>();
    const user = userEvent.setup();
    render(<Harness onLinkSpy={onLinkSpy} />);
    const group = await screen.findByRole('radiogroup', { name: s.pages });
    await user.click(within(group).getByRole('radio', { name: /Arquitectura de la tienda/ }));
    expect(screen.getByText(s.target(P1.title))).toBeTruthy();

    const send = screen.getByRole('button', { name: s.send });
    expect(send.getAttribute('aria-disabled')).toBe('false');
    await user.click(send);
    expect(screen.getByRole('button', { name: s.sending }).getAttribute('aria-disabled')).toBe('true');
    await user.click(screen.getByRole('button', { name: s.sending }));
    expect(sendCalls(calls)).toHaveLength(1);
    expect(sendCalls(calls)[0]?.body).toEqual({ provider: 'notion', target: P1.id });

    await act(async () => {
      resolveSend(json(LINK));
      await pendingSend;
    });
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(s.sent(P1.title)));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: t.names.notion }));
    expect(onLinkSpy).toHaveBeenCalledWith(LINK);
    expect(screen.getByRole('img', { name: t.sketch(t.names.notion) })).toBeTruthy();
    expect(screen.getByText(s.sentNote)).toBeTruthy();
    const open = screen.getByRole('link', { name: s.open });
    expect(open.getAttribute('href')).toBe(P1.url);
    expect(open.getAttribute('target')).toBe('_blank');
    expect(screen.queryByRole('radiogroup')).toBeNull();

    await user.click(screen.getByRole('button', { name: s.another }));
    const search = screen.getByRole('searchbox', { name: s.search });
    expect(document.activeElement).toBe(search);
    const back = await screen.findByRole('radiogroup', { name: s.pages });
    expect(within(back).getByRole('radio', { name: /Arquitectura de la tienda/ }).closest('label')?.textContent).toContain(s.alreadySent);
    expect(screen.getAllByRole('radio').every((radio) => !(radio instanceof HTMLInputElement && radio.checked))).toBe(true);
    expect(screen.getByText(s.pickOne)).toBeTruthy();
    await user.click(within(back).getByRole('radio', { name: /Arquitectura de la tienda/ }));
    expect(screen.getByText(s.again(P1.title))).toBeTruthy();
  });

  it('sends an untitled page and hides the open link without a url', async () => {
    serve(({ url }) => {
      if (url.startsWith('/api/cloud/connections/notion/targets')) return json([P2]);
      if (url === '/api/cloud/docs/d1/send') return json(LINK);
      return new Response('inesperado', { status: 500 });
    });
    const user = userEvent.setup();
    render(<Harness />);
    const radio = await screen.findByRole('radio', { name: s.untitled });
    await user.click(radio);
    expect(screen.getByText(s.target(s.untitled))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: s.send }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(s.sent(s.untitled)));
    expect(screen.queryByRole('link', { name: s.open })).toBeNull();
  });

  it('shows the existing link notice and its button', async () => {
    serve(({ url }) => (url.startsWith('/api/cloud/connections/notion/targets') ? json([P1]) : new Response('inesperado', { status: 500 })));
    const onSeeLink = vi.fn<() => void>();
    const user = userEvent.setup();
    render(<Harness initialLink={LINK} onSeeLink={onSeeLink} />);
    await screen.findByRole('radiogroup');
    expect(screen.getByText(t.publicExists)).toBeTruthy();
    expect(screen.queryByText(s.publicRest)).toBeNull();
    await user.click(screen.getByRole('button', { name: t.seeLink }));
    expect(onSeeLink).toHaveBeenCalledTimes(1);
  });

  it('turns the page into not connected with the message when the permission is lost on send', async () => {
    serve(({ url }) => {
      if (url.startsWith('/api/cloud/connections/notion/targets')) return json([P1]);
      if (url === '/api/cloud/docs/d1/send') return json({ message: LOST }, 409);
      return new Response('inesperado', { status: 500 });
    });
    const onCloseSpy = vi.fn<(lost: boolean) => void>();
    const user = userEvent.setup();
    render(<Harness onCloseSpy={onCloseSpy} />);
    await user.click(await screen.findByRole('radio', { name: /Arquitectura de la tienda/ }));
    await user.click(screen.getByRole('button', { name: s.send }));
    expect((await screen.findByRole('alert')).textContent).toBe(LOST);
    expect(screen.getByRole('button', { name: s.connectAgain })).toBeTruthy();
    expect(screen.getByText(s.connectHow)).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(onCloseSpy).toHaveBeenCalledWith(true);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: s.connectAgain }));
  });

  it('turns the page into not connected when the permission is lost while listing pages', async () => {
    serve(({ url }) => {
      if (!url.startsWith('/api/cloud/connections/notion/targets')) return new Response('inesperado', { status: 500 });
      return queryOf(url) ? json({ message: LOST }, 409) : json([P1]);
    });
    render(<Harness />);
    await screen.findByRole('radio', { name: /Arquitectura de la tienda/ });
    fireEvent.change(screen.getByRole('searchbox', { name: s.search }), { target: { value: 'otra' } });
    expect((await screen.findByRole('alert', undefined, { timeout: 2000 })).textContent).toBe(LOST);
    expect(screen.getByRole('button', { name: s.connectAgain })).toBeTruthy();
  });

  it('keeps the list, the search and the picked page when another error happens', async () => {
    const calls = serve(({ url }) => {
      if (url.startsWith('/api/cloud/connections/notion/targets')) return json([P1, P2]);
      if (url === '/api/cloud/docs/d1/send') return json({ message: 'Notion no dejó agregar el diagrama.' }, 422);
      return new Response('inesperado', { status: 500 });
    });
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByRole('radiogroup', { name: s.pages });
    await user.type(screen.getByRole('searchbox', { name: s.search }), 'Arq');
    await waitFor(() => expect(targetCalls(calls)).toHaveLength(2));
    const group = screen.getByRole('radiogroup', { name: s.pages });
    await user.click(within(group).getByRole('radio', { name: /Arquitectura de la tienda/ }));
    await user.click(screen.getByRole('button', { name: s.send }));
    expect((await screen.findByRole('alert')).textContent).toBe('Notion no dejó agregar el diagrama.');
    expect(screen.getByRole('searchbox', { name: s.search })).toHaveProperty('value', 'Arq');
    expect(screen.getByRole('radio', { name: /Arquitectura de la tienda/ })).toHaveProperty('checked', true);
    expect(screen.getByText(s.target(P1.title))).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('keeps the list, the search and the picked page when a search fails', async () => {
    serve(({ url }) => {
      if (!url.startsWith('/api/cloud/connections/notion/targets')) return new Response('inesperado', { status: 500 });
      return queryOf(url) ? json({ message: 'Notion no responde.' }, 502) : json([P1, P2]);
    });
    const user = userEvent.setup();
    render(<Harness />);
    const group = await screen.findByRole('radiogroup', { name: s.pages });
    await user.click(within(group).getByRole('radio', { name: /Arquitectura de la tienda/ }));
    const search = screen.getByRole('searchbox', { name: s.search });
    await user.type(search, 'otra');
    expect((await screen.findByRole('alert', undefined, { timeout: 2000 })).textContent).toBe('Notion no responde.');
    expect(search).toHaveProperty('value', 'otra');
    expect(screen.getByRole('radio', { name: /Arquitectura de la tienda/ })).toHaveProperty('checked', true);
    expect(screen.getByText(s.target(P1.title))).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });

  it('asks before disconnecting, closes the question with Escape and returns the focus, then disconnects', async () => {
    const calls = serve(({ url, method }) => {
      if (url.startsWith('/api/cloud/connections/notion/targets')) return json([P1]);
      if (url === '/api/cloud/connections/notion' && method === 'DELETE') return new Response(null, { status: 204 });
      return new Response('inesperado', { status: 500 });
    });
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByRole('radio', { name: /Arquitectura de la tienda/ });
    const disconnectButton = screen.getByRole('button', { name: s.disconnect });
    await user.click(disconnectButton);
    let question = screen.getByRole('group', { name: CONFIRM });
    expect(within(question).getByText(s.disconnectAsk)).toBeTruthy();
    expect(within(question).getByRole('button', { name: common.cancel })).toBeTruthy();
    expect(within(question).getByRole('button', { name: s.disconnectYes })).toBeTruthy();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group', { name: CONFIRM })).toBeNull();
    expect(document.activeElement).toBe(disconnectButton);
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(0);

    await user.click(disconnectButton);
    question = screen.getByRole('group', { name: CONFIRM });
    await user.click(within(question).getByRole('button', { name: common.cancel }));
    expect(screen.queryByRole('group', { name: CONFIRM })).toBeNull();
    expect(document.activeElement).toBe(disconnectButton);

    await user.click(disconnectButton);
    question = screen.getByRole('group', { name: CONFIRM });
    await user.click(within(question).getByRole('button', { name: s.disconnectYes }));
    await waitFor(() => expect(calls.some((call) => call.method === 'DELETE' && call.url === '/api/cloud/connections/notion')).toBe(true));
    expect(await screen.findByRole('button', { name: s.connect })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(s.disconnected);
  });

  it('works in strict mode, where React runs each effect twice', async () => {
    serve(() => json([P1]));
    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    );
    expect(await screen.findByRole('radio', { name: /Arquitectura/ })).toBeTruthy();
  });

  it.each([
    ['the answer is lost', (): Response => { throw new TypeError('Failed to fetch'); }],
    ['the server breaks', () => json({ message: 'Internal server error' }, 500)],
    ['the answer cannot be read', () => json({ ok: true })],
  ])('tells the person to look at the page first when %s', async (_name, answer) => {
    const calls = serve(({ url }) => (url.endsWith('/send') ? answer() : json([P1])));
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(await screen.findByRole('radio', { name: /Arquitectura/ }));
    await user.click(screen.getByRole('button', { name: s.send }));
    expect((await screen.findByRole('alert')).textContent).toBe(cloudTexts().connections.unsure);
    expect(screen.queryByText(s.sent(P1.title))).toBeNull();
    expect(screen.getByRole('radio', { name: /Arquitectura/ })).toHaveProperty('checked', true);
    expect(sendCalls(calls)).toHaveLength(1);
  });

  it('can try again when the first list of pages fails', async () => {
    let fails = true;
    serve(() => (fails ? json({ message: 'Notion no responde.' }, 502) : json([P1])));
    const user = userEvent.setup();
    render(<Harness />);
    expect((await screen.findByRole('alert')).textContent).toBe('Notion no responde.');
    expect(screen.queryByText(s.searching)).toBeNull();
    fails = false;
    await user.click(screen.getByRole('button', { name: s.refresh }));
    expect(await screen.findByRole('radio', { name: /Arquitectura/ })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says no match only for the search that was answered', async () => {
    serve(({ url }) => json(queryOf(url) ? [] : [P1]));
    render(<Harness />);
    const search = await screen.findByRole('searchbox', { name: s.search });
    await screen.findByRole('radio');
    fireEvent.change(search, { target: { value: 'zzz' } });
    await screen.findByText(s.noMatch('zzz'), undefined, { timeout: 2000 });
    fireEvent.change(search, { target: { value: 'zz' } });
    expect(screen.queryByText(s.noMatch('zz'))).toBeNull();
    expect(screen.getByRole('button', { name: s.refresh })).toBeTruthy();
    await screen.findByText(s.noMatch('zz'), undefined, { timeout: 2000 });
  });

  it('keeps the focus in the panel when the button that had it goes away', async () => {
    let pages: SendTarget[] = [];
    serve(() => json(pages));
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText(s.emptyTitle);
    pages = [P1];
    await user.click(screen.getByRole('button', { name: s.refresh }));
    await screen.findByRole('radio', { name: /Arquitectura/ });
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: s.search }));
  });

  it('waits beside the empty list and reads the pages again after coming back from Notion', async () => {
    vi.stubGlobal('open', () => ({}));
    let pages: SendTarget[] = [];
    serve(() => json(pages));
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByText(s.emptyTitle);
    await user.click(screen.getByRole('button', { name: s.choosePages }));
    expect(screen.getByText(s.waiting)).toBeTruthy();
    pages = [P1];
    await user.click(screen.getByRole('button', { name: 'Volver de Notion' }));
    expect(await screen.findByRole('radio', { name: /Arquitectura/ })).toBeTruthy();
    expect(screen.queryByText(s.waiting)).toBeNull();
  });

  it('keeps the search and the picked page when the permission is lost and given again, and forgets them on disconnect', async () => {
    vi.stubGlobal('open', () => ({}));
    let gone = true;
    const calls = serve(({ url, method }) => {
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (url.endsWith('/send')) return gone ? json({ message: LOST }, 409) : json(LINK);
      return json([P1, P2]);
    });
    const user = userEvent.setup();
    render(<Harness />);
    await screen.findByRole('radiogroup');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Arq' } });
    await waitFor(() => expect(targetCalls(calls)).toHaveLength(2));
    await user.click(await screen.findByRole('radio', { name: /Arquitectura/ }));
    await user.click(screen.getByRole('button', { name: s.send }));
    await user.click(await screen.findByRole('button', { name: s.connectAgain }));
    gone = false;
    const back = screen.getByRole('button', { name: 'Volver de Notion' });
    await user.click(back);
    expect(await screen.findByRole('radio', { name: /Arquitectura/ })).toHaveProperty('checked', true);
    expect(screen.getByRole('searchbox')).toHaveProperty('value', 'Arq');
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(screen.getByRole('button', { name: s.disconnect }));
    await user.click(screen.getByRole('button', { name: s.disconnectYes }));
    const connect = await screen.findByRole('button', { name: s.connect });
    expect(document.activeElement).toBe(connect);
    await user.click(back);
    expect(await screen.findByRole('radio', { name: /Arquitectura/ })).toHaveProperty('checked', false);
    expect(screen.getByRole('searchbox')).toHaveProperty('value', '');
  });

  it('does not disconnect in the middle of a sending', async () => {
    let answer: (response: Response) => void = noop;
    serve(({ url }) => (url.endsWith('/send') ? new Promise<Response>((resolve) => (answer = resolve)) : json([P1])));
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(await screen.findByRole('radio', { name: /Arquitectura/ }));
    await user.click(screen.getByRole('button', { name: s.send }));
    await user.click(screen.getByRole('button', { name: s.disconnect }));
    expect(screen.queryByRole('group', { name: CONFIRM })).toBeNull();
    await act(async () => answer(json(LINK)));
    expect(await screen.findByText(s.sent(P1.title))).toBeTruthy();
  });

  it('shortens a very long title in the sentences and keeps quotes as they are', async () => {
    const long = { ...P1, title: `Plan "A" <b> ${'muy largo '.repeat(40)}` };
    serve(() => json([long]));
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(await screen.findByRole('radio'));
    const sentence = screen.getByText(/^Se agrega al final de/).textContent ?? '';
    expect(sentence).toContain('Plan "A" <b> muy largo');
    expect(sentence.endsWith('…».')).toBe(true);
    expect(sentence.length).toBeLessThan(100);
  });

  it('closes only the question when the dialog is asked to close, as the way back of a phone does', async () => {
    serve(() => json([P1]));
    const user = userEvent.setup();
    const onCancel = vi.fn<() => void>();
    render(
      <dialog open onCancel={onCancel}>
        <Harness />
      </dialog>,
    );
    await user.click(await screen.findByRole('button', { name: s.disconnect }));
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.queryByRole('group', { name: CONFIRM })).toBeNull();
  });
});
