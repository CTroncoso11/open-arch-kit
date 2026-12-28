// @vitest-environment jsdom
import { DOC_ROOT, type JsonObject } from 'oak-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { codecFor } from '../spec/codec';
import { isObject } from 'oak-format/engine/model/model.js';
import { COLLAB_PUSH_MS } from '../store/doc';
import { CONVERT_BUDGET_MS, SOURCE_QUIET_MS, UNDO_CAPTURE_MS } from './binding';
import { sourceOf } from './text-source';
import { closeTabs, exchange, model, openTab, REMOTE, seedOf, send, type Tab } from '../test/tabs';
import { sync } from './yjs';

const code = (tab: Tab): string => tab.store.useDoc.getState().code ?? tab.store.useDoc.getState().text;
const shared = (tab: Tab, format = 'json'): string | undefined => sourceOf(tab.doc, format)?.toString();
/** Types `letters` one by one at the end of the line that holds `after`, like the code panel does. */
function typeAfter(tab: Tab, after: string, letters: string): void {
  for (let i = 0; i < letters.length; i++) {
    const now = code(tab);
    const typed = after + letters.slice(0, i);
    const at = now.indexOf(typed) + typed.length;
    tab.store.useDoc.getState().setText(now.slice(0, at) + letters.charAt(i) + now.slice(at));
  }
}
const labels = (doc: JsonObject | undefined): Record<string, unknown> =>
  Object.fromEntries((Array.isArray(doc?.nodes) ? doc.nodes : []).filter(isObject).map((n) => [String(n.id), n.label]));
const ids = (doc: JsonObject): unknown[] => (Array.isArray(doc.nodes) ? doc.nodes.filter(isObject).map((n) => n.id) : []);

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'Uno' },
    { id: 'b', label: 'Dos' },
    { id: 'c', label: 'Tres' },
  ],
  edges: [],
};

/** Makes each conversion of typed text cost `ms`: the binding times them, and over its budget typing waits for a pause. */
const conversionsTake = (ms: number): void => {
  let clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (clock += ms));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  conversionsTake(0);
});

afterEach(() => {
  closeTabs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('letter by letter co-editing in the code panel', () => {
  it('two people typing in different lines at once converge letter by letter, text and diagram', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    typeAfter(ana, '"Uno', '!');
    exchange(ana, beto);
    for (const [i, [a, b]] of [['1', 'x'], ['2', 'y'], ['3', 'z']].entries()) {
      typeAfter(ana, `"Uno!${'123'.slice(0, i)}`, a ?? '');
      typeAfter(beto, `"Tres${'xyz'.slice(0, i)}`, b ?? '');
      expect(code(beto)).toContain(`"Tres${'xyz'.slice(0, i + 1)}"`);
      exchange(ana, beto);
      expect(shared(ana)).toBe(shared(beto));
      expect(code(beto)).toBe(shared(beto));
    }
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    for (const tab of [ana, beto]) {
      expect(labels(model(tab))).toEqual({ a: 'Uno!123', b: 'Dos', c: 'Tresxyz' });
      expect(labels(codecFor('d1.json').parse(code(tab)))).toEqual({ a: 'Uno!123', b: 'Dos', c: 'Tresxyz' });
    }
  });

  it('each letter is one update of its author, and nobody answers it (no update loops)', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    typeAfter(ana, '"Dos', 'abc');
    expect(ana.made).toBe(3);
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 3);
    exchange(ana, beto);
    expect(beto.made).toBe(0);
    expect(ana.made).toBe(3);
    expect(labels(model(beto)).b).toBe('Dosabc');
    expect(beto.store.useDoc.getState().text).toBe(shared(ana));
  });

  it('in a big document the letters wait for a pause, and still nobody answers them', async () => {
    conversionsTake(CONVERT_BUDGET_MS + 8);
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    for (const letter of 'abc') {
      typeAfter(ana, `"Dos${'abc'.slice(0, 'abc'.indexOf(letter))}`, letter);
      exchange(ana, beto);
    }
    expect(labels(model(beto)).b).toBe('Dosa');
    vi.advanceTimersByTime(COLLAB_PUSH_MS);
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 3);
    exchange(ana, beto);
    expect(beto.made).toBe(0);
    expect(ana.made).toBe(4);
    expect(labels(model(beto)).b).toBe('Dosabc');
    expect(shared(beto)).toBe(shared(ana));
  });

  it('.oak: concurrent typing converges, and the text keeps how each person wrote it', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.oak');
    const beto = await openTab(seed, 2, 'd1.oak');
    typeAfter(ana, 'Uno', ' ');
    exchange(ana, beto);
    typeAfter(ana, 'Uno ', 'A');
    typeAfter(beto, 'Tres', ' B');
    exchange(ana, beto);
    typeAfter(ana, 'Uno A', 'a');
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    expect(shared(ana, 'oak')).toBe(shared(beto, 'oak'));
    for (const tab of [ana, beto]) expect(labels(model(tab))).toEqual({ a: 'Uno Aa', b: 'Dos', c: 'Tres B' });
    expect(shared(ana, 'json')).toBeUndefined();
  });

  it('a canvas edit by one while the other types keeps both, and the typing person keeps their letters', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    typeAfter(ana, '"Uno', ' y');
    exchange(ana, beto);
    beto.store.useDoc.getState().edit((doc) => ({ ...doc, nodes: [...(Array.isArray(doc.nodes) ? doc.nodes : []), { id: 'd', label: 'Cuatro' }] }));
    typeAfter(ana, '"Uno y', ' medio');
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    for (const tab of [ana, beto]) {
      expect(labels(model(tab))).toEqual({ a: 'Uno y medio', b: 'Dos', c: 'Tres', d: 'Cuatro' });
      expect(labels(codecFor('d1.json').parse(code(tab)))).toEqual(labels(model(tab)));
    }
    expect(shared(ana)).toBe(shared(beto));
  });

  it('text that does not parse is shared, the canvas of others keeps the diagram, and a canvas edit meanwhile survives', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    typeAfter(ana, '"Dos', '"');
    exchange(ana, beto);
    expect(codecFor('d1.json').parse(code(beto))).toBeUndefined();
    expect(code(beto)).toBe(shared(ana));
    expect(codecFor('d1.json').parse(beto.store.useDoc.getState().text)).toBeDefined();
    expect(codecFor('d1.json').parse(ana.store.useDoc.getState().text)).toBeUndefined();
    expect(ana.store.useDoc.getState().saveState).toBe('dirty');

    beto.store.useDoc.getState().edit((doc) => ({ ...doc, title: 'Pedidos' }));
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    expect(codecFor('d1.json').parse(code(beto))).toBeUndefined();

    const now = code(ana);
    ana.store.useDoc.getState().setText(now.replace('"Dos""', '"Dos 2"'));
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    for (const tab of [ana, beto]) {
      expect(model(tab).title).toBe('Pedidos');
      expect(labels(model(tab)).b).toBe('Dos 2');
      expect(codecFor('d1.json').parse(code(tab))?.title).toBe('Pedidos');
    }
    expect(ana.store.useDoc.getState().saveState).toBe('saved');
  });

  it('undo in the code panel takes back only this tab\'s letters', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    typeAfter(ana, '"Uno', ' Ana');
    exchange(ana, beto);
    typeAfter(beto, '"Tres', ' Beto');
    exchange(ana, beto);
    ana.store.useDoc.getState().undo();
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    for (const tab of [ana, beto]) {
      expect(labels(model(tab))).toEqual({ a: 'Uno', b: 'Dos', c: 'Tres Beto' });
      expect(code(tab)).toContain('"Tres Beto"');
      expect(code(tab)).not.toContain('Ana');
    }
    ana.store.useDoc.getState().redo();
    expect(labels(model(ana)).a).toBe('Uno Ana');
  });

  it.each([false, true])('undo in the code panel after someone else typed in the same label takes back only this tab\'s letters (text there before: %s)', async (before) => {
    const seed = seedOf({ ...FLOW, title: 'Pedidos' });
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    if (before) {
      typeAfter(beto, '"Dos', '2');
      exchange(ana, beto);
      vi.advanceTimersByTime(UNDO_CAPTURE_MS * 2);
    }
    typeAfter(ana, '"Pedidos', '!a');
    exchange(ana, beto);
    typeAfter(beto, '"Pedidos!a', 'x');
    exchange(ana, beto);
    expect(model(ana).title).toBe('Pedidos!ax');
    ana.store.useDoc.getState().undo();
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    exchange(ana, beto);
    for (const tab of [ana, beto]) {
      expect(model(tab).title).toBe('Pedidosx');
      expect(codecFor('d1.json').parse(code(tab))?.title).toBe('Pedidosx');
      expect(labels(model(tab)).b).toBe(before ? 'Dos2' : 'Dos');
    }
    ana.store.useDoc.getState().redo();
    exchange(ana, beto);
    for (const tab of [ana, beto]) expect(model(tab).title).toBe('Pedidos!ax');
  });

  it('a change by someone who does not write the text (the agent) reaches the text once things are quiet', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    typeAfter(ana, '"Uno', '!');
    const agent = new Y.Doc();
    Y.applyUpdate(agent, Y.encodeStateAsUpdate(ana.doc));
    agent.transact(() => sync.applyChanges(agent.getMap(DOC_ROOT), sync.readDoc(agent), { ...sync.readDoc(agent), title: 'Del agente' }));
    Y.applyUpdate(ana.doc, Y.encodeStateAsUpdate(agent, Y.encodeStateVector(ana.doc)), REMOTE);
    vi.advanceTimersByTime(250);
    expect(codecFor('d1.json').parse(ana.store.useDoc.getState().text)?.title).toBe('Del agente');
    expect(code(ana)).not.toContain('Del agente');
    vi.advanceTimersByTime(SOURCE_QUIET_MS);
    expect(codecFor('d1.json').parse(code(ana))?.title).toBe('Del agente');
    expect(labels(codecFor('d1.json').parse(code(ana))).a).toBe('Uno!');
  });

  it('a view-only tab sees the letters at once and cannot type', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const vera = await openTab(seed, 3, 'd1.json', 'view');
    typeAfter(ana, '"Uno', 'x');
    send(ana, vera);
    expect(code(vera)).toBe(shared(ana));
    typeAfter(vera, '"Dos', 'v');
    expect(vera.made).toBe(0);
    expect(code(vera)).toBe(shared(ana));
  });

  it('a big document turns typing into diagram changes after a pause, each person only their own', async () => {
    conversionsTake(CONVERT_BUDGET_MS + 8);
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    typeAfter(ana, '"Uno', '1');
    exchange(ana, beto);
    const before = ana.made;
    typeAfter(ana, '"Uno1', '23');
    typeAfter(beto, '"Tres', '45');
    expect(ana.made).toBe(before + 2);
    expect(labels(model(ana)).a).toBe('Uno1');
    exchange(ana, beto);
    const now = code(beto);
    const at = now.indexOf('{\n      "id": "c"');
    expect(at).toBeGreaterThan(0);
    beto.store.useDoc.getState().setText(`${now.slice(0, at)}{ "id": "n", "label": "Nuevo" },\n    ${now.slice(at)}`);
    exchange(ana, beto);
    vi.advanceTimersByTime(200);
    exchange(ana, beto);
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    exchange(ana, beto);
    for (const tab of [ana, beto]) {
      expect(ids(model(tab))).toEqual(['a', 'b', 'n', 'c']);
      expect(labels(model(tab))).toEqual({ a: 'Uno123', b: 'Dos', n: 'Nuevo', c: 'Tres45' });
      expect(shared(tab)).toBe(shared(ana));
    }
  });
});

describe('text half typed next to another person', () => {
  /** Types `letters` a key at a time after `after`, and each one reaches the other tab. */
  const typeKeys = (from: Tab, to: Tab, after: string, letters: string): void => {
    [...letters].forEach((letter, i) => {
      typeAfter(from, after + letters.slice(0, i), letter);
      exchange(from, to);
      vi.advanceTimersByTime(120);
      exchange(from, to);
    });
  };
  const APP: JsonObject = { type: 'flow', nodes: [{ id: 'api', label: 'API' }, { id: 'app', label: 'App' }], edges: [] };

  it('a line that starts with the id of a box is not read as another box by who only has the file open', async () => {
    const seed = seedOf(APP);
    const ana = await openTab(seed, 1, 'd1.oak');
    const beto = await openTab(seed, 2, 'd1.oak');
    typeKeys(beto, ana, 'app "App"', '\napi -> app : vuelve');
    vi.advanceTimersByTime(SOURCE_QUIET_MS * 2);
    exchange(ana, beto);
    expect(code(beto)).toContain('\napi -> app : vuelve');
    for (const tab of [ana, beto]) {
      expect(ids(model(tab))).toEqual(['api', 'app']);
      expect(model(tab).edges).toEqual([{ from: 'api', to: 'app', label: 'vuelve' }]);
    }
  });

  it('while the cursor of who typed it stays in the code panel, a repeated id waits; then it gets another one', async () => {
    const seed = seedOf(APP);
    const ana = await openTab(seed, 1, 'd1.oak');
    const beto = await openTab(seed, 2, 'd1.oak');
    const cursor = { clientId: '2', name: 'Beto', color: '#3355aa', anchor: 0, head: 0 };
    ana.cursors.useTextCursors.setState({ cursors: [cursor] });
    beto.cursors.reportTextCursor({ anchor: 0, head: 0 });
    typeKeys(beto, ana, 'app "App"', '\napi');
    ana.store.useDoc.getState().edit((doc) => ({ ...doc, title: 'Pagos' }));
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(SOURCE_QUIET_MS);
      exchange(ana, beto);
    }
    expect(ids(model(beto))).toEqual(['api', 'app', 'api']);
    ana.cursors.useTextCursors.setState({ cursors: [] });
    beto.cursors.reportTextCursor(undefined);
    vi.advanceTimersByTime(SOURCE_QUIET_MS);
    exchange(ana, beto);
    expect(new Set(ids(model(beto))).size).toBe(3);
    expect(model(ana)).toEqual(model(beto));
  });

  it('a half-written line stays when the last change of the text came from another person', async () => {
    const seed = seedOf(APP);
    const ana = await openTab(seed, 1, 'd1.oak');
    const beto = await openTab(seed, 2, 'd1.oak');
    typeKeys(beto, ana, 'app "App"', '\ncola');
    ana.store.useDoc.getState().edit((doc) => ({ ...doc, positions: { api: { x: 10, y: 20 } } }));
    exchange(ana, beto);
    typeKeys(beto, ana, 'cola', ' "Tr');
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(SOURCE_QUIET_MS);
      exchange(ana, beto);
    }
    for (const tab of [ana, beto]) expect(code(tab)).toContain('\ncola "Tr');
  });
});

describe('cursors in the shared text', () => {
  it('shows where the others are, and the cursor follows its letters while people type', async () => {
    const seed = seedOf(FLOW);
    const ana = await openTab(seed, 1, 'd1.json');
    const beto = await openTab(seed, 2, 'd1.json');
    typeAfter(ana, '"Uno', '!');
    exchange(ana, beto);
    const anaAware = new Awareness(ana.doc);
    const betoAware = new Awareness(beto.doc);
    const relay = (from: Awareness, to: Awareness): void => applyAwarenessUpdate(to, encodeAwarenessUpdate(from, [from.clientID]), REMOTE);
    anaAware.setLocalStateField('user', { id: 'u1', name: 'Ana', color: '#aa3355' });
    betoAware.setLocalStateField('user', { id: 'u2', name: 'Beto', color: '#3355aa' });
    const stopAna = ana.cursors.bindTextCursors(anaAware, ana.doc, 'json', 'd1.json');
    const stopBeto = beto.cursors.bindTextCursors(betoAware, beto.doc, 'json', 'd1.json');
    const at = code(ana).indexOf('Tres');
    ana.cursors.reportTextCursor({ anchor: at, head: at + 4 });
    relay(anaAware, betoAware);
    expect(beto.cursors.useTextCursors.getState().cursors).toEqual([{ clientId: '1', name: 'Ana', color: '#aa3355', anchor: at, head: at + 4 }]);

    typeAfter(beto, '"Uno!', 'abc');
    expect(beto.cursors.useTextCursors.getState().cursors[0]?.anchor).toBe(at + 3);
    expect(code(beto).slice(at + 3, at + 7)).toBe('Tres');

    ana.cursors.reportTextCursor(undefined);
    relay(anaAware, betoAware);
    expect(beto.cursors.useTextCursors.getState().cursors).toEqual([]);
    stopAna();
    stopBeto();
  });
});
