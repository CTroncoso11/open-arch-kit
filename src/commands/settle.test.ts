import { describe, expect, test } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { settleDoc } from './settle.js';

const er = (): JsonObject => ({
  type: 'er',
  entities: [
    { id: 'users', columns: [{ name: 'id', key: 'pk' }] },
    { id: 'orders', columns: [{ name: 'id', key: 'pk' }, { name: 'user_id' }] },
  ],
  relations: [{ from: 'users', to: 'orders', fromColumns: ['id'], toColumns: ['user_id'] }],
});

describe('settleDoc', () => {
  test('settles ER documents through settleErKeys', () => {
    const before = er();
    const after = structuredClone(before);
    const next = settleDoc(before, after);
    expect(next).not.toBe(after);
    expect(next).toMatchObject({ type: 'er' });
  });

  test('returns the same after object when nothing changes or the kind has no settler', () => {
    const flow: JsonObject = { type: 'flow', nodes: [{ id: 'a' }], edges: [] };
    expect(settleDoc(flow, flow)).toBe(flow);
    const ok = er();
    const after = structuredClone(ok);
    after.relations = [];
    expect(settleDoc(ok, after)).toBe(after);
    const other: JsonObject = { title: 'X' };
    expect(settleDoc(other, other)).toBe(other);
  });
});
