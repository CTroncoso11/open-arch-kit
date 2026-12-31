// @vitest-environment jsdom
import { parseOak, toOak } from 'oak-format/engine/dsl/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { currentDoc, currentResolved, useDoc } from './doc';

const SaveBodySchema = z.object({ file: z.string(), text: z.string() });
type SaveBody = z.infer<typeof SaveBodySchema>;
const SaveRequestSchema = SaveBodySchema.extend({ base: z.string().optional() });

interface ServerOptions {
  saveError?: string;
  gate?: Promise<void>;
}

function server(disk: Record<string, string>, opts: ServerOptions = {}) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname !== '/api/source') return new Response('ruta desconocida', { status: 404 });
    if (init?.method === 'PUT') {
      await opts.gate;
      if (opts.saveError !== undefined) return new Response(opts.saveError, { status: 500 });
      const body = SaveRequestSchema.parse(JSON.parse(String(init.body)));
      if (body.base !== undefined && disk[body.file] !== body.base) return new Response(JSON.stringify({ error: 'cambió en el disco' }), { status: 409 });
      disk[body.file] = body.text;
      return new Response(null, { status: 204 });
    }
    const text = disk[url.searchParams.get('file') ?? ''];
    return text === undefined ? new Response('no existe', { status: 404 }) : new Response(text);
  });
  vi.stubGlobal('fetch', fn);
  const requests = (): z.infer<typeof SaveRequestSchema>[] =>
    fn.mock.calls.filter(([, init]) => init?.method === 'PUT').map(([, init]) => SaveRequestSchema.parse(JSON.parse(String(init?.body))));
  const saves = (): SaveBody[] => requests().map(({ file, text }) => ({ file, text }));
  return { fetch: fn, saves, bases: () => requests().map((r) => r.base) };
}

const FLOW = '{"type":"flow","nodes":[],"edges":[]}';
const initial = useDoc.getState();
const doc = () => useDoc.getState();

beforeEach(() => {
  localStorage.clear();
  useDoc.setState(initial, true);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(100_000);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('open', () => {
  it('loads the file and resets history and save state', async () => {
    const { fetch } = server({ 'a.json': FLOW });
    useDoc.setState({ past: ['x'], future: ['y'], saveState: 'error', saveError: 'falló', diskConflict: true });
    const pending = doc().open('a.json');
    expect(doc()).toMatchObject({ file: 'a.json', loading: true, diskConflict: false });
    await pending;
    expect(doc()).toMatchObject({ file: 'a.json', text: FLOW, saved: FLOW, past: [], future: [], saveState: 'saved', saveError: undefined, loading: false });
    expect(fetch.mock.calls[0]?.[0]).toBe('/api/source?file=a.json');
  });

  it('loads the .oak language with a .oak file, before showing it, and not with a JSON file', async () => {
    const oak = toOak(JSON.parse(FLOW));
    server({ 'a.json': FLOW, 'b.oak': oak });
    vi.resetModules();
    const fresh = await import('./doc');
    const codec = await import('../spec/codec');
    await fresh.useDoc.getState().open('a.json');
    expect(fresh.currentDoc()).toMatchObject({ type: 'flow' });
    expect(codec.codecFor('b.oak').parse(oak)).toBeUndefined();
    await fresh.useDoc.getState().open('b.oak');
    expect(fresh.useDoc.getState()).toMatchObject({ file: 'b.oak', text: oak, loading: false });
    expect(fresh.currentDoc()).toMatchObject({ type: 'flow' });
    expect(fresh.useDoc.getState().edit((d) => ({ ...d, title: 'Nuevo' }))).toBe(true);
    expect(fresh.useDoc.getState().text).toContain('Nuevo');
    vi.resetModules();
  });

  it('ignores a response for a file that is no longer open', async () => {
    server({ 'a.json': '{"a":1}', 'b.json': '{"b":1}' });
    const first = doc().open('a.json');
    const second = doc().open('b.json');
    await Promise.all([first, second]);
    expect(doc()).toMatchObject({ file: 'b.json', text: '{"b":1}' });
  });
});

describe('setText history', () => {
  beforeEach(() => {
    useDoc.setState({ file: 'a.json', text: 'v0', saved: 'v0', autosave: false });
  });

  it('coalesces edits within 800ms and pushes after', () => {
    doc().setText('v1');
    expect(doc().past).toEqual(['v0']);
    expect(doc().lastPush).toBe(100_000);
    vi.setSystemTime(100_500);
    doc().setText('v2');
    vi.setSystemTime(100_800);
    doc().setText('v3');
    expect(doc().past).toEqual(['v0']);
    vi.setSystemTime(100_801);
    doc().setText('v4');
    expect(doc().past).toEqual(['v0', 'v3']);
    expect(doc().lastPush).toBe(100_801);
    expect(doc().text).toBe('v4');
  });

  it('push mode always records a history entry', () => {
    doc().setText('v1', 'push');
    doc().setText('v2', 'push');
    expect(doc().past).toEqual(['v0', 'v1']);
  });

  it('skip mode keeps history and the redo stack', () => {
    doc().setText('v1', 'push');
    doc().undo();
    expect(doc().future).toEqual(['v1']);
    doc().setText('v0b', 'skip');
    expect(doc()).toMatchObject({ text: 'v0b', past: [], future: ['v1'] });
  });

  it('a new edit clears the redo stack', () => {
    doc().setText('v1', 'push');
    doc().undo();
    doc().setText('v2', 'push');
    expect(doc().future).toEqual([]);
  });

  it('ignores identical text', () => {
    doc().setText('v0', 'push');
    expect(doc().past).toEqual([]);
  });

  it('tracks dirty and saved states', () => {
    doc().setText('v1', 'push');
    expect(doc().saveState).toBe('dirty');
    doc().setText('v0', 'push');
    expect(doc().saveState).toBe('saved');
  });

  it('caps history at 100 entries', () => {
    for (let i = 1; i <= 105; i++) doc().setText(`v${i}`, 'push');
    expect(doc().past).toHaveLength(100);
    expect(doc().past[0]).toBe('v5');
  });
});

describe('undo / redo', () => {
  it('moves text between the stacks and updates saveState', () => {
    useDoc.setState({ file: 'a.json', text: 'v0', saved: 'v0', autosave: false });
    doc().setText('v1', 'push');
    doc().setText('v2', 'push');
    doc().undo();
    expect(doc()).toMatchObject({ text: 'v1', past: ['v0'], future: ['v2'], saveState: 'dirty' });
    doc().undo();
    expect(doc()).toMatchObject({ text: 'v0', past: [], future: ['v1', 'v2'], saveState: 'saved' });
    doc().undo();
    expect(doc().text).toBe('v0');
    doc().redo();
    doc().redo();
    expect(doc()).toMatchObject({ text: 'v2', past: ['v0', 'v1'], future: [] });
    doc().redo();
    expect(doc().text).toBe('v2');
  });
});

describe('edit', () => {
  it('writes a new field like the rest of a .json on one line', () => {
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW, autosave: false });
    expect(doc().edit((d) => ({ ...d, title: 'Pagos' }))).toBe(true);
    expect(doc().text).toBe('{"type":"flow","nodes":[],"edges":[],"title":"Pagos"}');
    expect(doc().past).toEqual([FLOW]);
    expect(doc().saveState).toBe('dirty');
  });

  it.each([
    ['tabs and CRLF', '{\r\n\t"type":  "flow",\r\n\r\n\t"nodes": [ {"id":"a",   "label":"A"} ],\r\n\t"edges": []\r\n}\r\n'],
    ['no final line break', '{\n    "edges": [], "type": "flow",\n    "nodes": [\n        {"label": "A", "id": "a"}]\n}'],
  ])('keeps the format of a .json with %s, and undo and redo give the exact texts', (_name, text) => {
    useDoc.setState({ file: 'a.json', text, saved: text, autosave: false });
    doc().edit((d) => ({ ...d, nodes: [{ ...(Array.isArray(d.nodes) && isObject(d.nodes[0]) ? d.nodes[0] : {}), label: 'B' }] }));
    const edited = text.replace('"A"', '"B"');
    expect(doc().text).toBe(edited);
    doc().undo();
    expect(doc().text).toBe(text);
    doc().redo();
    expect(doc().text).toBe(edited);
  });

  it('edits one page and leaves the others as they were written', () => {
    const other = '{ "id":"q",\n   "name":"Q", "diagram": {"type":"flow","nodes":[  ],"edges":[]} }';
    const text = `{"type":"pages",\n "pages":[\n  {"id":"p","name":"P","diagram":{"type":"flow","nodes":[],"edges":[]}},\n  ${other}\n ]}\n`;
    useDoc.setState({ file: 'a.json', text, saved: text, autosave: false, page: 'p' });
    expect(doc().edit((d) => ({ ...d, title: 'T' }))).toBe(true);
    expect(doc().text).toBe(text.replace('"edges":[]}},', '"edges":[],"title":"T"}},'));
    useDoc.setState({ page: '' });
  });

  it('keeps the format when the whole document is replaced', () => {
    const text = '{ "type":"flow", "nodes":[ ], "edges":[] }\n';
    useDoc.setState({ file: 'a.json', text, saved: text, autosave: false });
    expect(doc().replace({ type: 'flow', nodes: [], edges: [], title: 'T' })).toBe(true);
    expect(doc().text).toBe('{ "type":"flow", "nodes":[ ], "edges":[], "title":"T" }\n');
  });

  it('returns false when the function returns undefined', () => {
    useDoc.setState({ file: 'a.json', text: FLOW, autosave: false });
    expect(doc().edit(() => undefined)).toBe(false);
    expect(doc().text).toBe(FLOW);
  });

  it('returns false for invalid JSON', () => {
    useDoc.setState({ file: 'a.json', text: '{roto', autosave: false });
    const fn = vi.fn((d: JsonObject) => d);
    expect(doc().edit(fn)).toBe(false);
    expect(fn).not.toHaveBeenCalled();
  });

  it('returns false for a read-only format', () => {
    useDoc.setState({ file: 'a.mmd', text: 'graph TD\n  a-->b', autosave: false });
    expect(doc().edit((d) => ({ ...d, title: 'x' }))).toBe(false);
    expect(doc().text).toBe('graph TD\n  a-->b');
  });

  it('writes .oak text that parseOak reads back', () => {
    const start = toOak({ type: 'flow', nodes: [{ id: 'a' }], edges: [] });
    useDoc.setState({ file: 'a.oak', text: start, saved: start, autosave: false });
    const ok = doc().edit((d) => {
      const nodes = Array.isArray(d.nodes) ? d.nodes : [];
      return { ...d, nodes: [...nodes, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] };
    });
    expect(ok).toBe(true);
    expect(doc().text.endsWith('\n')).toBe(true);
    const back = parseOak(doc().text);
    expect(back.errors).toEqual([]);
    expect(isObject(back.data)).toBe(true);
    expect(back.data).toMatchObject({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] });
  });
});

describe('currentResolved', () => {
  const page: JsonObject = { type: 'flow', nodes: [{ id: 'a', class: 'critico' }], edges: [] };
  const pages: JsonObject = { type: 'pages', format: 2, styles: { '.critico': { order: 1, weight: 4 } }, pages: [{ id: 'p', name: 'P', diagram: page }, { id: 'f', name: 'F', diagram: { file: 'otro.json' } }] };
  const open = (doc: JsonObject, at = ''): void => {
    useDoc.setState({ file: 'a.json', text: JSON.stringify(doc), page: at });
  };
  afterEach(() => useDoc.setState({ page: '' }));

  it('is the page on screen with the shared look, the same object until the text changes, and leaves the raw one alone', () => {
    open(pages, 'p');
    expect(currentResolved()).toEqual({ type: 'flow', nodes: [{ id: 'a', weight: 4 }], edges: [] });
    expect(currentResolved()).toBe(currentResolved());
    expect(currentDoc()).toEqual(page);
  });

  it('is the document itself without a format, and nothing for a page in another file', () => {
    open(page);
    expect(currentResolved()).toBe(currentDoc());
    open(pages, 'f');
    expect(currentResolved()).toBeUndefined();
  });
});

describe('persist', () => {
  it('saves and moves through saving to saved', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { saves } = server({ 'a.json': FLOW }, { gate });
    useDoc.setState({ file: 'a.json', text: '{"v":1}', saved: FLOW, saveState: 'dirty', diskConflict: true });
    const pending = doc().persist();
    expect(doc().saveState).toBe('saving');
    release();
    await pending;
    expect(saves()).toEqual([{ file: 'a.json', text: '{"v":1}' }]);
    expect(doc()).toMatchObject({ saved: '{"v":1}', saveState: 'saved', saveError: undefined, diskConflict: false });
  });

  it('stays dirty when the text changed during the save', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    server({ 'a.json': FLOW }, { gate });
    useDoc.setState({ file: 'a.json', text: '{"v":1}', saved: FLOW, autosave: false });
    const pending = doc().persist();
    doc().setText('{"v":2}');
    release();
    await pending;
    expect(doc()).toMatchObject({ saved: '{"v":1}', text: '{"v":2}', saveState: 'dirty' });
  });

  it('sets an error state with the server message', async () => {
    server({ 'a.json': FLOW }, { saveError: 'disco lleno' });
    useDoc.setState({ file: 'a.json', text: '{"v":1}', saved: FLOW });
    await doc().persist();
    expect(doc()).toMatchObject({ saveState: 'error', saveError: 'disco lleno', saved: FLOW });
  });

  it('skips read-only formats and a missing file', async () => {
    const { fetch } = server({});
    useDoc.setState({ file: 'a.mmd', text: 'graph TD', saveState: 'dirty' });
    await doc().persist();
    useDoc.setState({ file: undefined });
    await doc().persist();
    expect(fetch).not.toHaveBeenCalled();
    expect(doc().saveState).toBe('dirty');
  });
});

describe('save against the disk', () => {
  it('sends the last saved text as the base of each save', async () => {
    const { bases } = server({ 'a.json': FLOW });
    useDoc.setState({ file: 'a.json', text: '{"v":1}', saved: FLOW });
    await doc().persist();
    doc().setText('{"v":2}');
    await doc().persist();
    expect(bases()).toEqual([FLOW, '{"v":1}']);
  });

  it('a 409 keeps the banner and the text, writes nothing and stops autosaving until resolved', async () => {
    const disk: Record<string, string> = { 'a.json': '{"otro":1}' };
    const { saves } = server(disk);
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW });
    doc().setText('{"mine":1}');
    await vi.advanceTimersByTimeAsync(700);
    expect(disk['a.json']).toBe('{"otro":1}');
    expect(doc()).toMatchObject({ text: '{"mine":1}', saved: FLOW, diskConflict: true, saveState: 'dirty' });

    doc().setText('{"mine":2}');
    await vi.advanceTimersByTimeAsync(5000);
    expect(saves()).toHaveLength(1);
    expect(doc().diskConflict).toBe(true);
    expect(disk['a.json']).toBe('{"otro":1}');
  });

  it('an agent write that lands before the autosave is not overwritten; «Conservar» then saves over it', async () => {
    const disk: Record<string, string> = { 'a.json': FLOW };
    const { bases } = server(disk);
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW });
    doc().setText('{"mine":3}');
    disk['a.json'] = '{"agent":1}';
    await vi.advanceTimersByTimeAsync(700);
    expect(disk['a.json']).toBe('{"agent":1}');
    expect(doc()).toMatchObject({ text: '{"mine":3}', diskConflict: true });

    await doc().onDiskChange('agente');
    expect(doc()).toMatchObject({ text: '{"mine":3}', diskConflict: true, agentChange: { file: 'a.json', summary: 'agente' } });

    await doc().resolveConflict('mine');
    expect(disk['a.json']).toBe('{"mine":3}');
    expect(bases().at(-1)).toBe('{"agent":1}');
    expect(doc()).toMatchObject({ diskConflict: false, saveState: 'saved', saved: '{"mine":3}' });
  });

  it('a save started while another is in flight waits for it and uses its text as the base', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const disk: Record<string, string> = { 'a.json': FLOW };
    server(disk, { gate });
    useDoc.setState({ file: 'a.json', text: '{"v":1}', saved: FLOW, autosave: false });
    const first = doc().persist();
    doc().setText('{"v":2}');
    const second = doc().persist();
    release();
    await Promise.all([first, second]);
    expect(disk['a.json']).toBe('{"v":2}');
    expect(doc()).toMatchObject({ saved: '{"v":2}', saveState: 'saved', diskConflict: false });
  });
});

describe('autosave', () => {
  it('saves 700ms after the last edit when the text parses', async () => {
    const { saves } = server({ 'a.json': FLOW });
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW });
    doc().setText('{"v":1}');
    await vi.advanceTimersByTimeAsync(400);
    doc().setText('{"v":2}');
    await vi.advanceTimersByTimeAsync(699);
    expect(saves()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saves()).toEqual([{ file: 'a.json', text: '{"v":2}' }]);
    expect(doc().saveState).toBe('saved');
  });

  it('does not save text that does not parse', async () => {
    const { fetch } = server({ 'a.json': FLOW });
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW });
    doc().setText('{"v":');
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetch).not.toHaveBeenCalled();
    expect(doc().saveState).toBe('dirty');
  });

  it('does not schedule while disabled and schedules when re-enabled on a dirty doc', async () => {
    const { saves } = server({ 'a.json': FLOW });
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW });
    doc().setAutosave(false);
    doc().setText('{"v":1}');
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves()).toEqual([]);
    doc().setAutosave(true);
    await vi.advanceTimersByTimeAsync(700);
    expect(saves()).toEqual([{ file: 'a.json', text: '{"v":1}' }]);
  });

  it('persists only the autosave flag', () => {
    useDoc.setState({ file: 'a.json', text: FLOW });
    doc().setAutosave(false);
    const raw = localStorage.getItem('oak-doc');
    const stored: unknown = raw === null ? undefined : JSON.parse(raw);
    expect(stored).toEqual({ state: { autosave: false }, version: 0 });
  });

  it('undo also schedules an autosave', async () => {
    const { saves } = server({ 'a.json': FLOW });
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW, autosave: false });
    doc().setText('{"v":1}', 'push');
    doc().setText('{"v":2}', 'push');
    useDoc.setState({ autosave: true });
    doc().undo();
    await vi.advanceTimersByTimeAsync(700);
    expect(saves()).toEqual([{ file: 'a.json', text: '{"v":1}' }]);
  });
});

describe('onDiskChange', () => {
  it('reloads a clean document and keeps the old text in history', async () => {
    const disk = { 'a.json': '{"disk":1}' };
    server(disk);
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW, future: ['f'] });
    await doc().onDiskChange();
    expect(doc()).toMatchObject({ text: '{"disk":1}', saved: '{"disk":1}', past: [FLOW], future: [], diskConflict: false });
  });

  it('flags a conflict on a dirty document', async () => {
    server({ 'a.json': '{"disk":2}' });
    useDoc.setState({ file: 'a.json', text: '{"mine":1}', saved: FLOW });
    await doc().onDiskChange();
    expect(doc()).toMatchObject({ text: '{"mine":1}', diskConflict: true });
  });

  it('ignores disk text equal to the saved text or to its own last write', async () => {
    const disk: Record<string, string> = { 'a.json': FLOW };
    server(disk);
    useDoc.setState({ file: 'a.json', text: '{"mine":3}', saved: FLOW, autosave: false });
    await doc().onDiskChange();
    expect(doc().diskConflict).toBe(false);
    await doc().persist();
    useDoc.setState({ text: '{"mine":4}', saved: FLOW });
    await doc().onDiskChange();
    expect(doc().diskConflict).toBe(false);
  });

  it('does nothing without an open file', async () => {
    const { fetch } = server({});
    await doc().onDiskChange();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('resolveConflict', () => {
  it("'disk' replaces the text with the disk version", async () => {
    server({ 'a.json': '{"disk":5}' });
    useDoc.setState({ file: 'a.json', text: '{"mine":5}', saved: FLOW, saveState: 'dirty', diskConflict: true, future: ['f'] });
    await doc().resolveConflict('disk');
    expect(doc()).toMatchObject({
      text: '{"disk":5}',
      saved: '{"disk":5}',
      past: ['{"mine":5}'],
      future: [],
      diskConflict: false,
      saveState: 'saved',
    });
  });

  it("'mine' writes the local text over the disk", async () => {
    const disk: Record<string, string> = { 'a.json': '{"disk":6}' };
    const { saves } = server(disk);
    useDoc.setState({ file: 'a.json', text: '{"mine":6}', saved: FLOW, saveState: 'dirty', diskConflict: true });
    await doc().resolveConflict('mine');
    expect(saves()).toEqual([{ file: 'a.json', text: '{"mine":6}' }]);
    expect(disk['a.json']).toBe('{"mine":6}');
    expect(doc()).toMatchObject({ diskConflict: false, saveState: 'saved', saved: '{"mine":6}' });
  });
});

describe('currentDoc', () => {
  it('parses the open document with its codec', () => {
    useDoc.setState({ file: 'a.json', text: FLOW });
    expect(currentDoc()).toEqual({ type: 'flow', nodes: [], edges: [] });
    useDoc.setState({ text: '[1,2]' });
    expect(currentDoc()).toBeUndefined();
    useDoc.setState({ file: 'a.d2', text: 'a -> b' });
    expect(currentDoc()).toBeUndefined();
  });
});

describe('agent changes', () => {
  it('applies an agent write as one undo step and remembers what it replaced', async () => {
    const disk = { 'a.json': '{"agent":1}' };
    server(disk);
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW, past: ['older'], future: ['f'] });
    await doc().onDiskChange('a: label');
    expect(doc()).toMatchObject({ text: '{"agent":1}', saved: '{"agent":1}', past: ['older', FLOW], future: [] });
    expect(doc().agentChange).toEqual({ file: 'a.json', summary: 'a: label', before: FLOW, after: '{"agent":1}' });
    doc().undo();
    expect(doc().text).toBe(FLOW);
    expect(doc().past).toEqual(['older']);
  });

  it('keeps the next local edit as its own step after an agent write', async () => {
    server({ 'a.json': '{"agent":1}' });
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW, lastPush: Date.now() });
    await doc().onDiskChange('x');
    doc().setText('{"mine":1}');
    expect(doc().past).toEqual([FLOW, '{"agent":1}']);
  });

  it('Deshacer restores the previous text and saves it', async () => {
    const disk = { 'a.json': '{"agent":2}' };
    const { saves } = server(disk);
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW });
    await doc().onDiskChange('borra b');
    await doc().undoAgent();
    expect(doc()).toMatchObject({ text: FLOW, saved: FLOW, saveState: 'saved', agentChange: undefined });
    expect(saves()).toEqual([{ file: 'a.json', text: FLOW }]);
    expect(disk['a.json']).toBe(FLOW);
  });

  it('Deshacer after later local edits pushes the previous text as a new step', async () => {
    const { saves } = server({ 'a.json': '{"agent":3}' });
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW, autosave: false });
    await doc().onDiskChange('x');
    doc().setText('{"mine":2}', 'push');
    await doc().undoAgent();
    expect(doc().text).toBe(FLOW);
    expect(doc().past.at(-1)).toBe('{"mine":2}');
    expect(saves()).toEqual([{ file: 'a.json', text: FLOW }]);
  });

  it('asks instead of applying when there are unsaved local edits, and offers no undo', async () => {
    server({ 'a.json': '{"agent":4}' });
    useDoc.setState({ file: 'a.json', text: '{"mine":3}', saved: FLOW });
    await doc().onDiskChange('x');
    expect(doc()).toMatchObject({ text: '{"mine":3}', diskConflict: true, agentChange: { file: 'a.json', summary: 'x' } });
    expect(doc().agentChange?.before).toBeUndefined();
  });

  it('applies an agent write even when it equals the last text this tab saved', async () => {
    const disk: Record<string, string> = { 'a.json': FLOW };
    server(disk);
    useDoc.setState({ file: 'a.json', text: FLOW, saved: FLOW, autosave: false });
    await doc().persist();
    disk['a.json'] = '{"agent":5}';
    await doc().onDiskChange('x');
    disk['a.json'] = FLOW;
    await doc().onDiskChange('vuelve');
    expect(doc().text).toBe(FLOW);
  });

  it('notes agent writes to other files without undo, and clears the note on open or dismiss', async () => {
    server({ 'b.json': FLOW });
    doc().noteAgentChange('c.json', 'crea c');
    expect(doc().agentChange).toEqual({ file: 'c.json', summary: 'crea c' });
    await doc().undoAgent();
    expect(doc().agentChange).toBeUndefined();
    doc().noteAgentChange('c.json', 'crea c');
    doc().dismissAgent();
    expect(doc().agentChange).toBeUndefined();
    doc().noteAgentChange('c.json', 'crea c');
    await doc().open('b.json');
    expect(doc().agentChange).toBeUndefined();
  });
});
