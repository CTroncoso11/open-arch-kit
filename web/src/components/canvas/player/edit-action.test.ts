// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { NO_DEFINITIONS } from 'oak-format/engine/model/look/definitions.js';
import { callsToAdd, isEnough } from './edit-action';

const DOC: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  lanes: [{ id: 'l', nodes: ['c'] }],
  edges: [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
  ],
};
const SLOT = { step: 1, count: 2 };
const args = (calls: ReturnType<typeof callsToAdd>): unknown[] => calls.map((call) => call.args);

describe('new actions', () => {
  it('sends the packet of the file, or a first one made in the same undo step', () => {
    const way = [{ from: 'a', to: 'b' }];
    expect(args(callsToAdd('send', way, SLOT, DOC, NO_DEFINITIONS))).toEqual([
      { action: 'set_packet', name: 'paquete', packet: { color: 'amber' } },
      { action: 'add_action', step: 1, path: [2], do: { do: 'send', packet: 'paquete', path: ['a', 'b'] } },
    ]);
    expect(args(callsToAdd('send', ['a', 'b', 'c'], { step: 0, under: [0, 1], count: 0 }, DOC, { ...NO_DEFINITIONS, packets: { pedido: {} } }))).toEqual([
      { action: 'add_action', step: 0, path: [0, 1, 0], do: { do: 'send', packet: 'pedido', path: ['a', 'b', 'c'] } },
    ]);
    expect(callsToAdd('send', ['a', 'c'], SLOT, DOC, NO_DEFINITIONS)).toEqual([]);
  });

  it('plays an animation that can be seen in the piece', () => {
    const spin = { durationMs: 500, frames: [{ at: 100, rotate: 360 }] };
    const definitions = { ...NO_DEFINITIONS, motions: { spin } };
    expect(args(callsToAdd('play', ['a'], SLOT, DOC, definitions))).toEqual([{ action: 'add_action', step: 1, path: [2], do: { do: 'play', motion: 'spin', on: 'a' } }]);
    const [made, ...added] = args(callsToAdd('play', [{ from: 'a', to: 'b' }, 'l'], SLOT, DOC, definitions));
    const name = made && typeof made === 'object' && 'name' in made ? made.name : undefined;
    expect(made).toMatchObject({ action: 'set', frames: [{ opacity: 0 }, { opacity: 1 }] });
    expect(added).toMatchObject([{ path: [2], do: { motion: name } }, { path: [3], do: { motion: 'spin', on: 'l' } }]);
  });

  it('changes, shows and hides what was picked', () => {
    expect(args(callsToAdd('set', ['a', 'l'], SLOT, DOC, NO_DEFINITIONS))).toMatchObject([{ do: { on: 'a', look: { fill: 'amber' } } }, { do: { on: 'l', look: { opacity: 0.4 } } }]);
    expect(args(callsToAdd('hide', ['a', { from: 'a', to: 'b' }], SLOT, DOC, NO_DEFINITIONS))).toMatchObject([{ do: { do: 'hide', on: ['a', { from: 'a', to: 'b' }] } }]);
    expect(callsToAdd('show', [], SLOT, DOC, NO_DEFINITIONS)).toEqual([]);
  });

  it('knows when a pick is enough', () => {
    expect(isEnough('send', ['a'], DOC)).toBe(false);
    expect(isEnough('send', ['b', 'a'], DOC)).toBe(true);
    expect(isEnough('set', ['a'], DOC)).toBe(true);
  });
});
