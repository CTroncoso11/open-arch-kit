import { describe, expect, it } from 'vitest';
import type { TraceCall } from 'oak-format/engine/model/data/types.js';
import { addCall, callAt, connectionOf, connectionsIn, isWithin, moveCall, removeCall, walkCalls } from './trace-tree';

const call = (name: string, ...calls: TraceCall[]): TraceCall => ({ from: name, to: `${name}2`, ...(calls.length > 0 ? { calls } : {}) });
const names = (calls: readonly TraceCall[]): string[] => walkCalls(calls).map(({ call: { from }, path }) => `${path.join('.')} ${from}`);

describe('the connections of a diagram', () => {
  it('are the first of each pair in its direction, with their place, in the order of the file', () => {
    const edges = [{ from: 'a', to: 'b' }, null, { from: 'b', to: 'a' }, { from: 'a', to: 'b' }, { from: 'a' }, { from: 'c', to: 'a' }];
    expect(connectionsIn({ type: 'flow', edges } as never)).toEqual([{ index: 0, from: 'a', to: 'b' }, { index: 2, from: 'b', to: 'a' }, { index: 5, from: 'c', to: 'a' }]);
  });
});

describe('the calls of a trace', () => {
  const tree = [call('a', call('b'), call('c')), call('d')];

  it('adds after and at the same time, and says where the call is', () => {
    expect(names(addCall(tree, [0, 0], 'after', call('x')).calls)).toEqual(['0 a', '0.0 b', '0.0.0 x', '0.1 c', '1 d']);
    const beside = addCall(tree, [0, 0], 'together', call('x'));
    expect(names(beside.calls)).toEqual(['0 a', '0.0 b', '0.1 x', '0.2 c', '1 d']);
    expect(callAt(beside.calls, beside.path)?.from).toBe('x');
    expect(addCall([], undefined, 'after', call('x'))).toEqual({ calls: [call('x')], path: [0] });
  });

  it('a call that goes away leaves its place to the ones that waited for it', () => {
    expect(names(removeCall(tree, [0]))).toEqual(['0 b', '1 c', '2 d']);
    expect(removeCall([call('a', call('b'))], [0, 0])).toEqual([call('a')]);
  });

  it('moves a call after another one or to the start, with what is under it', () => {
    const under = moveCall(tree, [0, 1], [0, 0]);
    expect(names(under?.calls ?? [])).toEqual(['0 a', '0.0 b', '0.0.0 c', '1 d']);
    expect(under?.path).toEqual([0, 0, 0]);
    const first = moveCall(tree, [0, 0], undefined);
    expect(names(first?.calls ?? [])).toEqual(['0 a', '0.0 c', '1 d', '2 b']);
    expect(callAt(first?.calls ?? [], first?.path ?? [])?.from).toBe('b');
  });

  it('counts with the place that the call leaves', () => {
    const later = moveCall(tree, [0], [1]);
    expect(names(later?.calls ?? [])).toEqual(['0 d', '0.0 a', '0.0.0 b', '0.0.1 c']);
    expect(later?.path).toEqual([0, 0]);
    const beside = moveCall(tree, [0, 0], [0, 1]);
    expect(names(beside?.calls ?? [])).toEqual(['0 a', '0.0 c', '0.0.0 b', '1 d']);
  });

  it('leaves a call where it is, and never puts it after itself', () => {
    expect(moveCall(tree, [1], undefined)).toBeUndefined();
    expect(moveCall(tree, [0, 1], [0])).toBeUndefined();
    expect(moveCall(tree, [0], [0, 1])).toBeUndefined();
    expect(moveCall(tree, [0], [0])).toBeUndefined();
    expect(isWithin([0, 1, 2], [0, 1])).toBe(true);
    expect(isWithin([0], [0, 1])).toBe(false);
  });

  it('finds the connection of a call, also by the box of a row', () => {
    const connections = connectionsIn({ edges: ['x', { from: 'a', to: 'b' }, { from: 'a', to: 'b' }, { from: 'b', to: 'c.leer' }] });
    expect(connections.map(({ index }) => index)).toEqual([1, 3]);
    expect(connectionOf(connections, 'a', 'b.crear')?.index).toBe(1);
    expect(connectionOf(connections, 'c', 'b')).toBeUndefined();
  });
});
