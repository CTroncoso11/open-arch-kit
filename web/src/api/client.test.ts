import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, panelDataUrl, resetPanelDataCache, type DiscoverDbRequest } from './client';
import { FakeEventSource } from '../test/fake-event-source';
import { PANEL_CLIENT_ID } from './panel';
import type { ChangeEvent, PanelReport, PresenceEvent } from './schemas';
import type { GestureMessage } from '../../../src/gesture.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

type Handler = (url: string, init: RequestInit | undefined) => Response;

function mockFetch(handler: Handler) {
  const fn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(handler(String(input), init)));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const json = (body: unknown, init?: ResponseInit): Response =>
  new Response(JSON.stringify(body), { ...init, headers: { 'content-type': 'application/json', ...init?.headers } });

function bodyOf(init: RequestInit | undefined): unknown {
  return JSON.parse(String(init?.body));
}

async function caught(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('se esperaba un ApiError');
}

beforeEach(() => {
  resetPanelDataCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api GET endpoints', () => {
  it('files parses the response and defaults format', async () => {
    const fetchMock = mockFetch(() => json({ dir: '/w', files: [{ path: 'a.json', kind: 'flow', title: 'A', valid: true }] }));
    const out = await api.files();
    expect(fetchMock).toHaveBeenCalledWith('/api/files', undefined);
    expect(out).toEqual({ dir: '/w', files: [{ path: 'a.json', kind: 'flow', format: 'json', title: 'A', valid: true }] });
  });

  it('files rejects a malformed body', async () => {
    mockFetch(() => json({ dir: 1 }));
    await expect(api.files()).rejects.toThrow();
  });

  it('vocab reads the file of the page language and parses tech, icons and enums', async () => {
    const vocab = { tech: [{ key: 'pg', title: 'Postgres', category: 'db' }], icons: ['db'], enums: { shape: ['a', 'b'] } };
    const fetchMock = mockFetch(() => json(vocab));
    expect(await api.vocab()).toEqual(vocab);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(panelDataUrl('vocab/es.json'));

    resetPanelDataCache();
    vi.stubGlobal('document', { documentElement: { lang: 'en' } });
    const second = mockFetch(() => json(vocab));
    await api.vocab();
    expect(second.mock.calls[0]?.[0]).toBe(panelDataUrl('vocab/en.json'));
  });

  it('icons searches the brand index file and strips a prefix', async () => {
    const fetchMock = mockFetch(() => json({ vendors: ['gcp-firestore'], brands: [['nestjs', 'NestJS']] }));
    expect(await api.icons('firestore')).toEqual([{ slug: 'cloud:gcp-firestore', title: 'gcp-firestore' }]);
    expect(await api.icons('si:nest')).toEqual([{ slug: 'si:nestjs', title: 'NestJS' }]);
    expect(await api.icons('cloud:gcp-fire')).toEqual([{ slug: 'cloud:gcp-firestore', title: 'gcp-firestore' }]);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([panelDataUrl('brands.json')]);
  });

  it('sprite returns the static sprite text', async () => {
    const fetchMock = mockFetch(() => new Response('<svg/>'));
    expect(await api.sprite()).toBe('<svg/>');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(panelDataUrl('sprite.svg'));
  });

  it('caches each data file once per page and tries a failed download again', async () => {
    let attempts = 0;
    const fetchMock = mockFetch(() => {
      attempts += 1;
      return attempts === 1 ? new Response('caído', { status: 502 }) : new Response('<svg/>');
    });
    await expect(api.sprite()).rejects.toMatchObject({ status: 502 });
    expect(await api.sprite()).toBe('<svg/>');
    expect(await api.sprite()).toBe('<svg/>');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports a new version when a data file is missing and can try the download again', async () => {
    const fetchMock = mockFetch(() => new Response('', { status: 404 }));
    await expect(api.sprite()).rejects.toThrow(panelTexts().preview.newVersion);
    await expect(api.sprite()).rejects.toThrow(panelTexts().preview.newVersion);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('starter reads the file of its type and language once', async () => {
    const starter = { type: 'flow', nodes: [], edges: [] };
    const fetchMock = mockFetch(() => json(starter));
    expect(await api.starter('flow')).toEqual(starter);
    expect(await api.starter('flow')).toEqual(starter);
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([panelDataUrl('starters/es/flow.json')]);
  });

  it('source encodes the file and returns text', async () => {
    const fetchMock = mockFetch(() => new Response('{"a":1}'));
    expect(await api.source('dir/a b.json')).toBe('{"a":1}');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/source?file=dir%2Fa%20b.json');
  });

  it('source throws ApiError with a plain-text body', async () => {
    mockFetch(() => new Response('no existe', { status: 404 }));
    const err = await caught(api.source('x.json'));
    expect(err.status).toBe(404);
    expect(err.message).toBe('no existe');
    expect(err.diagnostics).toEqual([]);
  });

  it('falls back to statusText when the error body is empty', async () => {
    mockFetch(() => new Response('', { status: 500, statusText: 'Internal Server Error' }));
    const err = await caught(api.sprite());
    expect(err.message).toBe('Internal Server Error');
  });
});

describe('api.save', () => {
  it('sends a PUT with file and text', async () => {
    const fetchMock = mockFetch(() => new Response(null, { status: 204 }));
    await api.save('a.json', '{}');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/source');
    expect(init?.method).toBe('PUT');
    expect(init?.headers).toEqual({ 'content-type': 'application/json' });
    expect(bodyOf(init)).toEqual({ file: 'a.json', text: '{}', client: PANEL_CLIENT_ID });
  });

  it('sends base so the server refuses the save when the disk changed', async () => {
    const fetchMock = mockFetch(() => new Response('cambió en el disco', { status: 409 }));
    const err = await caught(api.save('a.json', '{"b":1}', '{}'));
    expect(bodyOf(fetchMock.mock.calls[0]?.[1])).toEqual({ file: 'a.json', text: '{"b":1}', client: PANEL_CLIENT_ID, base: '{}' });
    expect(err).toMatchObject({ status: 409, message: 'cambió en el disco' });
  });

  it('keeps an empty base, which means the loaded file was empty', async () => {
    const fetchMock = mockFetch(() => new Response(null, { status: 204 }));
    await api.save('a.json', '{}', '');
    expect(bodyOf(fetchMock.mock.calls[0]?.[1])).toMatchObject({ base: '' });
  });

  it('throws ApiError on failure', async () => {
    mockFetch(() => new Response('solo lectura', { status: 403 }));
    const err = await caught(api.save('a.json', '{}'));
    expect(err).toMatchObject({ status: 403, message: 'solo lectura' });
  });
});

describe('api.createFile', () => {
  it('sends create: true so the server never overwrites', async () => {
    const fetchMock = mockFetch(() => new Response(null, { status: 204 }));
    await api.createFile('nuevo.oak', 'flow\n');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PUT');
    expect(bodyOf(fetchMock.mock.calls[0]?.[1])).toEqual({ file: 'nuevo.oak', text: 'flow\n', create: true });
  });

  it('reports 409 for an existing file', async () => {
    mockFetch(() => new Response(JSON.stringify({ error: 'Ya existe nuevo.oak.' }), { status: 409 }));
    expect(await caught(api.createFile('nuevo.oak', ''))).toMatchObject({ status: 409, message: 'Ya existe nuevo.oak.' });
  });
});

describe('api.create', () => {
  it('posts name, type and format and returns the path', async () => {
    const fetchMock = mockFetch(() => json({ path: 'nuevo.oak' }));
    expect(await api.create('nuevo', 'flow', 'oak')).toBe('nuevo.oak');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/new');
    expect(init?.method).toBe('POST');
    expect(bodyOf(init)).toEqual({ name: 'nuevo', type: 'flow', format: 'oak' });
  });

  it.each([{ path: 1 }, { file: 'x' }, null, 'x'])('throws ApiError 500 on body %j', async (body) => {
    mockFetch(() => json(body));
    const err = await caught(api.create('x', 'pages', 'json'));
    expect(err.status).toBe(500);
    expect(err.message).toBe('Respuesta inválida de /api/new');
  });

  it('forwards server errors', async () => {
    mockFetch(() => json({ error: 'ya existe' }, { status: 409 }));
    const err = await caught(api.create('x', 'flow', 'json'));
    expect(err).toMatchObject({ status: 409, message: 'ya existe' });
  });
});

describe('api.events', () => {
  it('reports status, parses change messages, ignores invalid ones and closes', () => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    const onChange = vi.fn<(event: ChangeEvent) => void>();
    const onStatus = vi.fn<(online: boolean) => void>();

    const close = api.events(onChange, onStatus);
    const es = FakeEventSource.instances[0];
    if (!es) throw new Error('EventSource no creado');
    expect(es.url).toBe('/api/events');

    es.onopen?.(new Event('open'));
    es.onerror?.(new Event('error'));
    expect(onStatus.mock.calls).toEqual([[true], [false]]);

    es.emit(JSON.stringify({ files: ['a.json', 'b.oak'] }));
    es.emit(JSON.stringify({ files: ['a.json'], by: 'agent', summary: 'a: label' }));
    es.emit(JSON.stringify({ files: ['a.json'], client: 'tab-1' }));
    es.emit(JSON.stringify({ files: 'a.json' }));
    es.emit(JSON.stringify({ other: [] }));
    es.emit('no-json');
    expect(onChange.mock.calls).toEqual([[{ files: ['a.json', 'b.oak'] }], [{ files: ['a.json'], by: 'agent', summary: 'a: label' }], [{ files: ['a.json'], client: 'tab-1' }]]);

    expect(es.closed).toBe(false);
    close();
    expect(es.closed).toBe(true);
  });

  it('passes named presence events to their own handler and keeps them out of the change handler', () => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    const onChange = vi.fn<(event: ChangeEvent) => void>();
    const onPresence = vi.fn<(event: PresenceEvent) => void>();
    const close = api.events(onChange, () => undefined, 'tab', onPresence);
    const es = FakeEventSource.instances[0];
    if (!es) throw new Error('EventSource no creado');
    es.emit(JSON.stringify({ type: 'leave', clientId: 'x' }), 'presence');
    es.emit(JSON.stringify({ type: 'nope' }), 'presence');
    es.emit('no-json', 'presence');
    expect(onPresence.mock.calls).toEqual([[{ type: 'leave', clientId: 'x' }]]);
    expect(onChange).not.toHaveBeenCalled();
    close();
  });

  it('passes valid gesture events of the other tabs to their handler and drops the rest', () => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    const onGesture = vi.fn<(message: GestureMessage) => void>();
    const close = api.events(() => undefined, () => undefined, 'tab', undefined, onGesture);
    const es = FakeEventSource.instances[0];
    if (!es) throw new Error('EventSource no creado');
    const message: GestureMessage = { clientId: 'b', file: 'a.json', frame: { seq: 3, page: null, kind: 'drag', sets: [], shapes: [] } };
    es.emit(JSON.stringify(message), 'gesture');
    es.emit(JSON.stringify({ ...message, frame: { ...message.frame, sets: [{ attr: 'onload', value: 'x', add: false, at: [] }] } }), 'gesture');
    es.emit('no-json', 'gesture');
    expect(onGesture.mock.calls).toEqual([[message]]);
    close();
  });

  it('accepts the gesture frames the server relays for the agent', () => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    const onGesture = vi.fn<(message: GestureMessage) => void>();
    const close = api.events(() => undefined, () => undefined, 'tab', undefined, onGesture);
    const es = FakeEventSource.instances[0];
    if (!es) throw new Error('EventSource no creado');
    const message: GestureMessage = { clientId: 'agent', file: 'a.json', frame: { seq: 1, page: null, kind: 'drag', sets: [], shapes: [], end: 'commit' } };
    es.emit(JSON.stringify(message), 'gesture');
    expect(onGesture.mock.calls).toEqual([[message]]);
    close();
  });

  it('names the tab in the stream URL when a client id is given', () => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    const close = api.events(() => undefined, () => undefined, 'tab 1');
    expect(FakeEventSource.instances[0]?.url).toBe('/api/events?client=tab%201');
    close();
  });
});

describe('api.presence', () => {
  it('POSTs the presence as JSON and throws ApiError when refused', async () => {
    const body = { clientId: 't', name: 'Ana', color: '#1864ab', file: 'a.json', page: null, selection: ['n1'], cursor: { x: 1, y: 2 } };
    const fetchMock = mockFetch(() => json({ ok: true }));
    await api.presence(body);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/presence');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(bodyOf(fetchMock.mock.calls[0]?.[1])).toEqual(body);
    mockFetch(() => json({ error: 'malo' }, { status: 400 }));
    expect((await caught(api.presence(body))).message).toBe('malo');
  });
});

describe('api.discoverDb', () => {
  it('posts the connection parameters and parses the ER diagram result', async () => {
    const result = { text: '{"type":"er"}', name: 'tienda', dialect: 'postgres', warnings: ['Tabla sin relaciones'] };
    const fetchMock = mockFetch(() => json(result));
    const body: DiscoverDbRequest = { url: 'postgres://u:***@h/db', dialect: 'postgres', schemas: ['public'], tables: ['pedidos'] };
    expect(await api.discoverDb(body)).toEqual(result);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/discover-db');
    expect(init?.method).toBe('POST');
    expect(bodyOf(init)).toEqual(body);
  });

  it('accepts a SQLite path and no optional filters', async () => {
    const fetchMock = mockFetch(() => json({ text: '{}', name: 'local', dialect: 'sqlite', warnings: [] }));
    await api.discoverDb({ sqlitePath: 'C:\\datos\\local.db', dialect: 'sqlite' });
    expect(bodyOf(fetchMock.mock.calls[0]?.[1])).toEqual({ sqlitePath: 'C:\\datos\\local.db', dialect: 'sqlite' });
  });

  it('rejects a malformed response and forwards server errors', async () => {
    mockFetch(() => json({ text: '{}', name: 'x', dialect: 'oracle', warnings: [] }));
    await expect(api.discoverDb({ dialect: 'postgres', url: 'postgres://u:***@h/db' })).rejects.toThrow();

    mockFetch(() => json({ error: 'No se reconoce el esquema.' }, { status: 400 }));
    const err = await caught(api.discoverDb({ dialect: 'postgres', url: 'postgres://u:***@h/db' }));
    expect(err).toMatchObject({ status: 400, message: 'No se reconoce el esquema.' });
  });
});

describe('api.reportPanel', () => {
  const report: PanelReport = { clientId: 't', file: 'a.json', selection: ['n1'], viewport: { zoom: 1 }, dirty: false };

  it('PUTs the panel report as JSON', async () => {
    const fetchMock = mockFetch(() => json({ ok: true }));
    await api.reportPanel(report);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/panel');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PUT');
    expect(bodyOf(fetchMock.mock.calls[0]?.[1])).toEqual(report);
  });

  it('throws ApiError when the server refuses it', async () => {
    mockFetch(() => json({ error: 'malo' }, { status: 400 }));
    expect((await caught(api.reportPanel(report))).message).toBe('malo');
  });
});
