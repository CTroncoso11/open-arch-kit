import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { runCommand } from '../commands/run.js';
import type { CommandCtx } from '../commands/types.js';
import { applyTextEdits, DOC_ROOT, jsonSync, textEdits, writeText, type JsonObject } from './json-yjs.js';

const sync = jsonSync(Y);

const FLOW: JsonObject = {
  type: 'flow',
  title: 'Pedido',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Validar', kind: 'decision' },
    { id: 'c', label: 'Guardar' },
  ],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
  positions: { a: { x: 0, y: 0 } },
};

const clone = (j: JsonObject): JsonObject => structuredClone(j);

/** Two docs that start in sync and exchange updates by hand. */
function pair(start: JsonObject): { a: Y.Doc; b: Y.Doc; exchange: () => void } {
  const a = sync.docFromJson(start);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const exchange = (): void => {
    const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
    const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
    Y.applyUpdate(b, fromA);
    Y.applyUpdate(a, fromB);
  };
  return { a, b, exchange };
}

describe('json ↔ yjs', () => {
  it('round-trips a document', () => {
    const doc = sync.docFromJson(FLOW);
    expect(sync.readDoc(doc)).toEqual(FLOW);
  });

  it('applies a new state with one update and leaves untouched nodes alone', () => {
    const doc = sync.docFromJson(FLOW);
    const nodes = doc.getMap(DOC_ROOT).get('nodes') as Y.Array<Y.Map<unknown>>;
    const kept = nodes.get(0);
    const next = clone(FLOW);
    (next.nodes as JsonObject[])[1] = { id: 'b', label: 'Revisar', kind: 'decision' };
    let updates = 0;
    doc.on('update', () => updates++);
    sync.setDoc(doc, next);
    expect(updates).toBe(1);
    expect(sync.readDoc(doc)).toEqual(next);
    expect(nodes.get(0)).toBe(kept);
  });

  it('matches nodes by id when they are removed, added or moved', () => {
    const doc = sync.docFromJson(FLOW);
    const next = clone(FLOW);
    next.nodes = [{ id: 'c', label: 'Guardar' }, { id: 'd', label: 'Nuevo' }, { id: 'a', label: 'Recibir' }];
    sync.setDoc(doc, next);
    expect(sync.readDoc(doc)).toEqual(next);
  });

  it('edits arrays without ids by position', () => {
    const doc = sync.docFromJson(FLOW);
    const next = clone(FLOW);
    next.edges = [{ from: 'a', to: 'c' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a', label: 'reintentar' }];
    sync.setDoc(doc, next);
    expect(sync.readDoc(doc)).toEqual(next);
    next.edges = [{ from: 'b', to: 'c' }];
    sync.setDoc(doc, next);
    expect(sync.readDoc(doc)).toEqual(next);
  });

  it('removes keys and changes a value type', () => {
    const doc = sync.docFromJson(FLOW);
    const next = clone(FLOW);
    delete next.positions;
    next.title = { text: 'Pedido', sub: 'v2' };
    sync.setDoc(doc, next);
    expect(sync.readDoc(doc)).toEqual(next);
  });

  it('merges two people editing different nodes at the same time', () => {
    const { a, b, exchange } = pair(FLOW);
    const mine = clone(FLOW);
    (mine.nodes as JsonObject[])[0] = { id: 'a', label: 'Recibir pedido' };
    const theirs = clone(FLOW);
    (theirs.nodes as JsonObject[])[2] = { id: 'c', label: 'Persistir' };
    theirs.positions = { a: { x: 40, y: 0 } };
    sync.setDoc(a, mine);
    sync.setDoc(b, theirs);
    exchange();
    const merged = sync.readDoc(a);
    expect(merged).toEqual(sync.readDoc(b));
    expect((merged.nodes as JsonObject[]).map((n) => n.label)).toEqual(['Recibir pedido', 'Validar', 'Persistir']);
    expect(merged.positions).toEqual({ a: { x: 40, y: 0 } });
  });

  it('keeps both new nodes when two people add one each', () => {
    const { a, b, exchange } = pair(FLOW);
    const mine = clone(FLOW);
    (mine.nodes as JsonObject[]).push({ id: 'x', label: 'Mío' });
    const theirs = clone(FLOW);
    (theirs.nodes as JsonObject[]).push({ id: 'y', label: 'Suyo' });
    sync.setDoc(a, mine);
    sync.setDoc(b, theirs);
    exchange();
    const ids = (sync.readDoc(a).nodes as JsonObject[]).map((n) => n.id);
    expect(ids.slice(0, 3)).toEqual(['a', 'b', 'c']);
    expect([...ids.slice(3)].sort()).toEqual(['x', 'y']);
    expect(sync.readDoc(a)).toEqual(sync.readDoc(b));
  });

  it('undoes only the local change with an UndoManager that tracks its origin', () => {
    const { a, b, exchange } = pair(FLOW);
    const root = a.getMap(DOC_ROOT);
    const undo = new Y.UndoManager(root, { trackedOrigins: new Set(['me']), captureTimeout: 0 });
    const mine = clone(FLOW);
    mine.title = 'Mío';
    sync.setDoc(a, mine, 'me');
    const theirs = clone(FLOW);
    (theirs.nodes as JsonObject[])[0] = { id: 'a', label: 'De Ana' };
    sync.setDoc(b, theirs);
    exchange();
    undo.undo();
    const after = sync.readDoc(a);
    expect(after.title).toBe('Pedido');
    expect((after.nodes as JsonObject[])[0]).toEqual({ id: 'a', label: 'De Ana' });
  });
});

describe('applyChanges (three-way)', () => {
  const nodes = (doc: JsonObject): JsonObject[] => (Array.isArray(doc.nodes) ? doc.nodes.filter((n): n is JsonObject => typeof n === 'object' && n !== null && !Array.isArray(n)) : []);
  const change = (doc: Y.Doc, base: JsonObject, next: JsonObject): void => doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), base, next));

  /** A doc that started as FLOW and was changed by someone else afterwards. */
  function changedByOthers(): Y.Doc {
    const doc = sync.docFromJson(FLOW);
    const theirs = clone(FLOW);
    theirs.title = 'Pedido (de Ana)';
    (theirs.nodes as JsonObject[])[2] = { id: 'c', label: 'Persistir' };
    (theirs.nodes as JsonObject[]).push({ id: 'z', label: 'De Ana' });
    theirs.positions = { a: { x: 40, y: 0 } };
    sync.setDoc(doc, theirs);
    return doc;
  }

  it('touches only what differs between base and next, so changes made meanwhile survive', () => {
    const doc = changedByOthers();
    const mine = clone(FLOW);
    (mine.nodes as JsonObject[])[0] = { id: 'a', label: 'Recibir pedido' };
    change(doc, FLOW, mine);
    const merged = sync.readDoc(doc);
    expect(merged.title).toBe('Pedido (de Ana)');
    expect(nodes(merged).map((n) => n.label)).toEqual(['Recibir pedido', 'Validar', 'Persistir', 'De Ana']);
    expect(merged.positions).toEqual({ a: { x: 40, y: 0 } });
  });

  it('adds, removes and edits by id, keeping fields others changed in the same item', () => {
    const doc = changedByOthers();
    const mine = clone(FLOW);
    mine.nodes = [{ id: 'a', label: 'Recibir' }, { id: 'n', label: 'Nuevo' }, { id: 'c', label: 'Guardar', kind: 'store' }];
    mine.edges = [{ from: 'a', to: 'n' }];
    delete mine.positions;
    change(doc, FLOW, mine);
    const merged = sync.readDoc(doc);
    expect(nodes(merged)).toEqual([
      { id: 'a', label: 'Recibir' },
      { id: 'n', label: 'Nuevo' },
      { id: 'c', label: 'Persistir', kind: 'store' },
      { id: 'z', label: 'De Ana' },
    ]);
    expect(merged.edges).toEqual([{ from: 'a', to: 'n' }]);
    expect(merged.positions).toBeUndefined();
  });

  it('keeps an item deleted by someone else deleted, and does nothing when next equals base', () => {
    const doc = sync.docFromJson(FLOW);
    const theirs = clone(FLOW);
    theirs.nodes = nodes(theirs).filter((n) => n.id !== 'b');
    sync.setDoc(doc, theirs);
    let updates = 0;
    doc.on('update', () => updates++);
    change(doc, FLOW, clone(FLOW));
    expect(updates).toBe(0);
    const mine = clone(FLOW);
    (mine.nodes as JsonObject[])[1] = { id: 'b', label: 'Revisar', kind: 'decision' };
    change(doc, FLOW, mine);
    expect(nodes(sync.readDoc(doc)).map((n) => n.id)).toEqual(['a', 'c']);
  });

  it('merges with a peer editing at the same time', () => {
    const { a, b, exchange } = pair(FLOW);
    const theirs = clone(FLOW);
    (theirs.nodes as JsonObject[])[1] = { id: 'b', label: 'Validar stock', kind: 'decision' };
    sync.setDoc(b, theirs);
    exchange();
    const mine = clone(FLOW);
    mine.title = 'Pedido v2';
    change(a, FLOW, mine);
    exchange();
    const merged = sync.readDoc(b);
    expect(merged).toEqual(sync.readDoc(a));
    expect(merged.title).toBe('Pedido v2');
    expect(nodes(merged)[1]?.label).toBe('Validar stock');
  });

  it('matches repeated ids by occurrence instead of overwriting items by position', () => {
    const start: JsonObject = { type: 'flow', nodes: [], comments: [{ id: 'c-2', by: 'Eva', text: 'de Eva' }] };
    const { a, b, exchange } = pair(start);
    const ana = clone(start);
    ana.comments = [{ id: 'c-2', by: 'Eva', text: 'de Eva' }, { id: 'c-3', by: 'Ana', text: 'de Ana' }];
    change(a, start, ana);
    const bruno = clone(start);
    bruno.comments = [{ id: 'c-2', by: 'Eva', text: 'de Eva' }, { id: 'c-3', by: 'Bruno', text: 'de Bruno' }];
    change(b, start, bruno);
    exchange();
    const seen = sync.readDoc(a);
    const edited = clone(seen);
    const mineAt = (edited.comments as JsonObject[]).findIndex((c) => c.by === 'Bruno');
    (edited.comments as JsonObject[])[mineAt] = { ...(edited.comments as JsonObject[])[mineAt], text: 'de Bruno (resuelto)' };
    const eva = clone(seen);
    (eva.comments as JsonObject[])[0] = { id: 'c-2', by: 'Eva', text: 'de Eva (editado)' };
    change(b, seen, edited);
    change(a, seen, eva);
    exchange();
    const merged = sync.readDoc(a);
    expect(merged).toEqual(sync.readDoc(b));
    const texts = (merged.comments as JsonObject[]).map((c) => `${String(c.by)}: ${String(c.text)}`).sort();
    expect(texts).toEqual(['Ana: de Ana', 'Bruno: de Bruno (resuelto)', 'Eva: de Eva (editado)']);
  });

  it('adds into a list someone else created meanwhile instead of replacing it', () => {
    const start: JsonObject = { type: 'flow', nodes: [] };
    const { a, b, exchange } = pair(start);
    change(a, start, { ...start, comments: [{ id: 'c-1', by: 'Ana', text: 'de Ana' }], positions: { x: { x: 1, y: 1 } } });
    exchange();
    change(b, start, { ...start, comments: [{ id: 'c-2', by: 'Bruno', text: 'de Bruno' }], positions: { y: { x: 2, y: 2 } } });
    exchange();
    const merged = sync.readDoc(a);
    expect((merged.comments as JsonObject[]).map((c) => c.by).sort()).toEqual(['Ana', 'Bruno']);
    expect(merged.positions).toEqual({ x: { x: 1, y: 1 }, y: { x: 2, y: 2 } });
    expect(sync.readDoc(b)).toEqual(merged);
  });

  it('puts back the items of a list or object two people created at the same time', () => {
    const start: JsonObject = { type: 'flow', nodes: [] };
    const { a, b, exchange } = pair(start);
    change(a, start, { ...start, comments: [{ id: 'c-1', by: 'Ana', text: 'de Ana' }], positions: { x: { x: 1, y: 1 } } });
    change(b, start, { ...start, comments: [{ id: 'c-2', by: 'Bruno', text: 'de Bruno' }], positions: { y: { x: 2, y: 2 } } });
    exchange();
    expect((sync.readDoc(a).comments as JsonObject[]).length).toBe(1);
    expect([sync.restoreLost(a), sync.restoreLost(b)].filter(Boolean)).toHaveLength(1);
    exchange();
    const merged = sync.readDoc(a);
    expect((merged.comments as JsonObject[]).map((c) => c.by).sort()).toEqual(['Ana', 'Bruno']);
    expect(merged.positions).toEqual({ x: { x: 1, y: 1 }, y: { x: 2, y: 2 } });
    expect(sync.readDoc(b)).toEqual(merged);
    expect([sync.restoreLost(a), sync.restoreLost(b)]).toEqual([false, false]);
  });

  it('tells which lost list or object each put-back came from, inside the restoring transaction', () => {
    const start: JsonObject = { type: 'flow', nodes: [] };
    const { a, b, exchange } = pair(start);
    change(a, start, { ...start, comments: [{ id: 'c-1', by: 'Ana', text: 'de Ana' }], positions: { x: { x: 1, y: 1 } } });
    change(b, start, { ...start, comments: [{ id: 'c-2', by: 'Bruno', text: 'de Bruno' }], positions: { y: { x: 2, y: 2 } } });
    const created = (doc: Y.Doc): unknown[] => ['comments', 'positions'].map((key) => doc.getMap(DOC_ROOT).get(key));
    const before = new Map([a, b].map((doc) => [doc, created(doc)]));
    exchange();
    const loser = created(a)[0] === before.get(a)?.[0] ? b : a;
    const seen: unknown[] = [];
    let transactions = 0;
    loser.on('beforeTransaction', () => transactions++);
    expect(sync.restoreLost(loser, 'restore', (lost) => seen.push(lost))).toBe(true);
    expect(transactions).toBe(1);
    expect(seen).toHaveLength(2);
    for (const lost of before.get(loser) ?? []) expect(seen).toContain(lost);
  });

  it('builds Yjs types from JSON, ready to insert', () => {
    const doc = new Y.Doc();
    const value = sync.toYjs({ id: 'c-1', tags: ['a', 'b'], at: { x: 1 } });
    expect(value).toBeInstanceOf(Y.Map);
    doc.getMap(DOC_ROOT).set('c', value);
    expect(doc.getMap(DOC_ROOT).toJSON()).toEqual({ c: { id: 'c-1', tags: ['a', 'b'], at: { x: 1 } } });
    expect(sync.toYjs(3)).toBe(3);
  });

  it('puts back what was lost before the next change, with what was added after creating it', () => {
    const start: JsonObject = { type: 'flow', nodes: [] };
    const { a, b, exchange } = pair(start);
    const ana: JsonObject = { ...start, comments: [{ id: 'c-1', by: 'Ana', text: 'de Ana' }] };
    const bruno: JsonObject = { ...start, comments: [{ id: 'c-1', by: 'Bruno', text: 'de Bruno' }] };
    const bruno2: JsonObject = { ...start, comments: [...(bruno.comments as JsonObject[]), { id: 'c-2', by: 'Bruno', text: 'otra' }] };
    change(a, start, ana);
    change(b, start, bruno);
    change(b, bruno, bruno2);
    exchange();
    const [loser, mine, next] = (sync.readDoc(a).comments as JsonObject[])[0]?.by === 'Ana' ? [b, bruno2, { ...bruno2, title: 'T' }] : [a, ana, { ...ana, title: 'T' }];
    change(loser, mine, next);
    exchange();
    const comments = sync.readDoc(a).comments as JsonObject[];
    expect(comments.map((c) => `${String(c.by)}:${String(c.text)}`).sort()).toEqual(['Ana:de Ana', 'Bruno:de Bruno', 'Bruno:otra']);
    expect(sync.readDoc(b)).toEqual(sync.readDoc(a));
  });

  it('does not bring back a list someone deleted after seeing it', () => {
    const start: JsonObject = { type: 'flow', nodes: [] };
    const { a, b, exchange } = pair(start);
    const ana: JsonObject = { ...start, comments: [{ id: 'c-1', by: 'Ana', text: 'de Ana' }] };
    change(a, start, ana);
    exchange();
    change(b, ana, start);
    const bruno: JsonObject = { ...start, comments: [{ id: 'c-2', by: 'Bruno', text: 'de Bruno' }] };
    change(b, start, bruno);
    exchange();
    expect(sync.restoreLost(a)).toBe(false);
    expect(sync.readDoc(a)).toEqual(bruno);
  });

  it('edits the right item of a repeated id from a stale local copy, and leaves the other one alone', () => {
    const start: JsonObject = { type: 'flow', nodes: [], comments: [{ id: 'c-2', by: 'Eva', text: 'de Eva' }] };
    for (const anaFirst of [true, false]) {
      const { a, b, exchange } = pair(start);
      const ana: JsonObject = { ...start, comments: [{ id: 'c-2', by: 'Eva', text: 'de Eva' }, { id: 'c-3', by: 'Ana', text: 'de Ana' }] };
      const bruno: JsonObject = { ...start, comments: [{ id: 'c-2', by: 'Eva', text: 'de Eva' }, { id: 'c-3', by: 'Bruno', text: 'de Bruno' }] };
      if (anaFirst) change(a, start, ana);
      change(b, start, bruno);
      if (!anaFirst) change(a, start, ana);
      exchange();
      const resolved: JsonObject = { ...start, comments: [{ id: 'c-2', by: 'Eva', text: 'de Eva' }, { id: 'c-3', by: 'Bruno', text: 'de Bruno (resuelto)' }] };
      change(b, bruno, resolved);
      exchange();
      const texts = (sync.readDoc(a).comments as JsonObject[]).map((c) => `${String(c.by)}: ${String(c.text)}`).sort();
      expect(texts).toEqual(['Ana: de Ana', 'Bruno: de Bruno (resuelto)', 'Eva: de Eva']);
    }
  });
});

describe('shared containers', () => {
  const START: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [] };
  const LOCAL = 'local';

  /** Two tabs on a document the server created, with the shared containers already in it. */
  function served(): { a: Y.Doc; b: Y.Doc; exchange: () => void } {
    const server = sync.docFromJson(START);
    expect(sync.ensureContainers(server)).toBe(true);
    const a = new Y.Doc();
    const b = new Y.Doc();
    Y.applyUpdate(a, Y.encodeStateAsUpdate(server));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(server));
    const exchange = (): void => {
      const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
      const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
      Y.applyUpdate(b, fromA);
      Y.applyUpdate(a, fromB);
    };
    return { a, b, exchange };
  }

  const comment = (id: string, by: string): JsonObject => ({ id, on: 'b', by, text: `de ${by}` });
  const addComment = (doc: Y.Doc, c: JsonObject): void => {
    const base = sync.readDoc(doc);
    const next = { ...base, comments: [...((base.comments as JsonObject[] | undefined) ?? []), c] };
    doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), base, next), LOCAL);
  };
  const byOf = (doc: Y.Doc): string[] => ((sync.readDoc(doc).comments as JsonObject[] | undefined) ?? []).map((c) => String(c.by)).sort();

  it('hides empty shared containers and a round trip changes nothing', () => {
    const { a } = served();
    expect(sync.readDoc(a)).toEqual(START);
    let updates = 0;
    a.on('update', () => updates++);
    sync.setDoc(a, sync.readDoc(a));
    expect(updates).toBe(0);
    expect(sync.ensureContainers(a)).toBe(false);
  });

  it('a JSON without comments empties the list but keeps it shared', () => {
    const { a } = served();
    const list = a.getMap(DOC_ROOT).get('comments');
    addComment(a, comment('c1', 'Ana'));
    sync.setDoc(a, START);
    expect(sync.readDoc(a)).toEqual(START);
    expect(a.getMap(DOC_ROOT).get('comments')).toBe(list);
  });

  it('two people adding the first comment offline both keep it, and each undo removes only its own', () => {
    const { a, b, exchange } = served();
    const undoA = new Y.UndoManager(a.getMap(DOC_ROOT), { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 });
    const undoB = new Y.UndoManager(b.getMap(DOC_ROOT), { trackedOrigins: new Set([LOCAL]), captureTimeout: 0 });
    addComment(a, comment('c1', 'Ana'));
    addComment(b, comment('c2', 'Bruno'));
    exchange();
    expect(byOf(a)).toEqual(['Ana', 'Bruno']);
    expect(byOf(b)).toEqual(['Ana', 'Bruno']);

    undoA.undo();
    undoA.redo();
    exchange();
    undoB.undo();
    exchange();
    expect(byOf(a)).toEqual(['Ana']);
    expect(byOf(b)).toEqual(['Ana']);

    undoA.undo();
    exchange();
    expect(byOf(a)).toEqual([]);
    expect(sync.readDoc(b)).toEqual(sync.readDoc(a));
  });

  it('two people dragging a node first offline both keep their position in one shared object', () => {
    const { a, b, exchange } = served();
    const drag = (doc: Y.Doc, id: string, x: number): void => {
      const base = sync.readDoc(doc);
      const next = { ...base, positions: { ...((base.positions as JsonObject | undefined) ?? {}), [id]: { x, y: 0 } } };
      doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), base, next), LOCAL);
    };
    drag(a, 'a', 10);
    drag(b, 'b', 20);
    exchange();
    expect(sync.readDoc(a).positions).toEqual({ a: { x: 10, y: 0 }, b: { x: 20, y: 0 } });
  });

  it('adds the containers to each page diagram too', () => {
    const doc = sync.docFromJson({ pages: [{ id: 'p1', doc: { type: 'flow', nodes: [] } }] });
    sync.ensureContainers(doc);
    const page = ((doc.getMap(DOC_ROOT).get('pages') as Y.Array<Y.Map<unknown>>).get(0).get('doc') as Y.Map<unknown>);
    expect(page.get('positions')).toBeInstanceOf(Y.Map);
    expect(sync.readDoc(doc)).toEqual({ pages: [{ id: 'p1', doc: { type: 'flow', nodes: [] } }] });
  });

  it('adds none to a body or a column, which also say a type', () => {
    const file: JsonObject = { type: 'flow', format: 3, nodes: [], edges: [], bodies: { b: { format: 'json', text: '{}', type: 'Pedido' } }, datasets: { d: { columns: [{ name: 'n', type: 'text' }], rows: [] } } };
    const doc = sync.docFromJson(file);
    sync.ensureContainers(doc);
    const next: JsonObject = { ...file, bodies: { b: { format: 'json', text: '{}' } } };
    doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), file, next));
    expect(sync.readDoc(doc)).toEqual(next);
  });

  it('ensureContainersIn adds them only within the values it is given', () => {
    const doc = sync.docFromJson({ type: 'pages', pages: [{ id: 'p1', doc: { type: 'flow' } }, { id: 'p2', doc: { type: 'flow' } }] });
    const root = doc.getMap(DOC_ROOT);
    const pageDoc = (i: number): Y.Map<unknown> => (root.get('pages') as Y.Array<Y.Map<unknown>>).get(i).get('doc') as Y.Map<unknown>;
    expect(sync.ensureContainersIn(doc, [(root.get('pages') as Y.Array<Y.Map<unknown>>).get(1)])).toBe(true);
    expect(pageDoc(1).get('comments')).toBeInstanceOf(Y.Array);
    expect(pageDoc(0).get('comments')).toBeUndefined();
    expect(root.get('comments')).toBeUndefined();
    expect(sync.ensureContainersIn(doc, [root])).toBe(true);
    expect(root.get('positions')).toBeInstanceOf(Y.Map);
    expect(pageDoc(0).get('positions')).toBeInstanceOf(Y.Map);
    expect(sync.ensureContainersIn(doc, [pageDoc(1), 'texto'])).toBe(false);
  });
});

describe('shared text edits', () => {
  /** A small seeded random, so a failure repeats. */
  const random = (seed: number): (() => number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  it('textEdits turns one text into the other, line by line', () => {
    const next = random(7);
    const pick = (list: readonly string[]): string => list[Math.floor(next() * list.length)] ?? '';
    const words = ['a', 'bb', 'nodo', '{', '}', '"id": "x"', ''];
    for (let round = 0; round < 300; round++) {
      const line = (): string => `${pick(words)} ${pick(words)}`;
      const from = Array.from({ length: Math.floor(next() * 12) }, line).join('\n');
      const lines = from.split('\n');
      for (let k = 0; k < 3; k++) {
        const at = Math.floor(next() * (lines.length + 1));
        const roll = next();
        if (roll < 0.33) lines.splice(at, 0, line());
        else if (roll < 0.66) lines.splice(at, 1);
        else lines[at] = `${lines[at] ?? ''}${pick(words)}`;
      }
      const to = lines.join('\n');
      expect(applyTextEdits(from, textEdits(from, to))).toBe(to);
    }
  });

  it('textEdits leaves unchanged lines alone and keeps the common part of a changed line', () => {
    const from = 'flow\na: Uno\nb: Dos\nc: Tres\n';
    expect(textEdits(from, 'flow\na: Uno!\nb: Dos\nc: Tres 3\n')).toEqual([
      { index: 11, remove: 0, insert: '!' },
      { index: 26, remove: 0, insert: ' 3' },
    ]);
    expect(textEdits(from, from)).toEqual([]);
  });

  it('writeText changes only what differs, so a cursor elsewhere stays on its letter', () => {
    const doc = new Y.Doc();
    const text = doc.getText('t');
    text.insert(0, 'flow\na: Uno\nb: Dos\n');
    const cursor = Y.createRelativePositionFromTypeIndex(text, 17);
    let updates = 0;
    doc.on('update', () => updates++);
    doc.transact(() => writeText(text, 'flow\na: Uno y medio\nb: Dos\n'));
    expect(text.toString()).toBe('flow\na: Uno y medio\nb: Dos\n');
    expect(updates).toBe(1);
    expect(Y.createAbsolutePositionFromRelativePosition(cursor, doc)?.index).toBe(17 + ' y medio'.length);
    expect(writeText(text, text.toString())).toBe(false);
    expect(updates).toBe(1);
  });
});

describe('styles that two people edit at once', () => {
  const CTX: CommandCtx = { boxes: {}, now: '2026-12-24T10:00:00.000Z', author: { name: 'Ana', agent: false } };

  /** Both run their `style_rule` on the same document, and then get the changes of the other. */
  function together(start: JsonObject, mine: JsonObject, theirs: JsonObject): JsonObject {
    const { a, b, exchange } = pair(start);
    for (const [doc, args] of [[a, mine], [b, theirs]] as const) {
      const { doc: next } = runCommand(start, { name: 'style_rule', args }, CTX);
      if (!next) throw new Error('sin cambios');
      doc.transact(() => sync.applyChanges(doc.getMap(DOC_ROOT), start, next));
    }
    exchange();
    sync.restoreLost(a);
    sync.restoreLost(b);
    exchange();
    expect(sync.readDoc(a)).toEqual(sync.readDoc(b));
    return sync.readDoc(a);
  }
  const styled: JsonObject = { ...FLOW, format: 2, styles: { '.x': { order: 1, fill: '#ffffff', opacity: 1 } } };

  it('keeps the style that each one makes, also when they are the first ones', () => {
    const one = { action: 'set_style', name: '.uno', look: { opacity: 0.1 } };
    const two = { action: 'set_style', name: '.dos', look: { opacity: 0.2 } };
    for (const start of [FLOW, styled]) {
      const merged = together(start, one, two);
      expect(merged.format).toBe(2);
      expect(merged.styles).toMatchObject({ '.uno': { opacity: 0.1 }, '.dos': { opacity: 0.2 } });
    }
  });

  it('keeps both changes of two properties of one style', () => {
    const merged = together(styled, { action: 'set_style', name: '.x', look: { fill: '#000000' } }, { action: 'set_style', name: '.x', look: { opacity: 0.5 } });
    expect(merged.styles).toEqual({ '.x': { order: 1, fill: '#000000', opacity: 0.5 } });
  });
});

it('reads many empty lists and objects in little time', () => {
  const doc = new Y.Doc();
  const empty = Array.from({ length: 40_000 }, (_, i) => (i % 2 === 0 ? [] : {}));
  jsonSync(Y).setDoc(doc, { type: 'flow', nodes: empty });
  const start = performance.now();
  expect(jsonSync(Y).readDoc(doc).nodes).toEqual(empty);
  expect(performance.now() - start).toBeLessThan(3000);
});
