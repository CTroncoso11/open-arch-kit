import { describe, expect, it } from 'vitest';
import { issuesIn } from './issues.js';

/** One box over a part of the other. */
const CROWDED = {
  type: 'flow',
  nodes: [{ id: 'pagos' }, { id: 'banco' }, { id: 'cola' }],
  edges: [{ from: 'pagos', to: 'cola' }],
  positions: { pagos: { x: 0, y: 0 }, banco: { x: 60, y: 20 }, cola: { x: 500, y: 0 } },
};

describe('what is seen wrong without an image', () => {
  it('gives the boxes at fault, how much is covered and where to move one, as data', async () => {
    const { issues = [] } = await issuesIn(CROWDED);
    const found = issues.find(({ rule }) => rule === 'node-overlap');
    expect([...(found?.nodes ?? [])].sort()).toEqual(['banco', 'pagos']);
    expect(found?.overlap).toBeGreaterThan(0);
    expect(found?.fix).toMatchObject({ kind: 'move', by: [expect.any(Number), expect.any(Number)] });
    expect(found).not.toHaveProperty('message');
  });

  it('gives an empty list for a drawing that is fine, and none for one that is not measured', async () => {
    expect(await issuesIn({ type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [{ from: 'a', to: 'b' }] })).toEqual({ issues: [] });
    const nodes = Array.from({ length: 1600 }, (_, i) => ({ id: `n${i}` }));
    for (const data of [{ type: 'pages', pages: [{ id: 'p', diagram: CROWDED }] }, { type: 'flow', nodes, edges: [] }, { type: 'nope' }]) expect(await issuesIn(data)).toEqual({});
  });
});
