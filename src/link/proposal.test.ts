import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../sync/json-yjs.js';
import { MAX_PROPOSAL_CHARS, proposalOf, summarize } from './proposal.js';

const SOURCE = { repo: 'shop', commit: 'abc1234', at: '2026-12-17T00:00:00Z' };

const classes = (list: JsonObject[], extra: JsonObject = {}): JsonObject => ({ type: 'class', title: 'shop', classes: list, relations: [], ...extra });

describe('summarize', () => {
  it('counts added, removed and changed items by id or by their two ends, inside nested lists too', () => {
    const before: JsonObject = {
      type: 'architecture',
      zones: [{ id: 'z', label: 'Z', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }],
      edges: [{ from: 'a', to: 'b' }],
    };
    const after: JsonObject = {
      type: 'architecture',
      zones: [{ id: 'z', label: 'Z', nodes: [{ id: 'a', label: 'A2' }, { id: 'c', label: 'C' }] }],
      edges: [{ from: 'a', to: 'c' }],
    };
    expect(summarize(before, after)).toEqual({ added: 2, removed: 2, changed: 1 });
    expect(summarize(before, before)).toEqual({ added: 0, removed: 0, changed: 0 });
    expect(summarize(classes([]), classes([], { title: 'otro' }))).toEqual({ added: 0, removed: 0, changed: 1 });
  });
});

describe('proposalOf', () => {
  it('is empty when nothing changes', () => {
    const doc = classes([{ id: 'A' }]);
    expect(proposalOf(doc, structuredClone(doc), SOURCE)).toEqual({ summary: { added: 0, removed: 0, changed: 0 }, meta: null });
  });

  it('keeps only the keys that differ, and the type', () => {
    const before = classes([{ id: 'A' }], { positions: { A: { x: 1, y: 2 } } });
    const after = classes([{ id: 'A' }, { id: 'B' }], { positions: { A: { x: 1, y: 2 } } });
    const { summary, meta } = proposalOf(before, after, SOURCE);
    expect(summary).toEqual({ added: 1, removed: 0, changed: 0 });
    expect(meta).toEqual({
      source: SOURCE,
      summary: { added: 1, removed: 0, changed: 0 },
      base: { type: 'class', classes: [{ id: 'A' }] },
      content: { type: 'class', classes: [{ id: 'A' }, { id: 'B' }] },
    });
  });

  it('keeps only the summary when the diagram is too big to carry', () => {
    const many = Array.from({ length: 6000 }, (_, i) => ({ id: `Clase${i}`, attributes: ['x'.repeat(80)] }));
    const { meta } = proposalOf(classes([]), classes(many), { repo: 'shop', at: SOURCE.at });
    expect(JSON.stringify(classes(many)).length).toBeGreaterThan(MAX_PROPOSAL_CHARS);
    expect(meta).toEqual({ source: { repo: 'shop', at: SOURCE.at }, summary: { added: 6000, removed: 0, changed: 0 } });
  });
});
