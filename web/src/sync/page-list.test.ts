// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { runUi } from '../commands/run';
import { loadCodecs } from '../spec/codec';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { useDoc } from '../store/doc';
import { setupDom } from '../test/setup-dom';
import { bindDoc, MAX_SHOW_MS } from './binding';
import { sync } from './yjs';

setupDom();

const REMOTE = 'remote';
const SEED: JsonObject = { type: 'flow', format: 2, nodes: [{ id: 'a', label: 'A' }], edges: [] };
const NEW_PAGE: JsonObject = { type: 'flow', nodes: [{ id: 'x', label: 'X' }], edges: [] };

function tab(client: number, from: Y.Doc): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = client;
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(from), REMOTE);
  return doc;
}
const send = (from: Y.Doc, to: Y.Doc): void => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), REMOTE);
const settle = (): void => void vi.advanceTimersByTime(MAX_SHOW_MS);

let unbind: (() => void) | undefined;
let file = 'd1.json';
function open(doc: Y.Doc): void {
  unbind?.();
  unbind = bindDoc(doc, { file, access: 'edit', online: () => false });
  useDoc.setState({ page: undefined });
}

const list = (value: unknown): JsonObject[] => (Array.isArray(value) ? value.filter(isObject) : []);
const pages = (doc: Y.Doc): JsonObject[] => list(sync.readDoc(doc).pages);
const names = (doc: Y.Doc): unknown[] => pages(doc).map(({ name }) => name).sort();
const labels = (doc: Y.Doc, page?: string): unknown[] => {
  const file = sync.readDoc(doc);
  const at = page === undefined ? file : list(file.pages).find(({ id }) => id === page)?.diagram;
  return isObject(at) ? list(at.nodes).map(({ label }) => label).sort() : [];
};
const addPage = (name: string): void => void runUi('page_add', { name, diagram: NEW_PAGE });
const rename = (label: string): void => void useDoc.getState().edit((doc) => ({ ...doc, nodes: list(doc.nodes).map((node) => (node.id === 'a' ? { ...node, label } : node)) }));
const addNode = (id: string): void => void useDoc.getState().edit((doc) => ({ ...doc, nodes: [...list(doc.nodes), { id, label: id.toUpperCase() }] }));

function two(): { ana: Y.Doc; beto: Y.Doc } {
  const seed = new Y.Doc();
  sync.setDoc(seed, SEED, REMOTE);
  sync.ensureContainers(seed);
  return { ana: tab(1, seed), beto: tab(2, seed) };
}

beforeEach(async () => {
  await loadCodecs();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(() => {
  unbind?.();
  unbind = undefined;
  vi.useRealTimers();
});

describe.each(['d1.json', 'd1.oak'])('the second page of a shared document (%s)', (name) => {
  beforeEach(() => {
    file = name;
  });

  it('keeps the diagram as the first page', () => {
    const { ana } = two();
    open(ana);
    addPage('Two');
    expect(names(ana)).toEqual(['Página 1', 'Two']);
    expect(labels(ana, 'page-1')).toEqual(['A']);
    expect(sync.readDoc(ana).format).toBe(2);
    expect(sync.readDoc(ana).nodes).toBeUndefined();
  });

  it('is undone and made again, also with the edits before and after it', () => {
    const { ana } = two();
    open(ana);
    rename('B');
    addPage('Two');
    rename('C');
    const { undo, redo } = useDoc.getState();
    undo();
    expect(labels(ana, 'page-1')).toEqual(['B']);
    undo();
    expect(sync.readDoc(ana).type).toBe('flow');
    expect(labels(ana)).toEqual(['B']);
    undo();
    expect(labels(ana)).toEqual(['A']);
    redo();
    redo();
    expect(labels(ana, 'page-1')).toEqual(['B']);
    expect(names(ana)).toEqual(['Página 1', 'Two']);
    redo();
    expect(labels(ana, 'page-1')).toEqual(['C']);
  });

  it('an undo keeps what another person drew in the first page since', () => {
    const { ana, beto } = two();
    open(ana);
    addPage('Two');
    send(ana, beto);
    beto.transact(() => {
      const now = sync.readDoc(beto);
      const edited = structuredClone(now);
      const diagram = list(edited.pages)[0]?.diagram;
      if (isObject(diagram)) diagram.nodes = [{ id: 'a', label: 'B' }, { id: 'b', label: 'NEW' }];
      sync.applyChanges(beto.getMap('doc'), now, edited);
    });
    send(beto, ana);
    settle();
    useDoc.getState().undo();
    settle();
    expect(sync.readDoc(ana).type).toBe('flow');
    expect(labels(ana)).toEqual(['B', 'NEW']);
    useDoc.getState().redo();
    settle();
    expect(labels(ana, 'page-1')).toEqual(['B', 'NEW']);
    expect(names(ana)).toEqual(['Página 1', 'Two']);
    send(ana, beto);
    expect(sync.readDoc(beto)).toEqual(sync.readDoc(ana));
  });

  it('an undo keeps the pages of others', () => {
    const { ana, beto } = two();
    open(ana);
    addPage('Two');
    send(ana, beto);
    beto.transact(() => {
      const now = sync.readDoc(beto);
      sync.applyChanges(beto.getMap('doc'), now, { ...now, pages: [...list(now.pages), { id: 'three', name: 'Three', diagram: NEW_PAGE }] });
    });
    send(beto, ana);
    settle();
    useDoc.getState().undo();
    settle();
    expect(names(ana)).toEqual(['Página 1', 'Three']);
    expect(labels(ana, 'page-1')).toEqual(['A']);
    useDoc.getState().redo();
    settle();
    expect(names(ana)).toEqual(['Página 1', 'Three', 'Two']);
  });

  it('what another person was drawing at the same time goes to the first page', () => {
    const { ana, beto } = two();
    open(ana);
    addPage('Two');
    open(beto);
    addNode('b');
    rename('B');
    send(ana, beto);
    settle();
    expect(names(beto)).toEqual(['Página 1', 'Two']);
    expect(labels(beto, 'page-1')).toEqual(['B', 'B']);
    expect(sync.readDoc(beto).nodes ?? []).toEqual([]);
    send(beto, ana);
    expect(sync.readDoc(ana)).toEqual(sync.readDoc(beto));
  });

  it('an edit made before the list of pages shows goes to the first page', () => {
    const { ana, beto } = two();
    open(ana);
    addPage('Two');
    open(beto);
    send(ana, beto);
    addNode('b');
    settle();
    expect(labels(beto, 'page-1')).toEqual(['A', 'B']);
  });

  it.each([
    [1, 2],
    [2, 1],
  ])('two people who add a page at once keep both, and one first page (clients %i and %i)', (one, other) => {
    const seed = two().ana;
    const [ana, beto] = [tab(one, seed), tab(other, seed)];
    open(ana);
    addPage('Ana');
    open(beto);
    addPage('Beto');
    // The tab whose list lost puts its page back when it gets the other one.
    send(ana, beto);
    settle();
    open(ana);
    send(beto, ana);
    settle();
    send(ana, beto);
    settle();
    expect([names(ana), names(beto)]).toEqual([['Ana', 'Beto', 'Página 1'], ['Ana', 'Beto', 'Página 1']]);
    expect(labels(ana, 'page-1')).toEqual(['A']);
    expect(new Set(pages(ana).map(({ id }) => id)).size).toBe(3);
  });
});
