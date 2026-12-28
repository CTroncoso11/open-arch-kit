import { describe, expect, it } from 'vitest';
import { countOf, holds, NO_SELECTION, nodesOnly, selectionOfParts, selectionParts, toggled, type Selection } from './selected';

const several = (parts: Partial<Omit<Extract<Selection, { kind: 'several' }>, 'kind'>>): Selection => ({ kind: 'several', nodes: [], shapes: [], zones: [], edges: [], ...parts });

describe('a selection of several things', () => {
  it.each<[string, Parameters<typeof selectionOfParts>[0], Selection]>([
    ['nothing', {}, NO_SELECTION],
    ['boxes', { nodes: ['a', 'b'] }, { kind: 'node', ids: ['a', 'b'] }],
    ['boxes and shapes', { nodes: ['a'], shapes: ['s'] }, { kind: 'mixed', nodes: ['a'], shapes: ['s'], zones: [] }],
    ['one connection', { edges: [3] }, { kind: 'edge', index: 3 }],
    ['the first connection', { edges: [0] }, { kind: 'edge', index: 0 }],
    ['two connections', { edges: [3, 1] }, several({ edges: [3, 1] })],
    ['a connection and a zone', { zones: ['z'], edges: [0] }, several({ zones: ['z'], edges: [0] })],
  ])('has the simplest form for %s, and gives the same parts back', (_, parts, selection) => {
    expect(selectionOfParts(parts)).toEqual(selection);
    expect(selectionParts(selection)).toEqual({ nodes: [], shapes: [], zones: [], edges: [], ...parts });
  });

  it('adds and takes out, and goes back to the simple forms', () => {
    let sel = toggled({ kind: 'edge', index: 0 }, { edges: [2] });
    expect(sel).toEqual(several({ edges: [0, 2] }));
    sel = toggled(sel, { nodes: ['a'] });
    expect(countOf(sel)).toBe(3);
    sel = toggled(sel, { edges: [0] });
    expect(sel).toEqual(several({ nodes: ['a'], edges: [2] }));
    sel = toggled(sel, { edges: [2] });
    expect(sel).toEqual({ kind: 'node', ids: ['a'] });
    expect(toggled({ kind: 'edge', index: 0 }, { edges: [0] })).toEqual(NO_SELECTION);
    expect(toggled({ kind: 'lane', id: 'l' }, { edges: [0] })).toEqual({ kind: 'edge', index: 0 });
  });

  it('knows what it holds and how much', () => {
    const sel = several({ nodes: ['a', 'b'], edges: [0, 2] });
    expect(holds(sel, { kind: 'edge', index: 2 })).toBe(true);
    expect(holds(sel, { kind: 'edge', index: 1 })).toBe(false);
    expect(holds(sel, { kind: 'node', ids: ['a', 'c'] })).toBe(false);
    expect([countOf(NO_SELECTION), countOf({ kind: 'lane', id: 'l' }), countOf({ kind: 'edge', index: 0 }), countOf(sel)]).toEqual([0, 1, 1, 4]);
    expect(nodesOnly(sel)).toEqual(['a', 'b']);
    expect(nodesOnly(several({ nodes: ['a'], zones: ['z'], edges: [0] }))).toEqual([]);
  });
});
