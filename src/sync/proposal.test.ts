import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { DOC_META, DOC_ROOT, jsonSync, type JsonObject } from './json-yjs.js';
import { acceptProposal, discardProposal, mergeProposal, PROPOSAL_KEY, readProposal } from './proposal.js';

const sync = jsonSync(Y);
const AGENT = 'agent';
const node = (id: string, label = id.toUpperCase()): JsonObject => ({ id, label });
const flow = (...list: JsonObject[]): JsonObject => ({ type: 'flow', nodes: list, edges: [] });
const SOURCE = { repo: 'shop', commit: 'abc1234def', at: '2026-12-17T10:00:00Z' };
const PROPOSAL: JsonObject = {
  source: SOURCE,
  summary: { added: 1, removed: 0, changed: 0 },
  base: { type: 'flow', nodes: [node('a')] },
  content: { type: 'flow', nodes: [node('a'), node('b')] },
};

const nodesOf = (doc: JsonObject): unknown[] => (Array.isArray(doc.nodes) ? doc.nodes.map((n) => (typeof n === 'object' && n !== null && !Array.isArray(n) ? n.id : n)) : []);

function room(proposal?: JsonObject): Y.Doc {
  const ydoc = new Y.Doc();
  sync.setDoc(ydoc, flow(node('a')), 'seed');
  if (proposal) ydoc.getMap(DOC_META).set(PROPOSAL_KEY, proposal);
  return ydoc;
}

describe('mergeProposal', () => {
  it('adds what the connector changed and keeps what people did since', () => {
    const current: JsonObject = { ...flow(node('a', 'Pagos'), node('x')), positions: { a: { x: 1, y: 2 } } };
    const merged = mergeProposal(current, { type: 'flow', nodes: [node('a')] }, { type: 'flow', nodes: [node('a'), node('b')] });
    expect(merged.nodes).toEqual([node('a', 'Pagos'), node('b'), node('x')]);
    expect(merged.positions).toEqual({ a: { x: 1, y: 2 } });
  });
});

describe('readProposal', () => {
  it('reads a well formed proposal and nothing else', () => {
    expect(readProposal(room(PROPOSAL))?.source).toEqual(SOURCE);
    expect(readProposal(room({ nada: true }))).toBeUndefined();
    expect(readProposal(room())).toBeUndefined();
  });
});

describe('acceptProposal', () => {
  it('applies three-way into the document, records the source and clears the proposal', () => {
    const ydoc = room(PROPOSAL);
    ydoc.transact(() => sync.applyChanges(ydoc.getMap(DOC_ROOT), flow(node('a')), flow(node('a'), node('x'))), 'beto');
    expect(acceptProposal(ydoc, AGENT)).toBe(true);
    expect(nodesOf(sync.readDoc(ydoc))).toEqual(['a', 'b', 'x']);
    expect(ydoc.getMap(DOC_META).has(PROPOSAL_KEY)).toBe(false);
    expect(ydoc.getMap(DOC_META).get('source')).toEqual(SOURCE);
  });

  it('uses the given origin for the transaction', () => {
    const ydoc = room(PROPOSAL);
    const origins: unknown[] = [];
    ydoc.on('afterTransaction', (tr: Y.Transaction) => origins.push(tr.origin));
    acceptProposal(ydoc, AGENT);
    expect(origins).toEqual([AGENT]);
  });

  it('does nothing for a proposal too big to carry', () => {
    const ydoc = room({ source: SOURCE, summary: { added: 900, removed: 0, changed: 0 } });
    expect(acceptProposal(ydoc, AGENT)).toBe(false);
    expect(nodesOf(sync.readDoc(ydoc))).toEqual(['a']);
    expect(ydoc.getMap(DOC_META).has(PROPOSAL_KEY)).toBe(true);
  });
});

describe('discardProposal', () => {
  it('drops the proposal without touching the diagram', () => {
    const ydoc = room(PROPOSAL);
    discardProposal(ydoc, AGENT);
    expect(ydoc.getMap(DOC_META).has(PROPOSAL_KEY)).toBe(false);
    expect(nodesOf(sync.readDoc(ydoc))).toEqual(['a']);
  });
});
