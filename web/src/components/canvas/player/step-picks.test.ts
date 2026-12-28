// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { AnimateStep } from 'oak-format/engine/motion/types.js';
import { NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import { pieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import type { Call } from './edit-action';
import type { StepElements } from './step-elements';
import { callsFor, waysInto } from './step-picks';

const index = pieceIndex({
  type: 'flow',
  nodes: ['a', 'b', 'c', 'd'].map((id) => ({ id, label: id })),
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'b', to: 'd' },
  ],
});
const PACKET: Definitions = { ...NO_DEFINITIONS, packets: { pedido: { label: 'Pedido' } } };
const SEND = { do: 'send', packet: 'pedido', path: ['a', 'b'] } as const;
const AT_B: AnimateStep = { ids: ['b'], actions: [{ ...SEND, path: [...SEND.path] }], holdMs: 1500 };

const press = (steps: readonly AnimateStep[], found: StepElements, how: { isTogether?: boolean; isScene?: boolean; definitions?: Definitions } = {}): Call[] => callsFor({ steps, found, isTogether: false, isScene: true, index, definitions: PACKET, ...how });
const argsOf = (calls: readonly Call[]): unknown[] => calls.map(({ args }) => args);

describe('what a press adds', () => {
  it('the first box of a case only stays in sight', () => {
    expect(argsOf(press([], { ids: ['a'] }))).toEqual([{ action: 'add_step', ids: ['a'], holdMs: 600 }]);
  });

  it('a box that is joined with the one before comes with its packet, also against the arrow', () => {
    expect(argsOf(press([{ ids: ['a'] }], { ids: ['b'] }))).toEqual([{ action: 'add_step', ids: ['b'], actions: [SEND], holdMs: 1500 }]);
    expect(argsOf(press([AT_B], { ids: ['a'] }))).toMatchObject([{ actions: [{ path: ['b', 'a'] }] }]);
  });

  it('without a connection nothing travels', () => {
    expect(argsOf(press([{ ids: ['a'] }], { ids: ['c'] }))).toEqual([{ action: 'add_step', ids: ['c'], holdMs: 600 }]);
  });

  it('makes a packet when the file has none', () => {
    expect(press([{ ids: ['a'] }], { ids: ['b'] }, { definitions: NO_DEFINITIONS }).map(({ name }) => name)).toEqual(['packet_define', 'animation_edit']);
  });

  it('a connection is its packet, and the step ends where it goes', () => {
    expect(argsOf(press([], { ids: ['b', 'c'], edges: [{ from: 'b', to: 'c' }] }))).toMatchObject([{ ids: ['c'], actions: [{ path: ['b', 'c'] }] }]);
  });

  it('together goes in the same step, with a packet of its own that leaves with the other', () => {
    const at: AnimateStep = { ids: ['c'], actions: [{ do: 'send', packet: 'pedido', path: ['b', 'c'], overMs: 400 }], holdMs: 1000 };
    expect(argsOf(press([AT_B, at], { ids: ['d'] }, { isTogether: true }))).toMatchObject([{ action: 'update_step', at: 1, ids: ['c', 'd'], holdMs: 1000, actions: [{ path: ['b', 'd'], overMs: 400 }, { path: ['b', 'c'] }] }]);
    expect(press([AT_B, at], { ids: ['c'] }, { isTogether: true })).toEqual([]);
  });

  it('an animation without actions only has its boxes', () => {
    expect(argsOf(press([{ ids: ['a'] }], { ids: ['b'] }, { isScene: false }))).toEqual([{ action: 'add_step', ids: ['b'] }]);
    expect(argsOf(press([{ ids: ['a'] }], { ids: ['b'] }, { isScene: false, isTogether: true }))).toEqual([{ action: 'update_step', at: 0, ids: ['a', 'b'] }]);
  });
});

it('a step without a packet knows how one could come to it', () => {
  expect(waysInto([{ ids: ['a'] }, { ids: ['b'] }], 1, index)).toEqual([['a', 'b']]);
  expect(waysInto([{ ids: ['a'] }], 0, index)).toEqual([]);
});
