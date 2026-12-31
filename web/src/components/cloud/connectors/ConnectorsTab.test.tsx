// @vitest-environment jsdom
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cloud, type CloudDoc, type Connection, type ShareLink } from '../../../api/cloud';
import { oakText } from '../../../spec/codec';
import { useDoc } from '../../../store/doc';
import { useMode } from '../../../sync/mode';
import { json, setupDom, stubFetch } from '../../../test/setup-dom';
import { useCloud } from '../state';
import { ConnectorsTab } from './ConnectorsTab';
import { noteText } from './obsidian';
import { SITES, takesLink } from './sites';
import { cloudTexts } from '../../../../../src/i18n/cloud.ts';
import { connectorsTexts } from '../../../../../src/i18n/connectors.ts';

const clip = vi.hoisted(() => ({
  texts: [] as string[],
  copyText: vi.fn<(text: string) => Promise<void>>(),
  copyTextLater: vi.fn<(text: Promise<string>) => Promise<void>>(),
}));

const fx = vi.hoisted(() => ({
  exportLocally: vi.fn<(request: unknown) => Promise<{ blob: Blob }>>(),
  copyExportPng: vi.fn<(choice: unknown) => Promise<void>>(),
  saveBlob: vi.fn<(blob: Blob, name: string) => void>(),
  newNoteUrl: vi.fn<(title: string) => string>(),
}));

vi.mock('../../../export/clipboard', () => ({
  copyText: clip.copyText,
  copyTextLater: clip.copyTextLater,
}));

vi.mock('../../../export/local/index', () => ({ exportLocally: fx.exportLocally }));

vi.mock('../../../export/actions', () => ({
  copyExportPng: fx.copyExportPng,
  saveBlob: fx.saveBlob,
  shownPage: () => useDoc.getState().page,
}));

vi.mock('../../../export/useExportPreview', () => ({
  useExportPreview: () => ({ url: undefined, loading: false, error: undefined }),
}));

/** jsdom goes nowhere but to another hash of the page. */
vi.mock('./obsidian', async (original) => ({ ...(await original<typeof import('./obsidian')>()), newNoteUrl: fx.newNoteUrl }));

setupDom();

const seeLink = vi.fn<() => void>();

const t = connectorsTexts();
const DOC: CloudDoc = { id: 'd1', title: 'Pedidos', format: 'json', kind: 'flow', updatedAt: '2026-12-18T10:00:00Z', expiresAt: null, role: 'owner' };
const LINK_URL = 'http://oak.test/e/t-new';

function siteOfBody(body: unknown): string {
  if (body && typeof body === 'object' && 'site' in body && typeof body.site === 'string') return body.site;
  return 'notion';
}

function server(options: { links?: ShareLink[]; put?: (body: unknown) => Response } = {}): void {
  stubFetch(({ url, method, body }) => {
    if (url === '/api/cloud/docs/d1/links' && method === 'GET') return json(options.links ?? []);
    if (url === '/api/cloud/docs/d1/connector-link' && method === 'PUT') {
      if (options.put) return options.put(body);
      return json({ token: 't-new', url: LINK_URL, sites: [siteOfBody(body)] });
    }
    return new Response('inesperado', { status: 500 });
  });
}

beforeEach(() => {
  clip.texts = [];
  clip.copyText.mockReset();
  clip.copyTextLater.mockReset();
  clip.copyText.mockImplementation(async (text) => {
    clip.texts.push(text);
  });
  clip.copyTextLater.mockImplementation(async (text) => {
    clip.texts.push(await text);
  });
  fx.exportLocally.mockReset();
  fx.copyExportPng.mockReset();
  fx.saveBlob.mockReset();
  fx.copyExportPng.mockResolvedValue(undefined);
  fx.newNoteUrl.mockReset().mockReturnValue('#nota');
  useMode.setState({ mode: 'cloud', google: true, guestDays: 7 });
  useCloud.setState({
    user: { id: 'u1', name: 'Ana', kind: 'google' },
    docs: [DOC],
    listed: true,
    listError: '',
    current: DOC,
    teams: [],
    space: null,
  });
  useDoc.setState({ file: undefined, text: '' });
});

async function openNav(): Promise<HTMLElement> {
  return screen.findByRole('navigation', { name: t.sites });
}

describe('ConnectorsTab', () => {
  it('shows the right text and action for every place', async () => {
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    for (const site of SITES) {
      await user.click(within(nav).getByRole('button', { name: t.names[site.id] }));
      expect(screen.getByRole('heading', { name: t.names[site.id] })).toBeTruthy();
      expect(screen.getByText(t.how[site.id])).toBeTruthy();
      expect(screen.getByText(t.looks[site.gives])).toBeTruthy();
      expect(screen.getByText(t.changes[site.gives])).toBeTruthy();
      if (site.id === 'confluence') expect(screen.getByText(t.confluenceNote)).toBeTruthy();
      else expect(screen.queryByText(t.confluenceNote)).toBeNull();
      if (site.id === 'notion' || site.id === 'confluence') expect(screen.getByRole('button', { name: t.copyLink })).toBeTruthy();
      if (site.id === 'web') expect(screen.getByRole('button', { name: t.copyHtml })).toBeTruthy();
      if (site.id === 'slack' || site.id === 'teams' || site.id === 'jira') {
        expect(screen.getByRole('button', { name: t.copyLink })).toBeTruthy();
        expect(screen.getByRole('button', { name: t.copyImage })).toBeTruthy();
      }
      if (site.id === 'github') {
        expect(screen.getByRole('button', { name: t.downloadSvg })).toBeTruthy();
        expect(screen.getByRole('button', { name: t.copyLine })).toBeTruthy();
      }
      if (site.id === 'obsidian') {
        expect(screen.getByRole('button', { name: t.openObsidian })).toBeTruthy();
        const install = screen.getByRole('link', { name: t.installPlugin });
        expect(install.getAttribute('href')).toBe('obsidian://show-plugin?id=oak-diagrams');
        expect(install.getAttribute('target')).toBeNull();
        const store = screen.getByRole('link', { name: t.pluginStore });
        expect(store.getAttribute('href')).toBe('https://community.obsidian.md/plugins/oak-diagrams');
        expect(store.getAttribute('target')).toBe('_blank');
      }
    }
  });

  it('shows the public notice beside every link place and says when a link exists', async () => {
    const user = userEvent.setup();
    server({ links: [{ token: 'conn1234', role: 'view', url: 'http://oak.test/e/conn1234', sites: ['notion'], expiresAt: null }] });
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    const places = SITES.filter((site) => takesLink(site.id));
    for (const site of places) {
      await user.click(within(nav).getByRole('button', { name: t.names[site.id] }));
      expect(screen.getByText(t.publicStrong)).toBeTruthy();
      expect(screen.queryByText(t.publicRest)).toBeNull();
      expect(screen.getByText(t.publicExists)).toBeTruthy();
      expect(screen.queryByRole('textbox', { name: t.text })).toBeNull();
      expect(screen.getByRole('status').textContent).toBe(site.id === 'notion' ? '' : t.chosen(t.names[site.id]));
    }
    seeLink.mockReset();
    await user.click(screen.getByRole('button', { name: t.seeLink }));
    expect(seeLink).toHaveBeenCalledTimes(1);
  });

  it('says why when the links cannot be read', async () => {
    stubFetch(() => json({ error: 'no luck' }, 500));
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(t.linksFailed('no luck')));
    expect(screen.queryByText(t.publicRest)).toBeNull();
  });

  it('says before the first copy that a link without expiry will be made', async () => {
    server();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await openNav();
    expect(screen.getByText(t.publicRest)).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.seeLink })).toBeNull();
  });

  it('copies a link, says copied, keeps focus and ignores a second click', async () => {
    let resolvePut!: (response: Response) => void;
    const pendingPut = new Promise<Response>((resolve) => {
      resolvePut = resolve;
    });
    let calls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/api/cloud/docs/d1/links') return json([]);
      if (url === '/api/cloud/docs/d1/connector-link') {
        calls++;
        return pendingPut;
      }
      return new Response('inesperado', { status: 500 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    const button = screen.getByRole('button', { name: t.copyLink });
    button.focus();
    await user.click(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button).toHaveProperty('disabled', false);
    await user.click(button);
    expect(calls).toBe(1);
    await act(async () => {
      resolvePut(json({ token: 't-new', url: LINK_URL, sites: ['notion'] }));
      await pendingPut;
    });
    await waitFor(() => expect(screen.getByRole('button', { name: t.copied })).toBeTruthy());
    expect(document.activeElement).toBe(button);
    expect(screen.getByRole('status').textContent).toBe(t.copied);
    expect(clip.texts).toEqual([LINK_URL]);
    expect(screen.getByText(t.publicExists)).toBeTruthy();
  });

  it('copies HTML for another site with quotes and brackets in the title', async () => {
    useCloud.setState({ current: { ...DOC, title: 'Pedidos "A" <script>x</script>' } });
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.web }));
    await user.click(screen.getByRole('button', { name: t.copyHtml }));
    await waitFor(() => expect(clip.texts).toHaveLength(1));
    expect(clip.texts[0]).toBe(`<iframe src="${LINK_URL}" title="Pedidos &quot;A&quot; &lt;script&gt;x&lt;/script&gt;" width="100%" height="420" style="border:0" loading="lazy" allowfullscreen></iframe>`);
  });

  it('shows the text selected and says it could not copy when the clipboard refuses', async () => {
    clip.copyTextLater.mockImplementation(async (text) => {
      await text;
      throw new Error('denied');
    });
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    await user.click(screen.getByRole('button', { name: t.copyLink }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(t.copyFailed);
    const box = await screen.findByRole('textbox', { name: t.text });
    if (!(box instanceof HTMLTextAreaElement)) throw new Error('Se esperaba un textarea');
    expect(box.value).toBe(LINK_URL);
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.selectionStart).toBe(0);
    expect(box.selectionEnd).toBe(box.value.length);
    expect(screen.queryByRole('button', { name: t.copied })).toBeNull();
    expect(screen.queryByText(t.copied)).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('shows the server message and no text when the server refuses the link', async () => {
    clip.copyTextLater.mockImplementation(async (text) => {
      await text;
    });
    server({ put: () => json({ message: 'No puedes crear el link.' }, 403) });
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    await user.click(screen.getByRole('button', { name: t.copyLink }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('No puedes crear el link.');
    expect(screen.queryByRole('textbox', { name: t.text })).toBeNull();
    expect(screen.queryByText(t.copied)).toBeNull();
  });

  it('changes nothing when a slow answer arrives after another place was chosen', async () => {
    let resolvePut!: (response: Response) => void;
    const pendingPut = new Promise<Response>((resolve) => {
      resolvePut = resolve;
    });
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (url === '/api/cloud/docs/d1/links') return json([]);
        if (url === '/api/cloud/docs/d1/connector-link') {
          calls++;
          return pendingPut;
        }
        return new Response('inesperado', { status: 500 });
      }),
    );
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    const notionButton = screen.getByRole('button', { name: t.copyLink });
    await user.click(notionButton);
    await user.click(notionButton);
    expect(calls).toBe(1);
    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    await act(async () => {
      resolvePut(json({ token: 't-new', url: LINK_URL, sites: ['notion'] }));
      await pendingPut;
    });
    await waitFor(() => expect(screen.getByRole('heading', { name: t.names.slack })).toBeTruthy());
    expect(screen.getByRole('button', { name: t.copyLink }).getAttribute('aria-disabled')).toBe('false');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('textbox', { name: t.text })).toBeNull();
    expect(screen.getByRole('status').textContent).toBe(t.chosen(t.names.slack));
    expect(screen.queryByText(t.copied)).toBeNull();
    expect(screen.queryByText(t.publicExists)).toBeNull();
  });

  it('asks a guest to sign in for the link and keeps copying the picture', async () => {
    useCloud.setState({ user: { id: 'g1', name: 'Invitado', kind: 'guest' } });
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    expect(screen.getByText(t.guest)).toBeTruthy();
    const signIn = screen.getByRole('link', { name: t.signIn });
    expect(signIn.getAttribute('href')).toBe(cloud.googleUrl);
    expect(screen.queryByRole('button', { name: t.copyLink })).toBeNull();

    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    expect(screen.getByRole('button', { name: t.copyImage })).toBeTruthy();
    expect(screen.getByRole('link', { name: t.signIn })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.copyLink })).toBeNull();

    await user.click(within(nav).getByRole('button', { name: t.names.github }));
    expect(screen.queryByRole('link', { name: t.signIn })).toBeNull();
    expect(screen.getByRole('button', { name: t.downloadSvg })).toBeTruthy();
    expect(screen.getByRole('button', { name: t.copyLine })).toBeTruthy();

    await user.click(within(nav).getByRole('button', { name: t.names.obsidian }));
    expect(screen.queryByRole('link', { name: t.signIn })).toBeNull();
    expect(screen.getByRole('button', { name: t.openObsidian })).toBeTruthy();
  });

  it('copies the picture with the light look', async () => {
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.jira }));
    await user.click(screen.getByRole('button', { name: t.copyImage }));
    await waitFor(() => expect(fx.copyExportPng).toHaveBeenCalledWith({ format: 'png', scale: 2, background: 'solid', theme: 'light' }));
  });

  it('downloads the SVG with the name of the Markdown line and the animated format when it moves', async () => {
    useDoc.setState({ file: 'd1.json', text: JSON.stringify({ type: 'flow', animate: { preset: 'dash' }, nodes: [], edges: [] }) });
    fx.exportLocally.mockResolvedValue({ blob: new Blob(['svg']) });
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.github }));
    await user.click(screen.getByRole('button', { name: t.downloadSvg }));
    await waitFor(() => expect(fx.saveBlob).toHaveBeenCalledTimes(1));
    expect(fx.exportLocally).toHaveBeenCalledWith(expect.objectContaining({ file: 'd1.json', format: 'svg-animated', options: { theme: 'light', background: 'solid' } }));
    expect(fx.saveBlob.mock.calls[0]?.[1]).toBe('pedidos.svg');
    expect(screen.getByRole('textbox', { name: t.text })).toHaveProperty('value', '![Pedidos](pedidos.svg)');
  });

  it('copies the .oak note and opens Obsidian, and shows the opened help after it', async () => {
    const oak = 'flow "Pedidos"\n';
    useDoc.setState({ file: 'd1.oak', text: oak });
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.obsidian }));
    expect(screen.queryByRole('textbox', { name: t.text })).toBeNull();
    await user.click(screen.getByRole('button', { name: t.openObsidian }));
    await waitFor(() => expect(screen.getByText(t.opened)).toBeTruthy());
    expect(clip.texts).toEqual([noteText(oak)]);
    expect(screen.getByRole('button', { name: t.copyCode })).toBeTruthy();
    expect(fx.newNoteUrl).toHaveBeenCalledWith('Pedidos');
    expect(location.hash).toBe('#nota');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: t.openAgain }));
  });

  it('does not open Obsidian when the copy fails, and shows the code selected', async () => {
    clip.copyText.mockRejectedValue(new Error('denied'));
    const doc = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };
    useDoc.setState({ file: 'd1.json', text: JSON.stringify(doc) });
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(screen.getByRole('button', { name: t.names.obsidian }));
    await user.click(screen.getByRole('button', { name: t.openObsidian }));
    expect((await screen.findByRole('alert')).textContent).toBe(t.copyFailed);
    const box = screen.getByRole('textbox', { name: t.text });
    expect(box).toHaveProperty('value', noteText(oakText(doc) ?? ''));
    expect(document.activeElement).toBe(box);
    expect(location.hash).toBe('');
    expect(screen.queryByText(t.opened)).toBeNull();
  });

  it('downloads the page on the canvas, animated when that page moves', async () => {
    const pages = [
      { id: 'a', name: 'A', diagram: { type: 'flow', nodes: [], edges: [] } },
      { id: 'b', name: 'B', diagram: { type: 'flow', nodes: [], edges: [], animate: { preset: 'dash' } } },
    ];
    useDoc.setState({ file: 'd1.json', text: JSON.stringify({ type: 'pages', format: 2, pages }), page: 'b' });
    fx.exportLocally.mockResolvedValue({ blob: new Blob(['svg']) });
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(screen.getByRole('button', { name: t.names.github }));
    await user.click(screen.getByRole('button', { name: t.downloadSvg }));
    await waitFor(() => expect(fx.saveBlob).toHaveBeenCalledTimes(1));
    expect(fx.exportLocally).toHaveBeenCalledWith(expect.objectContaining({ page: 'b', format: 'svg-animated' }));
  });

  it('says in the panel why the SVG could not be made', async () => {
    useDoc.setState({ file: 'd1.json', text: JSON.stringify({ type: 'flow', nodes: [], edges: [] }) });
    fx.exportLocally.mockRejectedValue(new Error('sin memoria'));
    server();
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(screen.getByRole('button', { name: t.names.github }));
    await user.click(screen.getByRole('button', { name: t.downloadSvg }));
    expect((await screen.findByRole('alert')).textContent).toContain('sin memoria');
    expect(fx.saveBlob).not.toHaveBeenCalled();
  });

  it('on a phone shows the list, then the place, and moves the focus with them', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn(async (input: string) => (input.endsWith('/connector-link') ? new Promise<Response>((resolve) => (answer = resolve)) : json([]))));
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getAllByRole('button').every((row) => !row.hasAttribute('aria-current'))).toBe(true);

    await user.click(screen.getByRole('button', { name: t.names.slack }));
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: t.names.slack }));

    await user.click(screen.getByRole('button', { name: t.copyLink }));
    await user.click(screen.getByRole('button', { name: t.back }));
    const row = screen.getByRole('button', { name: t.names.slack });
    expect(document.activeElement).toBe(row);

    await act(async () => answer(json({ token: 't-new', url: LINK_URL, sites: ['slack'] })));
    await waitFor(() => expect(clip.texts).toEqual([LINK_URL]));
    await user.click(row);
    expect(screen.queryByText(t.copied)).toBeNull();
    expect(screen.getByRole('button', { name: t.copyLink }).getAttribute('aria-disabled')).toBe('false');
  });
});

const CONNECTIONS_OFF: Connection = { provider: 'notion', connected: false, workspace: null };
const CONNECTIONS_ON: Connection = { provider: 'notion', connected: true, workspace: 'Tienda Roble' };
const NOTION_PAGE = { id: 'p1', title: 'Arquitectura', icon: '📚', url: 'https://notion.so/p1' };

function notionServer(
  options: {
    connections?: () => Response;
    targets?: (query: string) => Response;
    send?: (body: unknown) => Response;
    putLink?: () => Response;
    links?: ShareLink[];
  } = {},
): ReturnType<typeof stubFetch> {
  return stubFetch(({ url, method, body }) => {
    if (url === '/api/cloud/connections') return options.connections?.() ?? json([]);
    if (url === '/api/cloud/docs/d1/links' && method === 'GET') return json(options.links ?? []);
    if (url.startsWith('/api/cloud/connections/notion/targets')) {
      const query = new URL(url, 'http://oak.test').searchParams.get('q') ?? '';
      return options.targets?.(query) ?? json([]);
    }
    if (url === '/api/cloud/docs/d1/send' && method === 'POST') {
      return options.send?.(body) ?? new Response('inesperado', { status: 500 });
    }
    if (url === '/api/cloud/docs/d1/connector-link' && method === 'PUT') {
      return options.putLink?.() ?? json({ token: 't-new', url: LINK_URL, sites: ['notion'] });
    }
    return new Response('inesperado', { status: 500 });
  });
}

describe('ConnectorsTab with a Notion connection', () => {
  it('asks connections once and keeps Notion as today without Notion, on failure, for guests or in local mode', async () => {
    const user = userEvent.setup();
    let calls = notionServer({ connections: () => json([]) });
    const first = render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    expect(screen.getByText(t.how.notion)).toBeTruthy();
    await waitFor(() => expect(calls.filter((call) => call.url === '/api/cloud/connections')).toHaveLength(1));
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    expect(screen.getByRole('button', { name: t.copyLink })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.send.connect })).toBeNull();
    expect(calls.filter((call) => call.url === '/api/cloud/connections')).toHaveLength(1);
    first.unmount();

    calls = notionServer({ connections: () => json({ message: 'Sin Notion' }, 500) });
    const failed = render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await waitFor(() => expect(calls.filter((call) => call.url === '/api/cloud/connections')).toHaveLength(1));
    await act(async () => undefined);
    expect(screen.getByText(t.how.notion)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.copyLink })).toBeTruthy();
    expect(screen.queryByRole('button', { name: t.send.connect })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    failed.unmount();

    useCloud.setState({ user: { id: 'g1', name: 'Invitado', kind: 'guest' } });
    calls = notionServer({ connections: () => json([CONNECTIONS_OFF]) });
    const guest = render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    expect(await screen.findByRole('link', { name: t.signIn })).toBeTruthy();
    await act(async () => undefined);
    expect(calls.filter((call) => call.url === '/api/cloud/connections')).toHaveLength(0);
    guest.unmount();

    useCloud.setState({ user: { id: 'u1', name: 'Ana', kind: 'google' } });
    useMode.setState({ mode: 'local' });
    calls = notionServer({ connections: () => json([CONNECTIONS_OFF]) });
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    expect(screen.getByRole('button', { name: t.copyLink })).toBeTruthy();
    await act(async () => undefined);
    expect(calls.filter((call) => call.url === '/api/cloud/connections')).toHaveLength(0);
  });

  it('offers connect, copies the link as today, reports a blocked tab and waits with the connect button still working', async () => {
    const open = vi.fn<(url: string, target?: string) => object | null>();
    vi.stubGlobal('open', open);
    open.mockReturnValue(null);
    const calls = notionServer({
      connections: () => json([CONNECTIONS_OFF]),
      putLink: () => json({ token: 't-new', url: LINK_URL, sites: ['notion'] }),
    });
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    expect(screen.getByText(t.how.notion)).toBeTruthy();
    await screen.findByText(t.send.connectHow);
    expect(screen.queryByText(t.how.notion)).toBeNull();
    expect(screen.getByRole('img', { name: t.sketch(t.names.notion) })).toBeTruthy();
    expect(screen.getByText(t.looks.live)).toBeTruthy();
    expect(screen.getByText(t.changes.live)).toBeTruthy();
    expect(screen.getByText(t.send.publicRest)).toBeTruthy();
    expect(screen.getByRole('button', { name: t.copyLink })).toBeTruthy();
    expect(screen.getByRole('button', { name: t.send.connect })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: t.copyLink }));
    await waitFor(() => expect(clip.texts).toEqual([LINK_URL]));
    expect(screen.getByText(t.publicExists)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: t.send.connect }));
    expect(screen.getByRole('alert').textContent).toBe(t.send.blocked);
    expect(screen.queryByText(t.send.waiting)).toBeNull();

    open.mockReturnValue({});
    await user.click(screen.getByRole('button', { name: t.send.connect }));
    expect(open).toHaveBeenLastCalledWith(cloud.connectionUrl('notion'), '_blank');
    expect(screen.getByText(t.send.waiting)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    const button = screen.getByRole('button', { name: t.send.connect });
    expect(button.getAttribute('aria-disabled')).toBeNull();
    await user.click(button);
    expect(open).toHaveBeenCalledTimes(3);
    expect(calls.filter((call) => call.url === '/api/cloud/connections')).toHaveLength(1);
    expect(screen.getByText(t.publicExists)).toBeTruthy();

    seeLink.mockReset();
    await user.click(screen.getByRole('button', { name: t.seeLink }));
    expect(seeLink).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['focus', () => window.dispatchEvent(new Event('focus'))],
    ['visibilitychange', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('reads connections again on %s while waiting and shows the pages once connected', async (_name, dispatch) => {
    const open = vi.fn<(url: string, target?: string) => object | null>();
    vi.stubGlobal('open', open);
    open.mockReturnValue({});
    let reads = 0;
    const calls = notionServer({
      connections: () => {
        reads++;
        return json(reads === 1 ? [CONNECTIONS_OFF] : [CONNECTIONS_ON]);
      },
      targets: () => json([NOTION_PAGE]),
    });
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(await screen.findByRole('button', { name: t.send.connect }));
    expect(screen.getByText(t.send.waiting)).toBeTruthy();
    expect(reads).toBe(1);

    await act(async () => {
      dispatch();
    });
    const group = await screen.findByRole('radiogroup', { name: t.send.pages });
    expect(within(group).getByRole('radio', { name: /Arquitectura/ })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(t.send.connectedTo('Tienda Roble'));
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: t.send.search }));
    expect(reads).toBe(2);
    expect(calls.filter((call) => call.url === '/api/cloud/connections')).toHaveLength(2);
  });

  it('sends from the panel, keeps the link of the answer in the tab and marks the page as already sent', async () => {
    const calls = notionServer({
      connections: () => json([CONNECTIONS_ON]),
      targets: () => json([NOTION_PAGE]),
      send: (body) => {
        expect(body).toEqual({ provider: 'notion', target: NOTION_PAGE.id });
        return json({ token: 't-new', url: LINK_URL, sites: ['notion'] });
      },
    });
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(await screen.findByRole('radio', { name: /Arquitectura/ }));
    expect(screen.getByText(t.send.target(NOTION_PAGE.title))).toBeTruthy();
    await user.click(screen.getByRole('button', { name: t.send.send }));
    expect(await screen.findByRole('status')).toHaveProperty('textContent', t.send.sent(NOTION_PAGE.title));
    expect(screen.getByRole('link', { name: t.send.open }).getAttribute('href')).toBe(NOTION_PAGE.url);
    expect(calls.filter((call) => call.url === '/api/cloud/docs/d1/send')).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: t.send.another }));
    expect(screen.getByText(t.publicExists)).toBeTruthy();
    seeLink.mockReset();
    await user.click(screen.getByRole('button', { name: t.seeLink }));
    expect(seeLink).toHaveBeenCalledTimes(1);
    const again = await screen.findByRole('radio', { name: /Arquitectura/ });
    expect(again.closest('label')?.textContent).toContain(t.send.alreadySent);

    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    const later = await screen.findByRole('radio', { name: /Arquitectura/ });
    expect(later.closest('label')?.textContent).toContain(t.send.alreadySent);
  });

  it('keeps waiting in another place and drops an older reading that arrives late', async () => {
    vi.stubGlobal('open', () => ({}));
    const answers: Array<(response: Response) => void> = [];
    let first = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/targets')) return json([NOTION_PAGE]);
        if (url !== '/api/cloud/connections') return json([]);
        if (!first) return new Promise<Response>((resolve) => answers.push(resolve));
        first = false;
        return json([CONNECTIONS_OFF]);
      }),
    );
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(await screen.findByRole('button', { name: t.send.connect }));
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(answers).toHaveLength(2);
    await act(async () => answers[1]?.(json([CONNECTIONS_ON])));
    await act(async () => answers[0]?.(json([CONNECTIONS_OFF])));
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    expect(await screen.findByRole('radio', { name: /Arquitectura/ })).toBeTruthy();
  });

  it('remembers a sending that ended while another place was open', async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/send')) return new Promise<Response>((resolve) => (answer = resolve));
        if (url.includes('/targets')) return json([NOTION_PAGE]);
        return json(url === '/api/cloud/connections' ? [CONNECTIONS_ON] : []);
      }),
    );
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(await screen.findByRole('radio', { name: /Arquitectura/ }));
    await user.click(screen.getByRole('button', { name: t.send.send }));
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    await act(async () => answer(json({ token: 't-new', url: LINK_URL, sites: ['notion'] })));
    expect(await screen.findByText(t.publicExists)).toBeTruthy();
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    expect((await screen.findByRole('radio', { name: /Arquitectura/ })).closest('label')?.textContent).toContain(t.send.alreadySent);
  });

  it('does not send twice after a visit to another place, and says there how the first one failed', async () => {
    let answer: (response: Response) => void = () => undefined;
    let sends = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/targets')) return json([NOTION_PAGE]);
        if (!url.endsWith('/send')) return json(url === '/api/cloud/connections' ? [CONNECTIONS_ON] : []);
        sends++;
        return new Promise<Response>((resolve) => (answer = resolve));
      }),
    );
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(await screen.findByRole('radio', { name: /Arquitectura/ }));
    await user.click(screen.getByRole('button', { name: t.send.send }));
    const nav = await openNav();
    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    await user.click(await screen.findByRole('radio', { name: /Arquitectura/ }));
    await user.click(screen.getByRole('button', { name: t.send.sending }));
    expect(sends).toBe(1);

    await user.click(within(nav).getByRole('button', { name: t.names.slack }));
    await act(async () => answer(json({ message: 'Puede que ya esté.' }, 504)));
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(within(nav).getByRole('button', { name: t.names.notion }));
    await screen.findByRole('radio', { name: /Arquitectura/ });
    expect(screen.getByRole('alert').textContent).toBe(cloudTexts().connections.unsure);
  });

  it('shows the link selected when the clipboard refuses it, before connecting', async () => {
    clip.copyTextLater.mockImplementation(async (text) => {
      await text;
      throw new Error('denied');
    });
    notionServer({ connections: () => json([CONNECTIONS_OFF]) });
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await screen.findByRole('button', { name: t.send.connect });
    await user.click(screen.getByRole('button', { name: t.copyLink }));
    expect((await screen.findByRole('alert')).textContent).toBe(t.copyFailed);
    const box = screen.getByRole('textbox', { name: t.text });
    expect(box).toHaveProperty('value', LINK_URL);
    expect(document.activeElement).toBe(box);
  });

  it('keeps the focus on a phone when the server says late that it offers Notion', async () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/cloud/connections' ? new Promise<Response>((resolve) => (answer = resolve)) : json([]))));
    const user = userEvent.setup();
    render(<ConnectorsTab docId="d1" onSeeLink={seeLink} />);
    await user.click(screen.getByRole('button', { name: t.names.notion }));
    await act(async () => answer(json([CONNECTIONS_OFF])));
    expect(await screen.findByText(t.send.connectHow)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: t.names.notion }));
  });
});
