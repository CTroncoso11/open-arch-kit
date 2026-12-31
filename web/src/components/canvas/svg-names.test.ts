import { describe, expect, it } from 'vitest';
import { CLS, edgeSelector, labelSelector, SEL } from './svg-names';

describe('svg names', () => {
  it('keeps the names that saved and exported drawings have', () => {
    expect(CLS).toMatchObject({ node: 'oak-node', edge: 'oak-edge', label: 'oak-elabel', end: 'oak-eend', card: 'oak-ecard', hit: 'oak-hit', zone: 'oak-zone', lane: 'oak-lane', shape: 'oak-shape' });
  });

  it('looks for one connection and its label by their number', () => {
    expect(edgeSelector(3)).toBe('g.oak-edge[data-index="3"]');
    expect(labelSelector(3)).toBe('g.oak-elabel[data-index="3"]');
    expect(SEL.node).toBe('g.oak-node');
  });
});
