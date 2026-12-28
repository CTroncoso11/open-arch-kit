import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { addEdge, edgeAt, findEdge } from 'oak-format/engine/model/ops.js';
import { allowsSelfLoop, reconnectEdge } from './edges.js';

const flow: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  edges: [{ from: 'a', to: 'b', kind: 'async' }, { from: 'b', to: 'c' }],
};
const state: JsonObject = { type: 'state', states: [{ id: 'x' }, { id: 'y' }], transitions: [{ from: 'x', to: 'y' }] };

describe('edges without duplicates', () => {
  it('matches ends and kind', () => {
    expect(findEdge(flow, 'a', 'b', 'async')).toBe(0);
    expect(findEdge(flow, 'a', 'b')).toBe(-1);
    expect(addEdge(flow, 'b', 'c')).toEqual({ doc: flow, index: 1 });
    expect(edgeAt(addEdge(flow, 'a', 'c', 'sync').doc, 2)).toEqual({ from: 'a', to: 'c', kind: 'sync' });
  });

  it('allows self-loops only where the type draws them', () => {
    expect(allowsSelfLoop(flow)).toBe(false);
    expect(allowsSelfLoop(state)).toBe(true);
    expect(allowsSelfLoop({ type: 'gantt' })).toBe(false);
  });

  it('reconnects either end', () => {
    const r = reconnectEdge(flow, 1, 'to', 'a');
    expect('doc' in r && edgeAt(r.doc, 1)).toEqual({ from: 'b', to: 'a' });
    const f = reconnectEdge(flow, 0, 'from', 'c');
    expect('doc' in f && edgeAt(f.doc, 0)).toEqual({ from: 'c', to: 'b', kind: 'async' });
    expect(reconnectEdge(flow, 1, 'to', 'c')).toEqual({ doc: flow });
  });

  it('drops the bends and the label spot laid for the old end, keeps the chosen sides', () => {
    const bent: JsonObject = { ...flow, edges: [{ from: 'a', to: 'b', via: [{ x: 618, y: 224 }], labelAt: 0.3, exit: 'bottom' }, { from: 'b', to: 'c' }] };
    const r = reconnectEdge(bent, 0, 'to', 'c');
    expect('doc' in r && edgeAt(r.doc, 0)).toEqual({ from: 'a', to: 'c', exit: 'bottom' });
  });

  it('refuses self-loops, duplicates and unknown ends', () => {
    expect(reconnectEdge(flow, 1, 'to', 'b')).toEqual({ refused: 'self' });
    expect(reconnectEdge({ ...flow, edges: [{ from: 'a', to: 'b' }, { from: 'c', to: 'b' }] }, 1, 'from', 'a')).toEqual({ refused: 'duplicate' });
    expect(reconnectEdge(flow, 1, 'to', 'ghost')).toEqual({ refused: 'missing' });
    expect(reconnectEdge(flow, 7, 'to', 'a')).toEqual({ refused: 'missing' });
    const loop = reconnectEdge(state, 0, 'to', 'x');
    expect('doc' in loop && edgeAt(loop.doc, 0)).toEqual({ from: 'x', to: 'x' });
  });
});
