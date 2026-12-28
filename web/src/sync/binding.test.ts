// @vitest-environment jsdom
import { DOC_ROOT } from 'oak-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { useLabelEdit, type LabelEdit } from '../components/canvas/label-edit';
import { isObject, type Box, type JsonObject, type Point } from 'oak-format/engine/model/model.js';
import { moveNodes, pinAll } from 'oak-format/engine/model/ops.js';
import { useDoc, type DocAccess } from '../store/doc';
import { useSelection } from '../store/selection';
import { useTools } from '../store/tools';
import { placeAt } from '../test/inplace';
import { setupDom } from '../test/setup-dom';
import { bindDoc, MAX_SHOW_MS, SHOW_MS, showDelay } from './binding';
import { renameRepeatedIds } from './repeated-ids';
import { sync } from './yjs';

setupDom();

describe('showDelay', () => {
  it('waits the usual time for small documents and longer, up to a limit, when showing is slow', () => {
    expect(showDelay(2)).toBe(SHOW_MS);
    expect(showDelay(30)).toBe(120);
    expect(showDelay(400)).toBe(MAX_SHOW_MS);
  });
});

const REMOTE = 'remote';
const SEED: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }], edges: [] };

/** A tab's copy of the shared document; `client` fixes the Yjs client id, which decides which of two creations wins. */
function tab(client: number, from: Y.Doc): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = client;
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(from), REMOTE);
  return doc;
}

/** What `from` has and `to` lacks reaches `to`, as the socket would bring it. */
const send = (from: Y.Doc, to: Y.Doc): void => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)), REMOTE);

let unbind: (() => void) | undefined;

/** Binds `doc` to the store (one tab at a time, like the panel) and shows it. */
function open(doc: Y.Doc, access: DocAccess = 'edit'): void {
  unbind?.();
  unbind = bindDoc(doc, { file: 'd1.json', access, online: () => false });
}

const settle = (): void => {
  vi.advanceTimersByTime(MAX_SHOW_MS);
};

const listOf = (doc: Y.Doc, key: string): JsonObject[] => {
  const list = sync.readDoc(doc)[key];
  return Array.isArray(list) ? list.filter(isObject) : [];
};

const comment = (id: string, text: string): JsonObject => ({ id, x: 10, y: 20, by: text, at: '2026-12-17T10:00:00Z', text });

const addComment = (c: JsonObject): void => {
  useDoc.getState().editFile((doc) => ({ ...doc, comments: [...(Array.isArray(doc.comments) ? doc.comments : []), c] }));
};

const addNode = (id: string, label: string): void => {
  useDoc.getState().editFile((doc) => ({ ...doc, nodes: [...(Array.isArray(doc.nodes) ? doc.nodes : []), { id, label }] }));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  useSelection.getState().clear();
  useLabelEdit.getState().set(undefined);
  useTools.setState({ textEdit: undefined });
});

afterEach(() => {
  unbind?.();
  unbind = undefined;
  vi.useRealTimers();
});

describe('first comment by two people offline', () => {
  const texts = (doc: Y.Doc): unknown[] => listOf(doc, 'comments').map((c) => c.text).sort();

  /** Beto comments offline, then Ana (bound) does too: both create the comment list at once. */
  function race(anaClient: number, betoClient: number): { ana: Y.Doc; beto: Y.Doc } {
    const seed = new Y.Doc();
    sync.setDoc(seed, SEED, REMOTE);
    const ana = tab(anaClient, seed);
    const beto = tab(betoClient, seed);
    open(beto);
    addComment(comment('c1', 'Beto'));
    open(ana);
    addComment(comment('c1', 'Ana'));
    return { ana, beto };
  }

  it.each([
    [1, 2],
    [2, 1],
  ])('both comments survive in both copies (clients %i and %i)', (anaClient, betoClient) => {
    const { ana, beto } = race(anaClient, betoClient);
    send(beto, ana);
    settle();
    open(beto);
    send(ana, beto);
    settle();
    open(ana);
    send(beto, ana);
    settle();

    for (const doc of [ana, beto]) {
      expect(texts(doc)).toEqual(['Ana', 'Beto']);
      expect(new Set(listOf(doc, 'comments').map((c) => c.id)).size).toBe(2);
    }
    expect(JSON.parse(useDoc.getState().text).comments).toHaveLength(2);
  });

  /** Beto's tab, unbound here: what its binding does when Ana's changes arrive (put back what it lost, fix repeated ids). */
  const betoMerges = (ana: Y.Doc, beto: Y.Doc): void => {
    send(ana, beto);
    sync.restoreLost(beto, 'beto-restore');
    renameRepeatedIds(beto, beto.getMap(DOC_ROOT), 'all');
    send(beto, ana);
    settle();
  };

  it('undo in the tab whose list lost takes away only its own comment, and redo brings it back', () => {
    const { ana, beto } = race(1, 2);
    send(beto, ana);
    settle();
    betoMerges(ana, beto);
    expect(texts(ana)).toEqual(['Ana', 'Beto']);
    expect(useDoc.getState().past).toHaveLength(1);

    useDoc.getState().undo();
    settle();
    expect(texts(ana)).toEqual(['Beto']);
    send(ana, beto);
    expect(texts(beto)).toEqual(['Beto']);

    useDoc.getState().redo();
    settle();
    expect(texts(ana)).toEqual(['Ana', 'Beto']);
  });

  it('undo in the tab whose list won keeps the comment the merge put into it, also after redo and undo again', () => {
    const { ana, beto } = race(2, 1);
    send(beto, ana);
    settle();
    betoMerges(ana, beto);
    expect(texts(ana)).toEqual(['Ana', 'Beto']);

    useDoc.getState().undo();
    settle();
    expect(texts(ana)).toEqual(['Beto']);
    send(ana, beto);
    expect(texts(beto)).toEqual(['Beto']);
    expect(JSON.parse(useDoc.getState().text).comments).toHaveLength(1);

    useDoc.getState().redo();
    settle();
    expect(texts(ana)).toEqual(['Ana', 'Beto']);
    useDoc.getState().undo();
    settle();
    expect(texts(ana)).toEqual(['Beto']);
  });

  it('undo keeps a reply someone else added to the comment list this tab created', () => {
    const seed = new Y.Doc();
    sync.setDoc(seed, SEED, REMOTE);
    const ana = tab(1, seed);
    const beto = tab(2, seed);
    open(ana);
    addComment(comment('c1', 'Ana'));
    send(ana, beto);
    const base = sync.readDoc(beto);
    beto.transact(() => sync.applyChanges(beto.getMap(DOC_ROOT), base, { ...base, comments: [...listOf(beto, 'comments'), comment('c2', 'Beto')] }), 'beto');
    send(beto, ana);
    settle();

    useDoc.getState().undo();
    settle();
    expect(texts(ana)).toEqual(['Beto']);
  });
});

describe('first drag by two people offline', () => {
  const NODES: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [] };
  const positionsOf = (doc: Y.Doc): unknown => sync.readDoc(doc).positions;

  it.each([
    [1, 2],
    [2, 1],
  ])('undo takes away only this tab’s position (clients %i and %i)', (anaClient, betoClient) => {
    const seed = new Y.Doc();
    sync.setDoc(seed, NODES, REMOTE);
    const ana = tab(anaClient, seed);
    const beto = tab(betoClient, seed);
    beto.transact(() => sync.applyChanges(beto.getMap(DOC_ROOT), NODES, { ...NODES, positions: { b: { x: 5, y: 5 } } }), 'beto');
    open(ana);
    useDoc.getState().editFile((doc) => ({ ...doc, positions: { a: { x: 1, y: 1 } } }));
    send(beto, ana);
    settle();
    send(ana, beto);
    sync.restoreLost(beto, 'beto-restore');
    send(beto, ana);
    settle();
    expect(positionsOf(ana)).toEqual({ a: { x: 1, y: 1 }, b: { x: 5, y: 5 } });

    useDoc.getState().undo();
    settle();
    expect(positionsOf(ana)).toEqual({ b: { x: 5, y: 5 } });
    send(ana, beto);
    expect(positionsOf(beto)).toEqual({ b: { x: 5, y: 5 } });
  });
});

describe('first drags by two people offline, each pinning the nodes the other one moves', () => {
  const NODES: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [] };
  const BOXES: Record<string, Box> = { a: { x: 0, y: 0, w: 100, h: 40 }, b: { x: 200, y: 0, w: 100, h: 40 } };
  const positionsOf = (doc: Y.Doc): unknown => sync.readDoc(doc).positions;

  /** A canvas drag in the bound tab: every node is pinned where it is shown, then `id` goes to `to`. */
  const drag = (id: string, to: Point): void => {
    useDoc.getState().edit((doc) => moveNodes(pinAll(doc, BOXES), { [id]: to }), 'push', BOXES);
  };

  function shared(anaClient: number, betoClient: number): { ana: Y.Doc; beto: Y.Doc } {
    const seed = new Y.Doc();
    sync.setDoc(seed, NODES, REMOTE);
    sync.ensureContainers(seed, REMOTE);
    return { ana: tab(anaClient, seed), beto: tab(betoClient, seed) };
  }

  it.each([
    [1, 2],
    [2, 1],
  ])('both moves survive in both copies (clients %i and %i)', (anaClient, betoClient) => {
    const { ana, beto } = shared(anaClient, betoClient);
    open(beto);
    drag('b', { x: 500, y: 500 });
    open(ana);
    drag('a', { x: 300, y: 300 });
    send(beto, ana);
    settle();
    open(beto);
    send(ana, beto);
    settle();
    open(ana);
    send(beto, ana);
    settle();

    const both = { a: { x: 300, y: 300 }, b: { x: 500, y: 500 } };
    expect(positionsOf(ana)).toEqual(both);
    expect(positionsOf(beto)).toEqual(both);
  });

  it('undo of the drag whose move a pin replaced gives back that pin and keeps the other move; redo moves it again', () => {
    const { ana, beto } = shared(1, 2);
    const base = sync.readDoc(beto);
    beto.transact(() => sync.applyChanges(beto.getMap(DOC_ROOT), base, { ...base, positions: { a: { x: 0, y: 0 }, b: { x: 500, y: 500 } } }), 'beto');
    open(ana);
    drag('a', { x: 300, y: 300 });
    send(beto, ana);
    settle();
    send(ana, beto);
    expect(positionsOf(ana)).toEqual({ a: { x: 300, y: 300 }, b: { x: 500, y: 500 } });
    expect(positionsOf(beto)).toEqual({ a: { x: 300, y: 300 }, b: { x: 500, y: 500 } });

    useDoc.getState().undo();
    settle();
    expect(positionsOf(ana)).toEqual({ a: { x: 0, y: 0 }, b: { x: 500, y: 500 } });
    send(ana, beto);
    expect(positionsOf(beto)).toEqual({ a: { x: 0, y: 0 }, b: { x: 500, y: 500 } });

    useDoc.getState().redo();
    settle();
    expect(positionsOf(ana)).toEqual({ a: { x: 300, y: 300 }, b: { x: 500, y: 500 } });
  });

  it.each([
    [1, 2],
    [2, 1],
  ])('two moves of the same node end the same in both copies (clients %i and %i)', (anaClient, betoClient) => {
    const { ana, beto } = shared(anaClient, betoClient);
    open(beto);
    drag('a', { x: 500, y: 500 });
    open(ana);
    drag('a', { x: 300, y: 300 });
    send(beto, ana);
    settle();
    open(beto);
    send(ana, beto);
    settle();
    open(ana);
    send(beto, ana);
    settle();

    expect(positionsOf(ana)).toEqual(positionsOf(beto));
    expect([{ x: 300, y: 300 }, { x: 500, y: 500 }]).toContainEqual((positionsOf(ana) as JsonObject).a);
  });
});

describe('a merge renames a node this tab just created', () => {
  const labelEdit = (id: string): LabelEdit => ({ target: { kind: 'node', id }, text: 'Nueva', multiline: false, box: { x: 0, y: 0, w: 10, h: 10 }, place: placeAt({ left: 0, top: 0, width: 10, height: 10 }), serial: 7 });

  /** Ana (bound) and Beto each add «nueva» offline; Ana selects hers and starts renaming it. */
  function race(anaClient: number, betoClient: number): { ana: Y.Doc; beto: Y.Doc } {
    const seed = new Y.Doc();
    sync.setDoc(seed, SEED, REMOTE);
    const ana = tab(anaClient, seed);
    const beto = tab(betoClient, seed);
    beto.transact(() => sync.applyChanges(beto.getMap(DOC_ROOT), SEED, { ...SEED, nodes: [{ id: 'a', label: 'A' }, { id: 'nueva', label: 'De Beto' }] }), 'beto');
    open(ana);
    addNode('nueva', 'De Ana');
    useSelection.getState().select({ kind: 'node', ids: ['nueva'] });
    useLabelEdit.getState().set(labelEdit('nueva'));
    useTools.setState({ textEdit: { id: 'nueva', text: '', box: { x: 0, y: 0, w: 1, h: 1 }, place: placeAt({ left: 0, top: 0, width: 1, height: 1 }) } });
    return { ana, beto };
  }

  const labelOf = (doc: Y.Doc, id: string): unknown => listOf(doc, 'nodes').find((n) => n.id === id)?.label;

  it.each([
    ['renamed here', false],
    ['renamed in the other tab', true],
  ])('selection and editors follow Ana’s node to its new id (%s)', (_how, renamedThere) => {
    const { ana, beto } = race(9, 1);
    if (renamedThere) {
      send(ana, beto);
      expect(renameRepeatedIds(beto, beto.getMap(DOC_ROOT), 'all').fixed).toBe(1);
    }
    send(beto, ana);
    settle();

    const ids = listOf(ana, 'nodes').map((n) => String(n.id));
    const mine = ids.find((id) => labelOf(ana, id) === 'De Ana');
    expect(mine).toBeDefined();
    expect(mine).not.toBe('nueva');
    expect(labelOf(ana, 'nueva')).toBe('De Beto');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: [mine] });
    expect(useLabelEdit.getState().edit).toMatchObject({ target: { kind: 'node', id: mine }, serial: 7 });
    expect(useTools.getState().textEdit?.id).toBe(mine);
  });

  it('moves the selection once the text shows the new id, when the merge arrives while a local edit waits to be sent', () => {
    const { ana, beto } = race(9, 1);
    const nodeIds = (): unknown[] => {
      const nodes: unknown = JSON.parse(useDoc.getState().text).nodes;
      return Array.isArray(nodes) ? nodes.filter(isObject).map((n) => n.id) : [];
    };
    const inspector = useSelection.subscribe(({ selection }) => {
      if (selection.kind === 'node' && !selection.ids.every((id) => nodeIds().includes(id))) useSelection.getState().clear();
    });
    useDoc.getState().editFile((doc) => ({ ...doc, positions: { nueva: { x: 1, y: 1 } } }), 'skip');
    send(beto, ana);
    settle();
    inspector();

    const mine = listOf(ana, 'nodes').find((n) => n.label === 'De Ana')?.id;
    expect(mine).not.toBe('nueva');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: [mine] });
  });

  it('keeps them when it is the other person’s node that gets the new id', () => {
    const { ana, beto } = race(1, 9);
    send(beto, ana);
    settle();

    expect(labelOf(ana, 'nueva')).toBe('De Ana');
    expect(useSelection.getState().selection).toEqual({ kind: 'node', ids: ['nueva'] });
    expect(useLabelEdit.getState().edit?.target).toEqual({ kind: 'node', id: 'nueva' });
  });
});
