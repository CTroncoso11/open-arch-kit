import { describe, expect, it } from 'vitest';
import type { Action } from 'oak-format/engine/model/scene/data.js';
import { actionAt, dropFor, dropPlace, indented, movesOf, rowsWithout, samePlace, withAction } from './action-tree';

const play = (on: string, then?: Action[]): Action => ({ do: 'play', motion: 'latido', on, ...(then ? { then } : {}) });
/** a > (b > c), d */
const TREE: Action[] = [play('a', [play('b', [play('c')])]), play('d')];
const names = (actions: readonly Action[]): string => actions.map((action) => (action.do === 'play' ? String(action.on) : '') + (action.then?.length ? `(${names(action.then)})` : '')).join(' ');
const deep = (levels: number): Action => play(`n${levels}`, levels > 1 ? [deep(levels - 1)] : undefined);

describe('the tree of actions', () => {
  it('finds, changes and takes out an action at any depth', () => {
    expect(actionAt(TREE, [0, 0, 0])).toMatchObject({ on: 'c' });
    expect(actionAt(TREE, [0, 3])).toBeUndefined();
    expect(names(withAction(TREE, [0, 0], () => undefined))).toBe('a d');
    expect(actionAt(withAction(TREE, [1], (action) => ({ ...action, overMs: 9 })), [1])).toMatchObject({ on: 'd', overMs: 9 });
    expect(names(TREE)).toBe('a(b(c)) d');
  });

  it('compares places', () => {
    expect(samePlace({ step: 0, path: [1, 2] }, { step: 0, path: [1, 2] })).toBe(true);
    expect(samePlace({ step: 0, path: [1, 2] }, { step: 0, path: [1] })).toBe(false);
    expect(samePlace(undefined, { step: 0, path: [1] })).toBe(false);
  });

  it('drops an action in the level that the pointer asks for, if the rows around it let it', () => {
    const rows = rowsWithout(TREE, [1]);
    expect(rows.map(({ path }) => path)).toEqual([[0], [0, 0], [0, 0, 0]]);
    expect(dropPlace(rows, 0, 4, 1)).toEqual({ to: [0], level: 1 });
    expect(dropPlace(rows, 1, 1, 1)).toEqual({ to: [0, 0], level: 2 });
    expect(dropPlace(rows, 3, 1, 1)).toEqual({ to: [1], level: 1 });
    expect(dropPlace(rows, 3, 2, 1)).toEqual({ to: [0, 1], level: 2 });
    expect(dropPlace(rows, 3, 9, 1)).toEqual({ to: [0, 0, 0, 0], level: 4 });
  });

  it('does not go over the deepest level', () => {
    const rows = rowsWithout([deep(7)], undefined);
    expect(dropFor(rows, 7, 9, play('x'))?.level).toBe(8);
    expect(dropFor(rows, 7, 9, play('x', [play('y')]))?.level).toBe(7);
    expect(dropFor(rows, 6, 9, play('x', [play('y', [play('z')])]))).toBeUndefined();
  });

  it('goes up and down through its level, out of its action and to the other steps', () => {
    const steps = [{ actions: [play('z')] }, { actions: TREE }, { label: 'x' }];
    expect(movesOf(steps, { step: 1, path: [1] })).toEqual({ up: { step: 1, path: [0] }, down: { step: 2, path: [0] }, deeper: true, higher: false });
    expect(movesOf(steps, { step: 1, path: [0, 0] })).toEqual({ up: { step: 1, path: [0] }, down: { step: 1, path: [1] }, deeper: false, higher: true });
    expect(movesOf(steps, { step: 1, path: [0] }).up).toEqual({ step: 0, path: [1] });
    expect(movesOf(steps, { step: 0, path: [0] }).up).toBeUndefined();
  });

  it('says where an indented action stays', () => {
    expect(indented(TREE, [1], 1)).toEqual([0, 1]);
    expect(indented(TREE, [0, 0, 0], -1)).toEqual([0, 1]);
  });
});
