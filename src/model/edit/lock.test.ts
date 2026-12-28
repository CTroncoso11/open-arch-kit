import { describe, expect, it } from 'vitest';
import type { Box, JsonObject } from 'oak-format/engine/model/model.js';
import { setLocked } from './lock.js';

const BOXES: Record<string, Box> = {
  a: { x: 10, y: 20, w: 100, h: 40 },
  b: { x: 200, y: 30, w: 100, h: 40 },
};

const FLOW: JsonObject = { type: 'flow', nodes: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], edges: [] };

describe('setLocked', () => {
  it('pins every box first and locks only the requested ids', () => {
    const next = setLocked(FLOW, ['a'], true, BOXES);
    expect(next.positions).toEqual({ a: { x: 10, y: 20, locked: true }, b: { x: 200, y: 30 } });
  });

  it('unlocks without moving the pinned position', () => {
    const locked = setLocked(FLOW, ['a'], true, BOXES);
    const unlocked = setLocked(locked, ['a'], false, BOXES);
    expect(unlocked.positions).toEqual({ a: { x: 10, y: 20 }, b: { x: 200, y: 30 } });
  });

  it('leaves an unchanged lock unchanged', () => {
    const locked = setLocked(FLOW, ['a'], true, BOXES);
    expect(setLocked(locked, ['a'], true, BOXES)).toEqual(locked);
  });
});

it('writes nothing in what every object has when a box is named like it', () => {
  const doc = JSON.parse('{"type":"flow","nodes":[{"id":"__proto__"},{"id":"a"}],"edges":[],"positions":{"a":{"x":1,"y":2}}}') as JsonObject;
  setLocked(doc, ['__proto__', 'constructor'], true, BOXES);
  expect(Object.keys(Object.prototype)).toEqual([]);
});
