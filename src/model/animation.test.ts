import { describe, expect, it } from 'vitest';
import { runCommand } from '../commands/run.js';
import type { CommandCtx } from '../commands/types.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { actionCount, renameInSteps, settleSteps, stepsOf } from './animation.js';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-25T10:00:00.000Z', author: { name: 'Ana', agent: false } };

/** The steps after a command, in a document that still draws. */
function after(doc: JsonObject, name: string, args: JsonObject): JsonObject[] {
  const { doc: next, refused } = runCommand(doc, { name, args }, CTX);
  expect(refused).toBeUndefined();
  if (!next) throw new Error('no doc');
  expect(() => readDiagram(next)).not.toThrow();
  return stepsOf(next);
}

const play = (on: Json, more: JsonObject = {}): JsonObject => ({ do: 'play', motion: 'latido', on, ...more });
const set = (on: Json, more: JsonObject = {}): JsonObject => ({ do: 'set', on, look: { opacity: 0.5 }, ...more });
const send = (path: string[], more: JsonObject = {}): JsonObject => ({ do: 'send', packet: 'pedido', path, ...more });
const show = (on: Json[], more: JsonObject = {}): JsonObject => ({ do: 'show', on, ...more });

const flow = (...actions: JsonObject[]): JsonObject => ({
  type: 'flow',
  format: 2,
  motions: { latido: { durationMs: 600, frames: [{ at: 0, scale: 1 }] } },
  packets: { pedido: {} },
  nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
  lanes: [{ id: 'carril', title: 'Carril', nodes: ['a'] }],
  edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }],
  shapes: [{ id: 'nota', kind: 'rect', x: 0, y: 0, w: 10, h: 10 }],
  animate: { steps: [{ label: 'Uno', actions }] },
});
const actionsAfter = (actions: JsonObject[], name: string, args: JsonObject): Json | undefined => after(flow(...actions), name, args)[0]?.actions;

describe('renaming a piece', () => {
  it('changes its name in every action, at any depth', () => {
    const actions = [send(['a', 'b', 'c'], { then: [play('a', { then: [set({ from: 'a', to: 'b' }), show(['b', 'a', { from: 'b', to: 'a' }])] })] }), play('nota')];
    expect(actionsAfter(actions, 'rename', { id: 'a', to: 'x' })).toEqual([
      send(['x', 'b', 'c'], { then: [play('x', { then: [set({ from: 'x', to: 'b' }), show(['b', 'x', { from: 'b', to: 'x' }])] })] }),
      play('nota'),
    ]);
  });

  it('is only for that piece, and leaves alone what an action calls its animation or its packet', () => {
    const actions = [play('b', { motion: 'a' }), send(['b', 'c'], { packet: 'a' })];
    const doc = { ...flow(...actions), motions: { a: { durationMs: 600, frames: [{ at: 0, scale: 1 }] } }, packets: { a: {} } };
    expect(after(doc, 'rename', { id: 'a', to: 'x' })[0]?.actions).toEqual(actions);
  });
});

describe('deleting', () => {
  it('a piece takes out what names it or its connections, and what was under it goes up one level', () => {
    const actions = [
      send(['a', 'b'], { then: [play('b', { then: [set('c', { then: [play('nota')] })] }), show(['b', 'd'])] }),
      set({ from: 'b', to: 'c' }),
      play('d'),
    ];
    expect(actionsAfter(actions, 'delete', { ids: ['b'] })).toEqual([set('c', { then: [play('nota')] }), show(['d']), play('d')]);
  });

  it('works for a group and for a free shape', () => {
    expect(actionsAfter([set('carril'), set('a')], 'delete', { ids: ['carril'] })).toEqual([set('a')]);
    expect(actionsAfter([set('nota'), set('a')], 'delete', { ids: ['nota'] })).toEqual([set('a')]);
  });

  it('a connection takes its actions, unless another one joins the same two pieces', () => {
    const actions = [send(['b', 'a']), send(['a', 'b', 'c']), play({ from: 'a', to: 'b' }), show([{ from: 'a', to: 'b' }, 'a']), play('a')];
    expect(actionsAfter(actions, 'delete', { ids: ['a->b'] })).toEqual([show(['a']), play('a')]);
    const double = { ...flow(...actions), edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'b', to: 'a' }] };
    expect(after(double, 'delete', { ids: ['a->b'] })[0]?.actions).toEqual(actions);
  });

  it('a step left with nothing goes, and one with a text or other elements stays', () => {
    const steps: JsonObject[] = [{ actions: [play('a')] }, { label: 'Dos', actions: [play('a')] }, { ids: ['b'], actions: [play('a')] }, { ids: ['a'], actions: [play('b')] }, { ids: ['a'], label: 'Cinco', actions: [play('a')] }];
    expect(after({ ...flow(), animate: { steps } }, 'delete', { ids: ['a'] })).toEqual([{ label: 'Dos' }, { ids: ['b'] }, { actions: [play('b')] }]);
  });

  it('leaves alone a name that was already wrong', () => {
    const actions = [play('nadie'), send(['a', 'd']), set({ from: 'c', to: 'd' })];
    expect(actionsAfter(actions, 'delete', { ids: ['b'] })).toEqual(actions);
  });

  it('the count of actions says how many it took', () => {
    const doc = flow(send(['a', 'b'], { then: [play('b', { then: [play('d')] })] }));
    expect(actionCount(doc)).toBe(3);
    expect(actionCount({ ...doc, animate: { steps: after(doc, 'delete', { ids: ['b'] }) } })).toBe(1);
    expect(actionCount({ type: 'flow' })).toBe(0);
  });
});

describe('a connection that changes', () => {
  it('takes its actions to its new ends, in the direction that they had', () => {
    const actions = [send(['a', 'b']), send(['b', 'a']), play({ from: 'a', to: 'b' }), show([{ from: 'b', to: 'a' }], { with: 'draw' })];
    expect(actionsAfter(actions, 'reconnect_edge', { id: 'a->b', end: 'to', node: 'd' })).toEqual([
      send(['a', 'd']),
      send(['d', 'a']),
      play({ from: 'a', to: 'd' }),
      show([{ from: 'd', to: 'a' }], { with: 'draw' }),
    ]);
  });

  it('keeps a journey that still joins, and takes out one that does not', () => {
    const actions = [send(['a', 'b', 'c'], { then: [play('c')] })];
    expect(actionsAfter(actions, 'reconnect_edge', { id: 'b->c', end: 'to', node: 'd' })).toEqual([send(['a', 'b', 'd'], { then: [play('c')] })]);
    expect(actionsAfter(actions, 'reconnect_edge', { id: 'a->b', end: 'to', node: 'd' })).toEqual([play('c')]);
  });

  it('changes nothing when it is inverted', () => {
    const doc = flow(send(['a', 'b', 'c']), play({ from: 'a', to: 'b' }), show([{ from: 'a', to: 'b' }]));
    expect(after(doc, 'reverse_edge', { id: 'a->b' })).toEqual(stepsOf(doc));
  });
});

it('keeps the steps of each page true to its page', () => {
  const page = flow(play('a', { then: [play('b')] }));
  const { format: _format, motions, packets, ...diagram } = page;
  const file: JsonObject = { type: 'pages', format: 2, ...(motions ? { motions } : {}), ...(packets ? { packets } : {}), pages: [{ id: 'p1', name: 'P1', diagram }, { id: 'p2', name: 'P2', diagram }] };
  const next = runCommand(file, { name: 'delete', args: { ids: ['a'] }, page: 'p2' }, CTX).doc;
  expect(next).toMatchObject({ pages: [{ diagram: { animate: { steps: [{ actions: [play('a', { then: [play('b')] })] }] } } }, { diagram: { animate: { steps: [{ actions: [play('b')] }] } } }] });
});

it('gives back the same document when the edit does not touch its steps', () => {
  const doc = flow(send(['a', 'b'], { then: [play('b')] }), show([{ from: 'c', to: 'b' }]));
  const next = { ...doc, title: 'Otro' };
  expect(settleSteps(doc, next)).toBe(next);
  expect(renameInSteps(doc, 'd', 'x')).toBe(doc);
});
