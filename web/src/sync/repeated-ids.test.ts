import { DOC_ROOT, type JsonObject } from 'oak-sync';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { dropDanglingRefs, idsByDiagram, renameRepeatedIds } from './repeated-ids';
import { sync } from './yjs';

const exchange = (a: Y.Doc, b: Y.Doc): void => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
};

const ids = (items: unknown): string[] =>
  Array.isArray(items) ? items.flatMap((x) => (typeof x === 'object' && x !== null && 'id' in x && typeof x.id === 'string' ? [x.id] : [])) : [];

function docOf(json: JsonObject): Y.Doc {
  const doc = new Y.Doc();
  sync.setDoc(doc, json);
  return doc;
}

function forked(base: JsonObject): [Y.Doc, Y.Doc] {
  const a = docOf(base);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  return [a, b];
}

const BASE: JsonObject = { type: 'flow', nodes: [{ id: 'cache' }], edges: [], comments: [{ id: 'c', text: 'x' }] };

describe('renameRepeatedIds', () => {
  it('two offline tabs that made the same ids converge on unique ones, both fixing at once', () => {
    const [a, b] = forked(BASE);
    sync.setDoc(a, { ...BASE, nodes: [{ id: 'cache' }, { id: 'cache-2', by: 'a' }], comments: [{ id: 'c', text: 'x' }, { id: 'c-2', text: 'a' }] });
    sync.setDoc(b, { ...BASE, nodes: [{ id: 'cache' }, { id: 'cache-2', by: 'b' }], comments: [{ id: 'c', text: 'x' }, { id: 'c-2', text: 'b' }] });
    exchange(a, b);
    expect(ids(sync.readDoc(a).nodes)).toEqual(expect.arrayContaining(['cache-2', 'cache-2']));

    expect(renameRepeatedIds(a, a.getMap(DOC_ROOT), 'all').fixed).toBe(2);
    expect(renameRepeatedIds(b, b.getMap(DOC_ROOT), 'all').fixed).toBe(2);
    exchange(a, b);

    const doc = sync.readDoc(a);
    expect(sync.readDoc(b)).toEqual(doc);
    for (const list of [doc.nodes, doc.comments]) expect(new Set(ids(list)).size).toBe(3);
    expect(ids(doc.nodes).slice(0, 2)).toEqual(['cache', 'cache-2']);
    expect(renameRepeatedIds(a, a.getMap(DOC_ROOT), 'all').fixed).toBe(0);
  });

  it('a comment-only session renames only the comments', () => {
    const [a, b] = forked(BASE);
    sync.setDoc(a, { ...BASE, nodes: [{ id: 'cache' }, { id: 'n' }], comments: [{ id: 'c', text: 'x' }, { id: 'c-2', text: 'a' }] });
    sync.setDoc(b, { ...BASE, nodes: [{ id: 'cache' }, { id: 'n' }], comments: [{ id: 'c', text: 'x' }, { id: 'c-2', text: 'b' }] });
    exchange(a, b);
    expect(renameRepeatedIds(a, a.getMap(DOC_ROOT), 'comments').fixed).toBe(1);
    const doc = sync.readDoc(a);
    expect(new Set(ids(doc.comments)).size).toBe(3);
    expect(ids(doc.nodes)).toEqual(['cache', 'n', 'n']);
  });

  it('the steps and the actions of who added the box follow its new id, and those of the other person stay', () => {
    const start: JsonObject = { type: 'flow', nodes: [{ id: 'a' }], edges: [], animate: { steps: [{ label: 'uno' }] } };
    const [a, b] = forked(start);
    const added = (by: string): JsonObject => ({
      ...start,
      nodes: [{ id: 'a' }, { id: 'n', by }],
      edges: [{ from: 'a', to: 'n' }],
      animate: {
        steps: [
          { label: 'uno' },
          { ids: ['n'], label: by, actions: [{ do: 'send', packet: 'p', path: ['a', 'n', 'a'] }, { do: 'play', motion: 'm', on: 'n' }, { do: 'set', on: { from: 'a', to: 'n' }, look: { opacity: 1 } }, { do: 'show', on: ['n', { from: 'a', to: 'n' }] }] },
        ],
      },
    });
    sync.setDoc(a, added('ana'));
    sync.setDoc(b, added('beto'));
    exchange(a, b);
    renameRepeatedIds(a, a.getMap(DOC_ROOT), 'all');
    const doc = sync.readDoc(a) as { nodes: { id: string; by?: string }[]; animate: { steps: JsonObject[] } };
    for (const by of ['ana', 'beto']) {
      const id = doc.nodes.find((n) => n.by === by)?.id ?? '';
      const step = doc.animate.steps.find(({ label }) => label === by);
      expect(step).toMatchObject({ ids: [id], actions: [{ path: ['a', id, 'a'] }, { on: id }, { on: { from: 'a', to: id } }, { on: [id, { from: 'a', to: id }] }] });
    }
  });

  it('leaves the same id on different pages alone', () => {
    const page = (id: string): JsonObject => ({ id, doc: { type: 'flow', nodes: [{ id: 'x' }] } });
    const doc = docOf({ pages: [page('p1'), page('p2')] });
    expect(renameRepeatedIds(doc, doc.getMap(DOC_ROOT), 'all').fixed).toBe(0);
  });

  describe('a node two people added offline into the same lane', () => {
    const LANED: JsonObject = {
      type: 'flow',
      nodes: [{ id: 'start' }],
      edges: [],
      lanes: [{ id: 'l1', title: 'Solicitante', nodes: ['start'] }],
      positions: { start: { x: 0, y: 0 } },
    };
    const withNode = (by: string, x: number): JsonObject => ({
      ...LANED,
      nodes: [{ id: 'start' }, { id: 'nueva-accion', by }],
      edges: [{ from: 'start', to: 'nueva-accion' }],
      lanes: [{ id: 'l1', title: 'Solicitante', nodes: ['start', 'nueva-accion'] }],
      positions: { start: { x: 0, y: 0 }, 'nueva-accion': { x, y: 0 } },
    });
    const LOCAL = 'local';
    const merged = (): { a: Y.Doc; b: Y.Doc } => {
      const [a, b] = forked(LANED);
      sync.setDoc(a, withNode('a', 100), LOCAL);
      sync.setDoc(b, withNode('b', 200), LOCAL);
      exchange(a, b);
      return { a, b };
    };
    const lane = (doc: JsonObject): unknown => (Array.isArray(doc.lanes) && typeof doc.lanes[0] === 'object' && doc.lanes[0] !== null && 'nodes' in doc.lanes[0] ? doc.lanes[0].nodes : undefined);

    it('the renamed node keeps its own lane membership, edge and position, the same for everyone', () => {
      const { a, b } = merged();
      renameRepeatedIds(a, a.getMap(DOC_ROOT), 'all');
      renameRepeatedIds(b, b.getMap(DOC_ROOT), 'all');
      exchange(a, b);
      renameRepeatedIds(a, a.getMap(DOC_ROOT), 'all');
      renameRepeatedIds(b, b.getMap(DOC_ROOT), 'all');
      exchange(a, b);

      const doc = sync.readDoc(a);
      expect(sync.readDoc(b)).toEqual(doc);
      const nodeIds = ids(doc.nodes);
      expect(new Set(nodeIds).size).toBe(3);
      const renamed = nodeIds.find((id) => id.startsWith('nueva-accion-'));
      expect(renamed).toBeDefined();
      expect([...(lane(doc) as string[])].sort()).toEqual(['nueva-accion', renamed, 'start'].sort());
      expect(doc.edges).toEqual(expect.arrayContaining([{ from: 'start', to: 'nueva-accion' }, { from: 'start', to: renamed }]));
      expect(Object.keys(doc.positions as JsonObject).sort()).toContain(renamed);
    });

    it('moves the renamed node off the other one when both were added at the same spot', () => {
      const [a, b] = forked(LANED);
      sync.setDoc(a, withNode('a', 100), LOCAL);
      sync.setDoc(b, withNode('b', 100), LOCAL);
      exchange(a, b);
      renameRepeatedIds(a, a.getMap(DOC_ROOT), 'all');
      renameRepeatedIds(b, b.getMap(DOC_ROOT), 'all');
      exchange(a, b);

      const doc = sync.readDoc(a);
      expect(sync.readDoc(b)).toEqual(doc);
      const positions = doc.positions as Record<string, { x: number; y: number }>;
      const renamed = ids(doc.nodes).find((id) => id.startsWith('nueva-accion-')) ?? '';
      expect(positions['nueva-accion']).toEqual({ x: 100, y: 0 });
      expect(positions[renamed]).not.toEqual({ x: 100, y: 0 });
      expect(positions[renamed]?.x).toBe(100);
    });

    it.each([0, 1])('undoing either new node leaves no lane member or position naming a missing node (side %i)', (side) => {
      const [a, b] = forked(LANED);
      a.clientID = 10;
      b.clientID = 20;
      const mine = side === 0 ? a : b;
      const undo = new Y.UndoManager(mine.getMap(DOC_ROOT), { trackedOrigins: new Set([LOCAL]) });
      sync.setDoc(a, withNode('a', 100), LOCAL);
      sync.setDoc(b, withNode('b', 200), LOCAL);
      exchange(a, b);
      renameRepeatedIds(mine, mine.getMap(DOC_ROOT), 'all');
      const root = mine.getMap(DOC_ROOT);
      const before = idsByDiagram(root);
      undo.undo();
      dropDanglingRefs(mine, before, root);
      const doc = sync.readDoc(mine);
      const nodeIds = new Set(ids(doc.nodes));
      expect(nodeIds.size).toBe(2);
      for (const member of lane(doc) as string[]) expect(nodeIds).toContain(member);
      for (const key of Object.keys(doc.positions as JsonObject)) expect(nodeIds).toContain(key);
    });

    it('a member listed twice by one person stays for the editor to report', () => {
      const doc = docOf({ ...LANED, lanes: [{ id: 'l1', title: 'x', nodes: ['start', 'start'] }] });
      expect(renameRepeatedIds(doc, doc.getMap(DOC_ROOT), 'all').fixed).toBe(0);
    });
  });
});
