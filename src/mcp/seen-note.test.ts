import { describe, expect, it } from 'vitest';
import { seenNote } from './seen-note.js';

/** One box over a part of the other. */
const CROWDED = {
  type: 'flow',
  nodes: [{ id: 'pagos' }, { id: 'banco' }, { id: 'cola' }],
  edges: [{ from: 'pagos', to: 'cola' }],
  positions: { pagos: { x: 0, y: 0 }, banco: { x: 60, y: 20 }, cola: { x: 500, y: 0 } },
};

describe('what is seen wrong without an image', () => {
  it('names the pieces at fault', async () => {
    const note = await seenNote(CROWDED);
    expect(note).toContain('Se ve mal (medido, sin imagen):');
    expect(note).toMatch(/pagos.*banco|banco.*pagos/);
  });

  it('says nothing of a drawing that is fine, of one with pages, of a huge one and of what cannot be read', async () => {
    const nodes = Array.from({ length: 1600 }, (_, i) => ({ id: `n${i}` }));
    for (const data of [{ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] }, { pages: [{ id: 'p', diagram: CROWDED }] }, { type: 'flow', nodes, edges: [] }, { type: 'nope' }]) expect(await seenNote(data)).toBe('');
  });
});
