// @vitest-environment jsdom
import { DOC_ROOT, DOC_SOURCE } from 'oak-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { Problem } from 'oak-format/engine/analysis/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import type { AssistResult } from '../../../src/assist/ask.ts';
import { AssistError } from '../../../src/assist/errors.ts';
import { resolveRef } from '../../../src/commands/refs.ts';
import { assistApplyTexts } from '../../../src/i18n/assist-apply.ts';
import type { runAsk as RunAsk, Finished } from '../assist/run';
import { readTalks, TALK_STORAGE } from '../assist/talk';
import { codecFor } from '../spec/codec';
import { bindDoc } from '../sync/binding';
import { sourceOf } from '../sync/text-source';
import { sync } from '../sync/yjs';
import { setupDom } from '../test/setup-dom';
import { DEFAULT_SETTINGS, entriesOf, KEY_STORAGE, selectedRefs, useAssist, type AssistEntry } from './assist';
import { useDoc } from './doc';
import type { Selection } from './selected';
import { useSelection } from './selection';
import { useUi } from './ui';

const runAsk = vi.hoisted(() => vi.fn<typeof RunAsk>());
const validate = vi.hoisted(() => vi.fn<(text: string, format: string) => Promise<Problem[]>>());
vi.mock('../assist/run', () => ({ runAsk }));
vi.mock('../drawing/index', () => ({ drawing: { validate, start: () => undefined }, afterFirstPaint: () => undefined }));

setupDom();

const BEFORE = '# la tienda\nflow right\na "A"\nb "B"\n\n# el cobro\na -> b\n';
const AFTER = BEFORE.replace('a -> b\n', 'a -> b\nerr "Error"\na -> err\n');
const usage = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
const problem: Problem = { line: 1, col: 1, endCol: 2, message: 'roto', path: '', fixes: [] };

const answered = (more: Partial<AssistResult> = {}): Finished => {
  const result: AssistResult = { text: AFTER, summary: 'Agregué el error.', changed: true, errors: [], end: 'done', usage, ...more };
  return { steps: [{ id: 1, kind: 'change', state: 'done' }], said: result.summary, usage, result };
};

const initial = useAssist.getState();
const openFile = (file: string, text: string): void => void useDoc.setState({ file, text, saved: text, past: [], future: [], page: undefined, autosave: false });
const last = (): AssistEntry => {
  const entry = useAssist.getState().history.at(-1);
  if (!entry) throw new Error('no entry');
  return entry;
};
const text = (): string => useDoc.getState().text;
const { ask, apply, undoApply, discard, cancel, clearHistory, connect } = initial;

beforeEach(() => {
  sessionStorage.clear();
  useAssist.setState({ ...initial, history: [], keys: {}, settings: DEFAULT_SETTINGS }, true);
  runAsk.mockReset().mockResolvedValue(answered());
  validate.mockReset().mockResolvedValue([]);
  openFile('d.oak', BEFORE);
});

describe('selectedRefs', () => {
  const flow: JsonObject = {
    type: 'flow',
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'x->y' }],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'a', to: 'b', label: 'otra' }, { from: 'x->y', to: 'b' }],
  };

  it.each<[string, Selection, string[]]>([
    ['nothing', { kind: 'none' }, []],
    ['boxes', { kind: 'node', ids: ['a', 'b'] }, ['a', 'b']],
    ['the parts of a sequence, by their paths', { kind: 'node', ids: ['steps.0', 'steps.2'] }, ['steps.0', 'steps.2']],
    ['a zone', { kind: 'zone', id: 'z' }, ['z']],
    ['a lane', { kind: 'lane', id: 'l' }, ['l']],
    ['shapes', { kind: 'shape', ids: ['s'] }, ['s']],
    ['a bit of everything', { kind: 'mixed', nodes: ['a'], shapes: ['s'], zones: ['z'] }, ['a', 'z', 's']],
    ['a connection', { kind: 'edge', index: 1 }, ['b->a']],
    ['the first of two connections between the same boxes', { kind: 'edge', index: 0 }, ['a->b']],
    ['the second one, which only its path names', { kind: 'edge', index: 2 }, ['edges.2']],
    ['a connection that is not there any more', { kind: 'edge', index: 9 }, []],
    ['several connections, two of them between the same boxes', { kind: 'several', nodes: [], shapes: [], zones: [], edges: [2, 0, 1] }, ['edges.2', 'a->b', 'b->a']],
    ['boxes, a zone, a shape and connections', { kind: 'several', nodes: ['a'], shapes: ['s'], zones: ['z'], edges: [1, 9] }, ['a', 'z', 's', 'b->a']],
  ])('gives %s', (_, selection, refs) => {
    expect(selectedRefs(selection, flow)).toEqual(refs);
  });

  it.each([0, 1, 2, 3])('names the connection %i so the commands find that one', (index) => {
    const [ref = ''] = selectedRefs({ kind: 'edge', index }, flow);
    expect(resolveRef(flow, ref)).toEqual({ kind: 'edge', index });
  });

  it('uses the name that each type gives to its connections', () => {
    const er: JsonObject = { type: 'er', entities: [{ id: 'a' }, { id: 'b' }], relations: [{ from: 'a', to: 'b' }, { from: 'a', to: 'b' }] };
    expect(selectedRefs({ kind: 'edge', index: 1 }, er)).toEqual(['relations.1']);
    expect(selectedRefs({ kind: 'edge', index: 1 }, undefined)).toEqual([]);
  });
});

describe('a request', () => {
  it('goes with the text, the selection and the images, and its answer changes nothing yet', async () => {
    connect({ ...DEFAULT_SETTINGS, models: { anthropic: 'm1' } }, { anthropic: ' k ' });
    useSelection.getState().select({ kind: 'edge', index: 0 });
    const image = { type: 'image', media: 'image/png', data: 'AA==' } as const;
    const asked = ask('  agrega un error ', [image]);
    expect(last()).toMatchObject({ status: 'pending', prompt: 'agrega un error', images: [image], selection: ['a->b'], before: BEFORE, model: 'm1', steps: [], said: '' });
    await asked;
    const [input, auth] = runAsk.mock.calls[0] ?? [];
    expect(input).toEqual({ file: 'd.oak', text: BEFORE, prompt: 'agrega un error', images: [image], selection: ['a->b'], past: [] });
    expect(auth).toMatchObject({ provider: 'anthropic', model: 'm1', key: 'k' });
    expect(last()).toMatchObject({ status: 'ready', said: 'Agregué el error.', usage, steps: [{ id: 1, state: 'done' }] });
    expect(text()).toBe(BEFORE);
  });

  it('says which page of a pages document is open, the first one too', async () => {
    const page = (id: string): JsonObject => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: id === 'p1' ? 'a' : 'b', to: 'a' }] } });
    openFile('p.json', JSON.stringify({ type: 'pages', pages: [page('p1'), page('p2')] }));
    await ask('hola');
    expect(runAsk.mock.calls[0]?.[0].page).toBe('p1');
    useDoc.setState({ page: 'p2' });
    useSelection.getState().select({ kind: 'edge', index: 0 });
    await ask('hola');
    expect(runAsk.mock.calls[1]?.[0]).toMatchObject({ page: 'p2', selection: ['b->a'] });
    expect(last().page).toBe('p2');
  });

  it('is only one at a time', async () => {
    const first = ask('uno');
    await ask('dos');
    await first;
    expect(runAsk).toHaveBeenCalledOnce();
    expect(useAssist.getState().history).toHaveLength(1);
  });

  it('ends in its own document when the person opens another one', async () => {
    let end: (finished: Finished) => void = () => undefined;
    runAsk.mockReturnValueOnce(new Promise((ok) => (end = ok)));
    const asked = ask('uno');
    await vi.waitFor(() => expect(runAsk).toHaveBeenCalled());
    openFile('otro.oak', 'flow right\nz "Z"\n');
    end(answered());
    await asked;
    const { history } = useAssist.getState();
    expect(entriesOf(history, { dir: '', file: 'd.oak' }).map(({ status }) => status)).toEqual(['ready']);
    expect(entriesOf(history, { dir: '', file: 'otro.oak' })).toEqual([]);
    expect(readTalks().map(({ file }) => file)).toEqual(['d.oak']);
    expect(await apply(last().id)).toBe(false);
    expect(text()).toBe('flow right\nz "Z"\n');
    openFile('d.oak', BEFORE);
    expect(await apply(last().id)).toBe(true);
    expect(text()).toBe(AFTER);
  });

  it('shows what it does while it does it', async () => {
    runAsk.mockImplementationOnce(async (_input, _auth, { onProgress }) => {
      onProgress({ steps: [{ id: 1, kind: 'read', state: 'running' }], said: 'Le', usage });
      expect(last()).toMatchObject({ status: 'pending', said: 'Le', steps: [{ state: 'running' }] });
      return answered();
    });
    await ask('uno');
    expect(last().status).toBe('ready');
  });

  it('tells what went wrong, and leaves the way free for the next one', async () => {
    runAsk.mockRejectedValueOnce(new AssistError(401, 'La clave no sirve.'));
    await ask('uno');
    expect(last()).toMatchObject({ status: 'error', error: 'La clave no sirve.' });
    await ask('dos');
    expect(last().status).toBe('ready');
  });
});

describe('cancel', () => {
  const stopped = (more: Partial<AssistResult>): void => {
    runAsk.mockImplementationOnce((_input, _auth, { signal }) => new Promise((ok) => signal.addEventListener('abort', () => ok(answered({ end: 'stopped', ...more })))));
  };
  const stopIt = async (): Promise<void> => {
    const asked = ask('uno');
    await vi.waitFor(() => expect(runAsk).toHaveBeenCalled());
    cancel();
    await asked;
  };

  it('leaves what was done, ready to be applied', async () => {
    stopped({});
    await stopIt();
    expect(last()).toMatchObject({ status: 'ready', result: { end: 'stopped' } });
    expect(await apply(last().id)).toBe(true);
    expect(text()).toBe(AFTER);
  });

  it.each([
    ['nothing changed', { text: BEFORE, changed: false }],
    ['what was done has errors', { errors: [problem] }],
  ])('is only a cancelled request when %s', async (_, more) => {
    stopped(more);
    await stopIt();
    expect(last()).toMatchObject({ status: 'error', error: 'Cancelado.', result: undefined });
    expect(readTalks()).toEqual([]);
  });

  it('works before the loop is here, and when the loop gives up', async () => {
    const early = ask('uno');
    cancel();
    await early;
    expect(runAsk).not.toHaveBeenCalled();
    expect(last()).toMatchObject({ status: 'error', error: 'Cancelado.' });
    runAsk.mockImplementationOnce((_input, _auth, { signal }) => new Promise((_, fail) => signal.addEventListener('abort', () => fail(signal.reason))));
    await stopIt();
    expect(last()).toMatchObject({ status: 'error', error: 'Cancelado.' });
  });
});

describe('apply', () => {
  const settled = (status: AssistEntry['status']): Promise<void> => vi.waitFor(() => expect(last().status).toBe(status));
  const toast = (): string | undefined => useUi.getState().toast;

  it('puts the text as it came in one undo step, and takes it back', async () => {
    await ask('uno');
    expect(await apply(last().id)).toBe(true);
    expect(text()).toBe(AFTER);
    expect(validate).not.toHaveBeenCalled();
    undoApply(last().id);
    expect([text(), last().status]).toEqual([BEFORE, 'ready']);
    expect(useDoc.getState().past).toEqual([]);
  });

  it('joins the change to what was done since, and keeps the comments of the file', async () => {
    await ask('uno');
    useDoc.getState().setText(BEFORE.replace('"A"', '"Inicio"'), 'push');
    const first = apply(last().id);
    expect(await apply(last().id)).toBe(false);
    expect(await first).toBe(true);
    await settled('applied');
    expect(text()).toBe(AFTER.replace('"A"', '"Inicio"'));
    expect(validate).toHaveBeenCalledWith(text(), 'oak');
    undoApply(last().id);
    expect(text()).toBe(BEFORE.replace('"A"', '"Inicio"'));
  });

  it('never applies what cannot be drawn once it is joined', async () => {
    await ask('uno');
    const theirs = 'flow right\nb "B"\n';
    useDoc.getState().setText(theirs, 'push');
    validate.mockResolvedValue([problem]);
    await apply(last().id);
    await vi.waitFor(() => expect(toast()).toBe(assistApplyTexts().doesNotFit));
    expect([text(), last().status]).toEqual([theirs, 'ready']);
  });

  it('says so when the document cannot be read now', async () => {
    await ask('uno');
    useDoc.getState().setText('flow right\na "A', 'push');
    await apply(last().id);
    await vi.waitFor(() => expect(toast()).toBe(assistApplyTexts().doesNotFit));
    expect(text()).toBe('flow right\na "A');
  });

  it('joins again what changed while it was checked, and gives up when it never stops', async () => {
    await ask('uno');
    useDoc.getState().setText(BEFORE.replace('"A"', '"A1"'), 'push');
    validate.mockImplementationOnce(async () => {
      useDoc.getState().setText(BEFORE.replace('"A"', '"A2"'), 'push');
      return [];
    });
    await apply(last().id);
    await settled('applied');
    expect(text()).toBe(AFTER.replace('"A"', '"A2"'));

    undoApply(last().id);
    let n = 2;
    validate.mockImplementation(async () => {
      useDoc.getState().setText(BEFORE.replace('"A"', `"A${++n}"`), 'push');
      return [];
    });
    await apply(last().id);
    await vi.waitFor(() => expect(toast()).toBe(assistApplyTexts().stillChanging));
    expect(text()).toBe(BEFORE.replace('"A"', `"A${n}"`));
  });

  it('undoes only while the last thing that happened is the change, and says when it cannot', async () => {
    await ask('uno');
    await apply(last().id);
    const { setText } = useDoc.getState();
    setText(`${AFTER}c "C"\n`, 'push');
    expect([undoApply(last().id), last().status]).toEqual([false, 'applied']);
    setText(AFTER, 'push');
    expect([undoApply(last().id), last().status, text()]).toEqual([false, 'applied', AFTER]);
    useDoc.getState().undo();
    useDoc.getState().undo();
    expect([undoApply(last().id), last().status, text()]).toEqual([true, 'ready', BEFORE]);
  });

  it('leaves nothing to undo when someone had made the same change', async () => {
    await ask('uno');
    useDoc.getState().setText(AFTER, 'push');
    await apply(last().id);
    await settled('applied');
    undoApply(last().id);
    expect(text()).toBe(AFTER);
  });

  it('does not write in another document that was opened while it was checked', async () => {
    await ask('uno');
    useDoc.getState().setText(BEFORE.replace('"A"', '"Inicio"'), 'push');
    const other = 'flow right\nz "Z"\n';
    validate.mockImplementationOnce(async () => {
      openFile('otro.oak', other);
      return [];
    });
    await apply(last().id);
    await vi.waitFor(() => expect(validate).toHaveBeenCalled());
    await Promise.resolve();
    expect([text(), last().status]).toEqual([other, 'ready']);
  });

  it('refuses what has errors, what was discarded and a document that is only looked at', async () => {
    runAsk.mockResolvedValueOnce(answered({ errors: [problem] }));
    await ask('uno');
    expect(await apply(last().id)).toBe(false);
    await ask('dos');
    discard(last().id);
    expect(await apply(last().id)).toBe(false);
    await ask('tres');
    useDoc.setState({ comparing: true });
    expect(await apply(last().id)).toBe(false);
    expect([text(), last().status]).toEqual([BEFORE, 'ready']);
  });

  it('joins each page of a pages document on its own', async () => {
    const pages = (a: string, b: string): string =>
      JSON.stringify({ type: 'pages', pages: [['p1', a], ['p2', b]].map(([id, label]) => ({ id, name: id, diagram: { type: 'flow', nodes: [{ id: 'a', label }], edges: [] } })) }, null, 2);
    openFile('p.json', pages('A', 'B'));
    runAsk.mockResolvedValueOnce(answered({ text: pages('A', 'del asistente') }));
    await ask('uno');
    useDoc.getState().setText(pages('mía', 'B'), 'push');
    await apply(last().id);
    await settled('applied');
    expect(JSON.parse(text())).toEqual(JSON.parse(pages('mía', 'del asistente')));
  });
});

describe('apply in a shared document', () => {
  let ydoc: Y.Doc;
  let theirs: Y.Doc;
  let unbind: () => void;
  const REMOTE = 'remote';
  const start = (): JsonObject => codecFor('d.oak').parse(BEFORE) ?? {};
  const labels = (doc: Y.Doc): Record<string, unknown> => {
    const { nodes } = sync.readDoc(doc);
    return Object.fromEntries((Array.isArray(nodes) ? nodes : []).map((node) => [(node as JsonObject).id, (node as JsonObject).label]));
  };
  const rename = (label: string): void => {
    const doc = sync.readDoc(theirs);
    const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
    theirs.transact(() => sync.applyChanges(theirs.getMap(DOC_ROOT), doc, { ...doc, nodes: nodes.map((node) => ((node as JsonObject).id === 'a' ? { ...(node as JsonObject), label } : node)) }));
  };

  beforeEach(() => {
    ydoc = new Y.Doc();
    sync.setDoc(ydoc, start(), REMOTE);
    ydoc.getMap(DOC_SOURCE).set('oak', new Y.Text(BEFORE));
    theirs = new Y.Doc();
    Y.applyUpdate(theirs, Y.encodeStateAsUpdate(ydoc), REMOTE);
    ydoc.on('update', (update: Uint8Array, origin: unknown) => origin !== REMOTE && Y.applyUpdate(theirs, update, REMOTE));
    theirs.on('update', (update: Uint8Array, origin: unknown) => origin !== REMOTE && Y.applyUpdate(ydoc, update, REMOTE));
    unbind = bindDoc(ydoc, { file: 'd1.oak', access: 'edit', online: () => true });
  });
  afterEach(() => unbind());

  it('writes the text as it came when nobody touched it, and one undo takes it back for everyone', async () => {
    expect(text()).toBe(BEFORE);
    await ask('uno');
    expect(await apply(last().id)).toBe(true);
    expect(labels(theirs)).toEqual({ a: 'A', b: 'B', err: 'Error' });
    expect(sourceOf(theirs, 'oak')?.toString()).toBe(AFTER);
    undoApply(last().id);
    expect(labels(theirs)).toEqual({ a: 'A', b: 'B' });
    expect(text()).toBe(BEFORE);
  });

  it('keeps what another person did since, and undoing takes back only its own', async () => {
    await ask('uno');
    rename('Inicio');
    await vi.waitFor(() => expect(text()).toContain('Inicio'));
    expect(await apply(last().id)).toBe(true);
    await vi.waitFor(() => expect(last().status).toBe('applied'));
    for (const doc of [ydoc, theirs]) expect(labels(doc)).toEqual({ a: 'Inicio', b: 'B', err: 'Error' });
    undoApply(last().id);
    for (const doc of [ydoc, theirs]) expect(labels(doc)).toEqual({ a: 'Inicio', b: 'B' });
  });

  it('keeps a change that is still on its way to the screen', async () => {
    await ask('uno');
    rename('primero');
    await vi.waitFor(() => expect(text()).toContain('primero'));
    rename('segundo');
    expect(text()).not.toContain('segundo');
    await apply(last().id);
    await vi.waitFor(() => expect(last().status).toBe('applied'));
    for (const doc of [ydoc, theirs]) expect(labels(doc)).toEqual({ a: 'segundo', b: 'B', err: 'Error' });
  });

  it('leaves the letters of who is in the middle of a word', async () => {
    await ask('uno');
    const half = BEFORE.replace('b "B"\n', 'b "B"\nc "C');
    const source = sourceOf(theirs, 'oak');
    source?.insert(BEFORE.indexOf('b "B"\n') + 6, 'c "C');
    expect([useDoc.getState().code, text()]).toEqual([half, BEFORE]);
    await apply(last().id);
    await vi.waitFor(() => expect(last().status).toBe('applied'));
    expect(labels(theirs)).toEqual({ a: 'A', b: 'B', err: 'Error' });
    expect(sourceOf(ydoc, 'oak')?.toString()).toContain('c "C');
  });

  it('changes nothing for who can only look', async () => {
    unbind();
    unbind = bindDoc(ydoc, { file: 'd1.oak', access: 'view', online: () => true });
    await ask('uno');
    expect(await apply(last().id)).toBe(false);
    expect(labels(ydoc)).toEqual({ a: 'A', b: 'B' });
  });
});

describe('the memory of a document', () => {
  it('tells the next request what was asked and what the person did with it', async () => {
    await ask('uno');
    await apply(last().id);
    await ask('dos');
    discard(last().id);
    runAsk.mockResolvedValueOnce(answered({ changed: false, summary: 'Son dos pasos.' }));
    await ask('¿qué es esto?');
    await ask('cuatro');
    const past = runAsk.mock.calls[3]?.[0].past;
    expect(past?.map(({ prompt }) => prompt)).toEqual(['uno', 'dos', '¿qué es esto?']);
    expect(past?.map(({ answer }) => answer.split('\n')[1])).toEqual([expect.stringContaining('applied this change'), expect.stringContaining('discarded'), undefined]);
  });

  it('is of each document, and forgetting one leaves the other', async () => {
    await ask('uno');
    openFile('otro.oak', BEFORE);
    await ask('dos');
    expect(runAsk.mock.calls[1]?.[0].past).toEqual([]);
    clearHistory();
    expect(useAssist.getState().history.map(({ file }) => file)).toEqual(['d.oak']);
    expect(readTalks().map(({ file }) => file)).toEqual(['d.oak']);
  });

  it('follows where the person wants the keys to be', async () => {
    connect({ ...DEFAULT_SETTINGS, remember: true }, { anthropic: 'k' });
    await ask('uno');
    expect([localStorage, sessionStorage].map((storage) => [storage.getItem(KEY_STORAGE), storage.getItem(TALK_STORAGE)].map(Boolean))).toEqual([[true, true], [false, false]]);
    connect({ ...DEFAULT_SETTINGS, remember: false }, { anthropic: 'k' });
    expect([localStorage, sessionStorage].map((storage) => [storage.getItem(KEY_STORAGE), storage.getItem(TALK_STORAGE)].map(Boolean))).toEqual([[false, false], [true, true]]);
  });
});

describe('what happens to a change after it was applied', () => {
  it('undoing and doing it again in the editor says so in its request, and to the model', async () => {
    await ask('uno');
    await apply(last().id);
    useDoc.getState().undo();
    expect([text(), last().status]).toEqual([BEFORE, 'ready']);
    useDoc.getState().redo();
    expect(last().status).toBe('applied');
    useDoc.getState().undo();
    await ask('dos');
    expect(runAsk.mock.calls[1]?.[0].past[0]?.answer).toContain('has not applied');
  });

  it('says that nothing went in when the box of the change is not there any more', async () => {
    runAsk.mockResolvedValue(answered({ text: BEFORE.replace('"A"', '"Nuevo"') }));
    await ask('uno');
    const now = '# la tienda\nflow right\nb "B"\n';
    useDoc.getState().setText(now, 'push');
    await apply(last().id);
    await vi.waitFor(() => expect(useUi.getState().toast).toBe(assistApplyTexts().doesNotFit));
    expect([text(), last().status]).toEqual([now, 'ready']);
  });

  it('forgets all when the person leaves, also what still runs', async () => {
    await ask('uno');
    runAsk.mockImplementationOnce((_input, _connection, { signal }) => new Promise((_ok, fail) => signal.addEventListener('abort', () => fail(new DOMException('', 'AbortError')))));
    const running = ask('dos');
    await vi.waitFor(() => expect(runAsk).toHaveBeenCalledTimes(2));
    useAssist.getState().forgetAll();
    await running;
    expect([useAssist.getState().history, readTalks()]).toEqual([[], []]);
  });
});

describe('in a shared document', () => {
  let unbind = (): void => undefined;
  afterEach(() => unbind());
  beforeEach(() => {
    const ydoc = new Y.Doc();
    sync.setDoc(ydoc, codecFor('d.oak').parse(BEFORE) ?? {}, 'remote');
    ydoc.getMap(DOC_SOURCE).set('oak', new Y.Text(BEFORE));
    unbind = bindDoc(ydoc, { file: 'd1.oak', access: 'edit', online: () => true });
  });

  it('a change is a step of its own, with no wait after typing nor before typing again', async () => {
    await ask('uno');
    const typed = BEFORE.replace('"A"', '"Inicio"');
    useDoc.getState().setText(typed);
    await apply(last().id);
    await vi.waitFor(() => expect(last().status).toBe('applied'));
    const applied = text();
    useDoc.getState().setText(applied.replace('"B"', '"Bodega"'));
    useDoc.getState().undo();
    expect(text()).toBe(applied);
    useDoc.getState().undo();
    expect([text(), last().status]).toEqual([typed, 'ready']);
  });
});

it('what another tab writes is read here', async () => {
  const kept = sessionStorage.getItem(TALK_STORAGE);
  expect(kept).toBeNull();
  localStorage.setItem('oak-assist', JSON.stringify({ state: { settings: { ...DEFAULT_SETTINGS, baseUrl: 'http://otra' } }, version: useAssist.persist.getOptions().version ?? 0 }));
  window.dispatchEvent(new StorageEvent('storage', { key: 'oak-assist' }));
  await vi.waitFor(() => expect(useAssist.getState().settings.baseUrl).toBe('http://otra'));
  localStorage.removeItem('oak-assist');
});

/* The last one: what is imported after it is another copy of the modules. */
it('is still there in the next visit, only as text', async () => {
  await ask('uno', [{ type: 'image', media: 'image/png', data: 'SECRETO' }]);
  await apply(last().id);
  const kept = sessionStorage.getItem(TALK_STORAGE) ?? '';
  expect([kept.includes('SECRETO'), kept.includes('flow right')]).toEqual([false, false]);
  vi.resetModules();
  const again = (await import('./assist')).useAssist;
  expect(again.getState().history).toMatchObject([{ file: 'd.oak', prompt: 'uno', status: 'past', said: 'Agregué el error.', outcome: 'applied', images: [], result: undefined }]);
  expect(await again.getState().apply(1)).toBe(false);
});
