// @vitest-environment jsdom
import { DOC_META } from 'oak-sync';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Awareness } from 'y-protocols/awareness';
import * as Y from 'yjs';
import { isObject, type JsonObject } from 'oak-format/engine/model/model.js';
import { COLLAB_PUSH_MS, useDoc } from '../store/doc';
import { json, notFound, setupDom, stubFetch } from '../test/setup-dom';
import { SHOW_MS, UNDO_CAPTURE_MS } from './binding';
import { useMode } from './mode';
import { applyProposal, discardProposal, PROPOSAL_KEY, proposalDiff, watchProposal, type ConnectorProposal } from './proposal';
import { closeCloudDoc, configureSync, openCloudDoc } from './session';
import { forgetCloudUser } from './user';
import { sync } from './yjs';

setupDom();

const REMOTE = 'remote';
const LINK = 'link';
const node = (id: string, label = id.toUpperCase()): JsonObject => ({ id, label });
const flow = (...list: JsonObject[]): JsonObject => ({ type: 'flow', nodes: list, edges: [] });
const SOURCE = { repo: 'shop', commit: 'abc1234def', at: '2026-12-17T10:00:00Z' };
const PROPOSAL: JsonObject = {
  source: SOURCE,
  summary: { added: 1, removed: 0, changed: 0 },
  base: { type: 'flow', nodes: [node('a')] },
  content: { type: 'flow', nodes: [node('a'), node('b')] },
};

const nodesOf = (doc: JsonObject): JsonObject[] => (Array.isArray(doc.nodes) ? doc.nodes.filter(isObject) : []);
const ids = (doc: JsonObject): unknown[] => nodesOf(doc).map((n) => n.id);

let server: Y.Doc;
const settle = (): void => {
  vi.advanceTimersByTime(COLLAB_PUSH_MS + SHOW_MS);
};
const serverDoc = (): JsonObject => sync.readDoc(server);
const propose = (proposal: JsonObject = PROPOSAL): void =>
  server.transact(() => {
    server.getMap(DOC_META).set(PROPOSAL_KEY, proposal);
  }, LINK);

/** Relays updates both ways between `doc` and the fake server, like the socket would. */
function connect(doc: Y.Doc): void {
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), REMOTE);
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) Y.applyUpdate(server, update, REMOTE);
  });
  server.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) Y.applyUpdate(doc, update, REMOTE);
  });
}

interface Seen {
  proposal: ConnectorProposal | undefined;
  ydoc: Y.Doc | undefined;
}

async function open(): Promise<Seen[]> {
  let ready: (() => void) | undefined;
  configureSync({
    wsBase: () => 'ws://test',
    persistence: () => ({ destroy: () => undefined }),
    provider: (_url, _room, doc, on) => {
      connect(doc);
      ready = () => {
        on.status('online');
        on.synced(true);
      };
      const awareness = new Awareness(doc);
      return { awareness, send: () => undefined, connect: () => undefined, disconnect: () => undefined, destroy: () => awareness.destroy() };
    },
  });
  const seen: Seen[] = [];
  stopWatch = watchProposal((proposal, ydoc) => seen.push({ proposal, ydoc }));
  await openCloudDoc({ id: 'd1', title: 'Pagos', format: 'json', role: 'owner' });
  ready?.();
  settle();
  return seen;
}

const openDoc = (seen: Seen[]): Y.Doc => {
  const ydoc = seen.at(-1)?.ydoc;
  if (!ydoc) throw new Error('sin documento abierto');
  return ydoc;
};

let stopWatch: (() => void) | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  server = new Y.Doc();
  sync.setDoc(server, flow(node('a')), 'seed');
  forgetCloudUser();
  useMode.setState({ mode: 'local' });
  stubFetch((call) => (call.url === '/api/cloud/me' ? json({ id: 'u1', name: 'Ana', kind: 'local' }) : notFound()));
});

afterEach(() => {
  stopWatch?.();
  stopWatch = undefined;
  closeCloudDoc();
  useMode.setState({ mode: undefined });
  vi.useRealTimers();
});

describe('connector proposals in the open document', () => {
  it('follows the proposal of the open document, and nothing once it closes', async () => {
    const seen = await open();
    expect(seen.at(-1)).toEqual({ proposal: undefined, ydoc: openDoc(seen) });
    propose();
    expect(seen.at(-1)?.proposal).toMatchObject({ source: SOURCE, summary: { added: 1 } });
    propose({ ...PROPOSAL, source: { ...SOURCE, commit: 'fff0000' } });
    expect(seen.at(-1)?.proposal?.source.commit).toBe('fff0000');
    propose({ nada: true });
    expect(seen.at(-1)?.proposal).toBeUndefined();
    closeCloudDoc();
    expect(seen.at(-1)).toEqual({ proposal: undefined, ydoc: undefined });
  });

  it('applies three-way as one undoable edit, keeping what someone else added after the proposal', async () => {
    const seen = await open();
    propose();
    server.transact(() => sync.applyChanges(server.getMap('doc'), flow(node('a')), flow(node('a'), node('x'))), 'beto');
    settle();
    vi.advanceTimersByTime(UNDO_CAPTURE_MS);

    expect(applyProposal(openDoc(seen))).toBe(true);
    settle();
    expect(ids(serverDoc())).toEqual(['a', 'b', 'x']);
    expect(server.getMap(DOC_META).get(PROPOSAL_KEY)).toBeUndefined();
    expect(server.getMap(DOC_META).get('source')).toEqual(SOURCE);
    expect(seen.at(-1)?.proposal).toBeUndefined();

    useDoc.getState().undo();
    settle();
    expect(ids(serverDoc())).toEqual(['a', 'x']);
  });

  it('discards without touching the diagram, and does not apply a proposal too big to carry', async () => {
    const seen = await open();
    propose({ source: SOURCE, summary: { added: 900, removed: 0, changed: 0 } });
    expect(applyProposal(openDoc(seen))).toBe(false);
    expect(ids(serverDoc())).toEqual(['a']);
    discardProposal(openDoc(seen));
    expect(server.getMap(DOC_META).has(PROPOSAL_KEY)).toBe(false);
    expect(seen.at(-1)?.proposal).toBeUndefined();
    expect(ids(serverDoc())).toEqual(['a']);
  });
});

describe('proposalDiff', () => {
  it('has the changes that are only of the movement', () => {
    const doc: JsonObject = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };
    const diff = proposalDiff({ source: SOURCE, summary: { added: 0, removed: 0, changed: 1 }, base: doc, content: { ...doc, animate: { steps: [{ label: 'hola' }] } } });
    expect(diff).toMatchObject({ items: [], animation: { added: 1 } });
  });

  it('marks the elements whose style changes', () => {
    const graph = (weight: number): JsonObject => ({ type: 'flow', format: 2, styles: { node: { order: 1, weight } }, nodes: [node('User')], edges: [] });
    const diff = proposalDiff({ source: SOURCE, summary: { added: 0, removed: 0, changed: 1 }, base: graph(2), content: graph(4) });
    expect(diff?.items.map((i) => [i.key, i.aspects])).toEqual([['node:User', ['estilo']]]);
  });

  it('says what changed in a package, a template, a value or an effect', () => {
    const doc = (version: string): JsonObject => ({
      type: 'flow',
      format: 4,
      values: { version },
      templates: { service: { tech: version === '1' ? 'nestjs' : 'fastify' } },
      effects: { alert: { actions: [{ do: 'play', motion: 'beat', on: 'target', times: version === '1' ? 1 : 2 }] } },
      packages: { 'acme/brand': { version: version === '1' ? 1 : 2, order: 1 } },
      nodes: [node('User')],
      edges: [],
    });
    const summary = { added: 0, removed: 0, changed: 1 };
    const diff = proposalDiff({ source: SOURCE, summary, base: doc('1'), content: doc('2') });
    expect(diff?.definitions).toEqual(expect.arrayContaining(['constante version: "1" → "2"', 'plantilla service cambiada (tech)', 'efecto alert cambiado', 'paquete acme/brand: versión 1 → 2']));
  });

  it('names a relation the connector marked as gone with its mark once', () => {
    const edge = (label?: string): JsonObject => ({ from: 'User', to: 'Profile', ...(label ? { label } : {}) });
    const graph = (...edges: JsonObject[]): JsonObject => ({ type: 'flow', nodes: [node('User'), node('Profile')], edges });
    const summary = { added: 0, removed: 0, changed: 1 };
    const labels = (base: JsonObject, content: JsonObject): string[] => proposalDiff({ source: SOURCE, summary, base, content })?.items.map((i) => i.label) ?? [];
    expect(labels(graph(edge()), graph(edge('(ya no está)')))).toEqual(['User → Profile (ya no está)']);
    expect(labels(graph(edge()), graph(edge('llama (ya no está)')))).toEqual(['User → Profile (llama (ya no está))']);
  });
});
