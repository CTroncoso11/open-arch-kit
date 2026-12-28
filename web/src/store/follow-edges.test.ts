import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { edgesAfter } from './follow-edges';

const line = (from: string, to: string, more: JsonObject = {}): JsonObject => ({ from, to, ...more });
const flow = (...edges: JsonObject[]): JsonObject => ({ type: 'flow', nodes: [], edges });
const [ab, bc, cd] = [line('a', 'b'), line('b', 'c'), line('c', 'd')];

describe('the places of the connections after a change', () => {
  it.each<[string, JsonObject[], JsonObject[], number[], number[]]>([
    ['nothing moved', [ab, bc, cd], [ab, bc, cd], [0, 2], [0, 2]],
    ['one before them went away', [ab, bc, cd], [bc, cd], [1, 2], [0, 1]],
    ['one of them went away', [ab, bc, cd], [ab, cd], [1, 2], [1]],
    ['all went away', [ab, bc], [], [0, 1], []],
    ['a new one came first', [ab, bc], [line('x', 'y'), ab, bc], [0, 1], [1, 2]],
    ['the list has another order', [ab, bc, cd], [cd, ab, bc], [0, 2], [1, 0]],
    ['one has another look', [ab, bc], [ab, { ...bc, line: 'dashed' }], [1], [1]],
    ['one changed and another one before it went away', [ab, bc, cd], [bc, { ...cd, label: 'x' }], [2], [1]],
    ['one goes the other way', [ab, bc], [line('b', 'a'), bc], [0], [0]],
    ['another one took its place', [ab, bc], [line('x', 'y'), bc], [0, 1], [1]],
  ])('%s', (_, before, after, indexes, expected) => {
    expect(edgesAfter(flow(...before), flow(...after), indexes)).toEqual(expected);
  });

  it('drops one that cannot be told from its twin when one of the two goes away', () => {
    expect(edgesAfter(flow(ab, ab, bc), flow(ab, bc), [0, 2])).toEqual([1]);
    expect(edgesAfter(flow(ab, ab, bc), flow(ab, ab), [0, 1, 2])).toEqual([0, 1]);
  });

  const named = (label: string, more: JsonObject = {}): JsonObject => line('a', 'b', { label, ...more });
  const RED: JsonObject = { color: 'red' };
  it.each<[string, JsonObject[], JsonObject[], number[], number[]]>([
    ['one went away and a new one shares an end with it', [bc, ab], [bc, line('a', 'd')], [1], []],
    ['the same, for all that is selected', [bc, ab], [bc, line('a', 'd')], [0, 1], [0]],
    ['one went away and its twin has another text', [named('1'), named('2'), named('3')], [named('x'), named('3')], [0], []],
    ['the same, from the twin', [named('1'), named('2'), named('3')], [named('x'), named('3')], [1], []],
    ['the same, from one that nobody touched', [named('1'), named('2'), named('3')], [named('x'), named('3')], [2], [1]],
    ['one went away and a parallel one came last', [named('1'), named('2')], [named('2'), named('x')], [0, 1], [0]],
    ['one went away, its twin got a colour and a parallel one came', [named('1'), named('2')], [named('2', RED), named('x')], [0, 1], [0]],
    ['one of two equal ones went away and another one came', [ab, ab, bc], [ab, bc, cd], [0, 1, 2], [1]],
    ['one of two equal ones got a colour', [ab, ab], [line('a', 'b', RED), ab], [0, 1], []],
    ['one went away and a very different one joins the same boxes', [bc, named('1', RED)], [bc, named('x', { line: 'dashed' })], [1], []],
    ['all of the parallel ones got a colour', [named('1'), named('2')], [named('1', RED), named('2', RED)], [0, 1], [0, 1]],
    ['one has another text among parallel ones', [named('1'), named('2')], [named('1'), named('x')], [0, 1], [0, 1]],
    ['one that goes back beside the other goes the other way', [ab, line('b', 'a')], [line('b', 'a'), line('b', 'a')], [0, 1], []],
  ])('never names another one: %s', (_, before, after, indexes, expected) => {
    expect(edgesAfter(flow(...before), flow(...after), indexes)).toEqual(expected);
  });

  it('follows the boxes that have another name, also the columns of a table', () => {
    expect(edgesAfter(flow(ab, bc), flow(line('a2', 'b'), bc), [0], new Map([['a', 'a2']]))).toEqual([0]);
    const er = (from: string): JsonObject => ({ type: 'er', entities: [], relations: [line('x', 'y'), line(from, 'b.id')] });
    expect(edgesAfter(er('a.id'), er('a2.id'), [1], new Map([['a', 'a2']]))).toEqual([1]);
  });

  it('is empty in a diagram that has no list', () => {
    expect(edgesAfter(flow(ab), { type: 'flow' }, [0])).toEqual([]);
  });
});
