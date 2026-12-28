import { describe, expect, it } from 'vitest';
import type { JsonObject, PaletteItem } from 'oak-format/engine/model/model.js';
import { itemKey, rankNext } from './next-shapes.js';

const SHAPES: PaletteItem[] = [
  { type: 'flow', shape: 'action' },
  { type: 'flow', shape: 'decision' },
  { type: 'flow', shape: 'end' },
  { type: 'flow', shape: 'note' },
];

const keys = (items: readonly PaletteItem[] | undefined): string[] => (items ?? []).map(itemKey);

describe('rankNext', () => {
  it('puts first what most often follows a node like the source', () => {
    const doc: JsonObject = {
      type: 'flow',
      nodes: [
        { id: 'a', kind: 'action' },
        { id: 'b', kind: 'action' },
        { id: 'q', kind: 'decision' },
        { id: 'r', kind: 'decision' },
        { id: 'n', kind: 'note' },
      ],
      edges: [
        { from: 'a', to: 'q' },
        { from: 'b', to: 'r' },
        { from: 'q', to: 'n' },
      ],
    };
    const r = rankNext(doc, 'a', SHAPES);
    expect(r).toMatchObject({ reason: 'after', count: 2, of: 2, sameAsSource: false });
    expect(keys(r?.order)).toEqual(['flow:decision', 'flow:action', 'flow:note', 'flow:end']);
  });

  it('falls back to the kind most nodes have, then to one like the source', () => {
    const common: JsonObject = { type: 'flow', nodes: [{ id: 'a', kind: 'note' }, { id: 'b', kind: 'decision' }, { id: 'c', kind: 'decision' }], edges: [] };
    expect(rankNext(common, 'a', SHAPES)).toMatchObject({ reason: 'common', count: 2, of: 3, sameAsSource: false, order: [{ shape: 'decision' }, { shape: 'note' }, { shape: 'action' }, { shape: 'end' }] });
    const lone: JsonObject = { type: 'flow', nodes: [{ id: 'a', kind: 'note' }], edges: [] };
    const r = rankNext(lone, 'a', SHAPES);
    expect(r).toMatchObject({ reason: 'same', sameAsSource: true });
    expect(keys(r?.order)[0]).toBe('flow:note');
  });

  it('counts a start node as a step, drops repeated candidates and says when no rule applied', () => {
    const doc: JsonObject = { type: 'flow', nodes: [{ id: 's', kind: 'start' }], edges: [] };
    expect(rankNext(doc, 's', [...SHAPES, SHAPES[0] as PaletteItem])).toMatchObject({ reason: 'same', order: [{ shape: 'action' }, {}, {}, {}] });
    expect(rankNext(doc, 's', [{ type: 'flow', shape: 'note' }])?.reason).toBe('none');
    expect(rankNext(doc, 's', [])).toBeUndefined();
  });

  it('ranks architecture techs by use, keeping attached boxes out', () => {
    const doc: JsonObject = {
      type: 'architecture',
      nodes: [
        { id: 'api', tech: 'cloud-run' },
        { id: 'db', tech: 'cloud-sql' },
        { id: 'db2', tech: 'cloud-sql' },
      ],
      edges: [],
    };
    const cands: PaletteItem[] = [{ type: 'tech', key: 'cloud-run', title: 'cloud-run' }, { type: 'box' }, { type: 'tech', key: 'cloud-sql', title: 'Cloud SQL' }];
    expect(keys(rankNext(doc, 'api', cands)?.order)).toEqual(['tech:cloud-sql', 'tech:cloud-run', 'box']);
  });

  it('keys shape items by their catalog id and ranks them like legacy items', () => {
    expect(itemKey({ type: 'shape', id: 'flow-terminator' })).toBe('shape:flow-terminator');
    const doc: JsonObject = {
      type: 'flow',
      nodes: [
        { id: 'a', kind: 'action' },
        { id: 't', kind: 'terminator' },
        { id: 'e', kind: 'end' },
      ],
      edges: [{ from: 'a', to: 't' }],
    };
    const candidates: PaletteItem[] = [
      { type: 'shape', id: 'flow-terminator' },
      { type: 'flow', shape: 'end' },
      { type: 'shape', id: 'flow-terminator' },
    ];
    const r = rankNext(doc, 'a', candidates);
    expect(keys(r?.order)).toEqual(['shape:flow-terminator', 'flow:end']);
    expect(r).toMatchObject({ reason: 'after', count: 1, of: 1, sameAsSource: false });
    expect(itemKey({ type: 'shape', id: 'flow-terminator' })).not.toBe(itemKey({ type: 'flow', shape: 'action' }));
  });
});
