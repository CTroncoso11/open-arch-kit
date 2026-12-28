import { describe, expect, it } from 'vitest';
import { isBlankDiagram } from './blank';
import type { JsonObject, PaletteItem } from 'oak-format/engine/model/model.js';
import { addItem } from 'oak-format/engine/model/ops.js';

describe('isBlankDiagram', () => {
  it.each([
    [{ type: 'flow', nodes: [], edges: [] }],
    [{ type: 'architecture', nodes: [], zones: [], edges: [] }],
    [{ type: 'gantt', sections: [] }],
    [{ type: 'sequence', participants: [], steps: [] }],
    [{ type: 'er', entities: [], relations: [] }],
    [{ type: 'class', classes: [], relations: [] }],
    [{ type: 'state', states: [], transitions: [] }],
    [{ type: 'gitgraph', actions: [] }],
    [{ type: 'chart', categories: [], series: [] }],
    [{ type: 'chart', categories: ['Ene'], series: [] }],
    [{ type: 'wireframe', screens: [] }],
  ])('is blank: %j', (doc) => {
    expect(isBlankDiagram(doc)).toBe(true);
  });

  it.each([
    [{ type: 'flow', nodes: [{ id: 'a' }], edges: [] }],
    [{ type: 'architecture', nodes: [], zones: [{ id: 'z' }], edges: [] }],
    [{ type: 'chart', categories: ['Ene'], series: [{ name: 'A', values: [1] }] }],
    [{ type: 'chart', kind: 'bar', data: { from: 'ventas' } }],
    [{ type: 'chart', kind: 'scatter', points: [{ x: 1, y: 2 }] }],
    [{ type: 'chart', kind: 'heatmap', matrix: { rows: ['a'], columns: ['b'], values: [[1]] } }],
    [{ type: 'sankey', data: { from: 'rutas' } }],
    [{ type: 'sankey', nodes: [], links: [{ from: 'a', to: 'b', value: 1 }] }],
    [{ type: 'topic', partitions: 3, events: [] }],
    [{ type: 'mindmap', root: { label: 'Idea central' } }],
    [{ type: 'flow', nodes: [], edges: [], shapes: [{ id: 's', kind: 'rect', x: 0, y: 0 }] }],
  ])('has content: %j', (doc) => {
    expect(isBlankDiagram(doc)).toBe(false);
  });
});

describe('adding the first element from the palette', () => {
  it.each<[JsonObject, PaletteItem, string]>([
    [{ type: 'flow', nodes: [], edges: [] }, { type: 'flow', shape: 'action' }, 'nodes'],
    [{ type: 'architecture', nodes: [], zones: [], edges: [] }, { type: 'box' }, 'nodes'],
    [{ type: 'architecture', nodes: [], zones: [], edges: [] }, { type: 'zone', zoneKind: 'plain' }, 'zones'],
    [{ type: 'er', entities: [], relations: [] }, { type: 'entity' }, 'entities'],
    [{ type: 'class', classes: [], relations: [] }, { type: 'class', shape: 'class' }, 'classes'],
    [{ type: 'state', states: [], transitions: [] }, { type: 'state', shape: 'state' }, 'states'],
  ])('%j gets its first element in %s', (doc, item, key) => {
    const out = addItem(doc, item, { x: 0, y: 0 }, { kind: 'root' });
    expect(out.doc[key]).toHaveLength(1);
    expect(isBlankDiagram(out.doc)).toBe(false);
  });
});
