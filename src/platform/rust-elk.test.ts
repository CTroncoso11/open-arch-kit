import { readFileSync } from 'node:fs';
import type { ElkNode } from '@openedges/elk-layout';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { deepGraphText } from 'oak-format/engine/test-utils/deep-graph.js';
import { loadElk } from 'oak-format/engine/platform/elk-engine.js';
import { hasStopped, orderWith } from 'oak-format/engine/platform/rust-elk.js';

const simple = (): ElkNode => ({
  id: 'root',
  layoutOptions: { 'elk.algorithm': 'layered', 'elk.edgeRouting': 'ORTHOGONAL' },
  children: ['a', 'b'].map((id) => ({ id, width: 80, height: 40 })),
  edges: [{ id: 'e', sources: ['a'], targets: ['b'], labels: [{ id: 'l', text: ' ', width: 40, height: 16 }] }],
});

describe('ELK in Rust', () => {
  it('places the boxes, the arrows and their labels, and leaves the graph as it was', () => {
    const asked = simple();
    const { children = [], edges = [] } = orderWith(loadElk(), asked);
    expect(asked).toEqual(simple());
    expect(children[1]?.x).toBeGreaterThan(80);
    expect(edges[0]?.sections).toHaveLength(1);
    expect(edges[0]?.labels?.[0]).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });
  });

  it('says that a graph ended its stack, and places the next one', () => {
    const elk = loadElk();
    const good = orderWith(elk, simple());
    const written = vi.spyOn(JSON, 'stringify').mockReturnValueOnce(deepGraphText());
    try {
      expect(() => orderWith(elk, simple())).toThrow(RangeError);
    } finally {
      written.mockRestore();
    }
    expect(orderWith(elk, simple())).toEqual(good);
  });

  it('says that it stopped when a graph breaks it, and places the next one', () => {
    const elk = loadElk();
    const good = orderWith(elk, simple());
    let failed: unknown;
    try {
      orderWith(elk, { ...simple(), layoutOptions: { 'elk.algorithm': 'nope' } });
    } catch (err) {
      failed = err;
    }
    expect(hasStopped(failed)).toBe(true);
    expect(orderWith(elk, simple())).toEqual(good);
  });

  it('installs no native build', () => {
    const lock = z.object({ packages: z.record(z.string(), z.object({ optionalDependencies: z.record(z.string(), z.string()).optional() })) });
    const { packages } = lock.parse(JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8')));
    const rust = Object.keys(packages).filter((path) => path.includes('@openedges/'));
    expect(rust, 'npm wrote the native builds again: take them and the optionalDependencies of @openedges/elk-layout out of package-lock.json').toEqual(['node_modules/@openedges/elk-layout']);
    expect(packages[rust[0] ?? '']?.optionalDependencies).toBeUndefined();
  });
});
