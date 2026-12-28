// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { panelDataUrl, resetPanelDataCache } from '../api/client';
import { PANEL_CLIENT_ID } from '../api/panel';
import type { LiveFile } from '../api/schemas';
import { FakeEventSource } from '../test/fake-event-source';
import { useDoc } from './doc';
import { usePresence } from './presence';
import { mergeFiles, recentFiles, useCurrentFile, useEditableKind, useWorkspace } from './workspace';

const initialWorkspace = useWorkspace.getState();
const initialDoc = useDoc.getState();

const file = (path: string, kind: LiveFile['kind'] = 'flow', format: LiveFile['format'] = 'json'): LiveFile => ({
  path,
  kind,
  format,
  title: path,
  valid: true,
});

let listing: LiveFile[];
let sources: Record<string, string>;

const fetchMock = vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
  const url = new URL(String(input), 'http://localhost');
  if (url.pathname === '/api/files') return new Response(JSON.stringify({ dir: '/trabajo', files: listing }));
  if (url.pathname === panelDataUrl('vocab/es.json')) return new Response(JSON.stringify({ tech: [], icons: [], enums: {} }));
  if (url.pathname === '/api/source') return new Response(sources[url.searchParams.get('file') ?? ''] ?? '{}');
  return new Response('ruta desconocida', { status: 404 });
});

const sourceCalls = (): string[] =>
  fetchMock.mock.calls.map(([input]) => String(input)).filter((u) => u.startsWith('/api/source'));

const filesCalls = (): number => fetchMock.mock.calls.filter(([input]) => String(input) === '/api/files').length;

const settle = (): Promise<void> => vi.waitFor(() => expect(useDoc.getState().loading).toBe(false));

beforeEach(() => {
  resetPanelDataCache();
  localStorage.clear();
  history.replaceState(null, '', '/');
  listing = [file('a.json'), file('b.json', 'gantt')];
  sources = { 'a.json': '{"type":"flow"}', 'b.json': '{"type":"gantt"}' };
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  useDoc.setState({ ...initialDoc, autosave: false }, true);
  useWorkspace.setState(initialWorkspace, true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('refresh', () => {
  it('opens nothing on first run: the start screen shows', async () => {
    await useWorkspace.getState().refresh();
    expect(useWorkspace.getState()).toMatchObject({ dir: '/trabajo', current: undefined, ready: true });
    expect(useWorkspace.getState().files.map((f) => f.path)).toEqual(['a.json', 'b.json']);
    expect(location.hash).toBe('');
    expect(sourceCalls()).toEqual([]);
  });

  it('reopens the last file the user opened in this folder', async () => {
    localStorage.setItem('oak-recent', JSON.stringify({ '/trabajo': ['borrado.json', 'b.json', 'a.json'], '/otra': ['a.json'] }));
    await useWorkspace.getState().refresh();
    await settle();
    expect(useWorkspace.getState().current).toBe('b.json');
    expect(useDoc.getState().file).toBe('b.json');
  });

  it('ignores a broken recent list', async () => {
    localStorage.setItem('oak-recent', '{no es json');
    await useWorkspace.getState().refresh();
    expect(useWorkspace.getState().current).toBeUndefined();
  });

  it('remembers opened files, most recent first, per folder', async () => {
    await useWorkspace.getState().refresh();
    useWorkspace.getState().select('a.json');
    useWorkspace.getState().select('b.json');
    useWorkspace.getState().select('a.json');
    expect(recentFiles('/trabajo')).toEqual(['a.json', 'b.json']);
    expect(recentFiles('/otra')).toEqual([]);
  });

  it('keeps a deep link from the URL', async () => {
    useWorkspace.setState({ current: 'b.json' });
    await useWorkspace.getState().refresh();
    await settle();
    expect(useDoc.getState().file).toBe('b.json');
    expect(recentFiles('/trabajo')).toEqual(['b.json']);
  });

  it('keeps the current file when it still exists', async () => {
    useWorkspace.setState({ current: 'b.json' });
    useDoc.setState({ file: 'b.json' });
    await useWorkspace.getState().refresh();
    expect(useWorkspace.getState().current).toBe('b.json');
    expect(sourceCalls()).toEqual([]);
  });

  it('opens the current file when the doc shows another one', async () => {
    useWorkspace.setState({ current: 'b.json' });
    await useWorkspace.getState().refresh();
    await settle();
    expect(useDoc.getState().file).toBe('b.json');
    expect(sourceCalls()).toEqual(['/api/source?file=b.json']);
  });

  it('goes back to the start screen when the current file disappeared', async () => {
    useWorkspace.setState({ current: 'borrado.json', ready: true });
    await useWorkspace.getState().refresh();
    expect(useWorkspace.getState().current).toBeUndefined();
  });

  it('clears the selection when the workspace is empty', async () => {
    listing = [];
    useWorkspace.setState({ current: 'a.json' });
    await useWorkspace.getState().refresh();
    expect(useWorkspace.getState()).toMatchObject({ current: undefined, files: [] });
  });
});

describe('select', () => {
  it('updates the hash and opens the document', async () => {
    useWorkspace.getState().select('dir/c d.json');
    expect(location.hash).toBe('#dir%2Fc%20d.json');
    expect(useWorkspace.getState().current).toBe('dir/c d.json');
    await settle();
    expect(useDoc.getState().file).toBe('dir/c d.json');
    expect(sourceCalls()).toEqual(['/api/source?file=dir%2Fc%20d.json']);
  });

  it('does not reopen the document already open', () => {
    useDoc.setState({ file: 'a.json' });
    useWorkspace.getState().select('a.json');
    expect(useWorkspace.getState().current).toBe('a.json');
    expect(sourceCalls()).toEqual([]);
  });

  it('an empty path clears the current file and the hash', () => {
    useWorkspace.getState().select('a.json');
    useWorkspace.getState().select('');
    expect(useWorkspace.getState().current).toBeUndefined();
    expect(location.hash).toBe('');
  });
});

describe('start', () => {
  it('loads vocab and files, tracks status, reacts to changes and hash, and stops cleanly', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    useWorkspace.setState({ current: 'a.json' });
    const stop = useWorkspace.getState().start();
    await vi.waitFor(() => expect(useWorkspace.getState().vocab).toEqual({ tech: [], icons: [], enums: {} }));
    await settle();
    await vi.waitFor(() => expect(useDoc.getState().file).toBe('a.json'));

    const es = FakeEventSource.last;
    if (!es) throw new Error('EventSource no creado');
    es.onopen?.(new Event('open'));
    expect(useWorkspace.getState().online).toBe(true);

    sources['a.json'] = '{"type":"flow","title":"Disco"}';
    es.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ files: ['a.json'] }) }));
    await vi.waitFor(() => expect(useDoc.getState().text).toBe('{"type":"flow","title":"Disco"}'));

    location.hash = '#b.json';
    await vi.waitFor(() => expect(useWorkspace.getState().current).toBe('b.json'));

    es.onerror?.(new Event('error'));
    expect(useWorkspace.getState().online).toBe(false);

    stop();
    expect(es.closed).toBe(true);
  });
});

describe('loadVocab', () => {
  it('loads the catalog without the file watcher, once even when asked twice', async () => {
    useWorkspace.getState().loadVocab();
    useWorkspace.getState().loadVocab();
    await vi.waitFor(() => expect(useWorkspace.getState().vocab).toEqual({ tech: [], icons: [], enums: {} }));
    useWorkspace.getState().loadVocab();
    expect(fetchMock.mock.calls.filter(([u]) => String(u) === panelDataUrl('vocab/es.json'))).toHaveLength(1);
    expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/files')).toBe(false);
  });
});

describe('first listing', () => {
  it('retries when the event stream connects if the first listing failed', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const ok = listing;
    listing = [];
    const down = new Response('caído', { status: 502 });
    const real = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input) => (String(input) === '/api/files' ? down : (real?.(input) ?? down)));
    const stop = useWorkspace.getState().start();
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([u]) => String(u) === '/api/files')).toBe(true));
    if (real) fetchMock.mockImplementation(real);
    expect(useWorkspace.getState().ready).toBe(false);
    listing = ok;
    FakeEventSource.last?.onopen?.(new Event('open'));
    await vi.waitFor(() => expect(useWorkspace.getState().ready).toBe(true));
    stop();
  });
});

describe('api calls', () => {
  const started = async (): Promise<{ es: FakeEventSource; stop: () => void }> => {
    vi.stubGlobal('EventSource', FakeEventSource);
    useWorkspace.setState({ current: 'a.json' });
    const stop = useWorkspace.getState().start();
    const es = FakeEventSource.last;
    if (!es) throw new Error('EventSource no creado');
    es.onopen?.(new Event('open'));
    await vi.waitFor(() => expect(useDoc.getState().file).toBe('a.json'));
    await settle();
    return { es, stop };
  };
  const send = (es: FakeEventSource, event: object): void => es.emit(JSON.stringify(event));

  it('lists the files once at startup, even when the event stream opens before the listing arrives', async () => {
    const { stop } = await started();
    await vi.waitFor(() => expect(useWorkspace.getState().ready).toBe(true));
    expect(filesCalls()).toBe(1);
    stop();
  });

  it("does not list the files again nor download the source for the echo of this tab's own save", async () => {
    const { es, stop } = await started();
    fetchMock.mockClear();
    sources['a.json'] = '{"type":"flow","title":"Mío"}';
    send(es, { files: ['a.json'], client: PANEL_CLIENT_ID, entries: [{ ...file('a.json'), title: 'Mío' }] });
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(useWorkspace.getState().files.find((f) => f.path === 'a.json')?.title).toBe('Mío');
    expect(useDoc.getState().text).toBe('{"type":"flow"}');
    stop();
  });

  it('updates the list from the entries of a change made elsewhere and downloads only the open source', async () => {
    const { es, stop } = await started();
    fetchMock.mockClear();
    sources['a.json'] = '{"type":"flow","title":"Fuera"}';
    send(es, { files: ['a.json', 'c.json'], entries: [{ ...file('a.json'), title: 'Fuera' }, file('c.json')] });
    await vi.waitFor(() => expect(useDoc.getState().text).toBe('{"type":"flow","title":"Fuera"}'));
    expect(useWorkspace.getState().files.map((f) => [f.path, f.title])).toEqual([
      ['a.json', 'Fuera'],
      ['b.json', 'b.json'],
      ['c.json', 'c.json'],
    ]);
    expect(filesCalls()).toBe(0);
    expect(sourceCalls()).toEqual(['/api/source?file=a.json']);

    send(es, { files: ['a.json'], entries: [] });
    expect(useWorkspace.getState().files.map((f) => f.path)).toEqual(['b.json', 'c.json']);
    expect(useWorkspace.getState().current).toBeUndefined();
    expect(filesCalls()).toBe(0);
    stop();
  });

  it('lists the files again after a reconnection and for an event without entries', async () => {
    const { es, stop } = await started();
    fetchMock.mockClear();
    es.onerror?.(new Event('error'));
    es.onopen?.(new Event('open'));
    await vi.waitFor(() => expect(filesCalls()).toBe(1));
    send(es, { files: ['b.json'] });
    await vi.waitFor(() => expect(filesCalls()).toBe(2));
    stop();
  });
});

describe('mergeFiles', () => {
  it('replaces, adds and drops the changed paths and keeps the list sorted', () => {
    const merged = mergeFiles([file('a.json'), file('b.json'), file('d.json')], ['b.json', 'c.json', 'd.json'], [file('c.json'), { ...file('b.json'), title: 'B' }]);
    expect(merged.map((f) => [f.path, f.title])).toEqual([
      ['a.json', 'a.json'],
      ['b.json', 'B'],
      ['c.json', 'c.json'],
    ]);
  });
});

describe('agent events', () => {
  it('passes the agent summary for the open file and notes changes to other files', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    useWorkspace.setState({ current: 'a.json' });
    const stop = useWorkspace.getState().start();
    await vi.waitFor(() => expect(useDoc.getState().file).toBe('a.json'));
    const es = FakeEventSource.last;
    if (!es) throw new Error('EventSource no creado');
    expect(es.url).toMatch(/^\/api\/events\?client=/);

    sources['a.json'] = '{"type":"flow","title":"Agente"}';
    es.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ files: ['a.json'], by: 'agent', summary: 'a: title' }) }));
    await vi.waitFor(() => expect(useDoc.getState().text).toBe('{"type":"flow","title":"Agente"}'));
    expect(useDoc.getState().agentChange).toMatchObject({ file: 'a.json', summary: 'a: title' });

    es.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ files: ['b.json'], by: 'agent', summary: 'b: x' }) }));
    expect(useDoc.getState().agentChange).toEqual({ file: 'b.json', summary: 'b: x' });
    stop();
  });
});

describe('presence events', () => {
  it('feeds named presence events to the presence store and starts over on every (re)connection', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const stop = useWorkspace.getState().start();
    const es = FakeEventSource.last;
    if (!es) throw new Error('EventSource no creado');
    const peer = { clientId: 'b', name: 'Bea', color: '#1864ab', file: 'a.json', page: null, selection: [], cursor: { x: 1, y: 2 }, at: 1 };
    es.emit(JSON.stringify({ type: 'update', peer }), 'presence');
    expect(usePresence.getState().peers).toEqual({ b: peer });
    es.onopen?.(new Event('open'));
    expect(usePresence.getState().peers).toEqual({});
    stop();
  });
});

describe('hooks', () => {
  it('useCurrentFile returns the selected file entry', () => {
    useWorkspace.setState({ files: listing, current: 'b.json' });
    const { result } = renderHook(() => useCurrentFile());
    expect(result.current?.path).toBe('b.json');
  });

  it('useCurrentFile is undefined for an unknown path', () => {
    useWorkspace.setState({ files: listing, current: 'x.json' });
    const { result } = renderHook(() => useCurrentFile());
    expect(result.current).toBeUndefined();
  });

  it('useEditableKind returns the graph kind for an editable file', () => {
    useWorkspace.setState({ files: listing, current: 'a.json' });
    useDoc.setState({ file: 'a.json' });
    const { result } = renderHook(() => useEditableKind());
    expect(result.current).toBe('flow');
  });

  it('useEditableKind is undefined for non-graph kinds and read-only formats', () => {
    useWorkspace.setState({ files: [...listing, file('c.mmd', 'flow', 'mermaid')], current: 'b.json' });
    useDoc.setState({ file: 'b.json' });
    const gantt = renderHook(() => useEditableKind());
    expect(gantt.result.current).toBeUndefined();

    useWorkspace.setState({ current: 'c.mmd' });
    useDoc.setState({ file: 'c.mmd' });
    const mermaid = renderHook(() => useEditableKind());
    expect(mermaid.result.current).toBeUndefined();
  });
});
