import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findNode } from 'oak-format/engine/model/ops.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { applyStack } from './stack-apply.js';

describe('applyStack', () => {
  const doc: JsonObject = {
    type: 'flow',
    nodes: [{ id: 'a', label: 'A', z: 2 }, { id: 'b', label: 'B' }],
    edges: [],
    shapes: [{ id: 's', kind: 'rect', x: 0, y: 0 }],
  };

  it('patches nodes and shapes, drops z when it is 0 and leaves the arrays in order', () => {
    const next = applyStack(doc, new Map([['a', 0], ['b', 4], ['s', -1]]));
    expect(findNode(next, 'a')).not.toHaveProperty('z');
    expect(findNode(next, 'b')?.z).toBe(4);
    expect(findShape(next, 's')?.z).toBe(-1);
    expect((next.nodes as JsonObject[]).map((n) => n.id)).toEqual(['a', 'b']);
  });
});
