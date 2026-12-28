import { describe, expect, it } from 'vitest';
import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { checkDiagram } from 'oak-format/engine/read-diagram.js';
import { apartBy, lateBy, meet } from '../test-utils/people.js';

const flow = (more: JsonObject = {}): JsonObject => ({ type: 'flow', format: 3, nodes: [{ id: 'a' }], edges: [], ...more });
const list = (doc: JsonObject, key: string): JsonObject[] => doc[key] as JsonObject[];
const idsOf = (doc: JsonObject, key: string): Json[] => list(doc, key).map((item) => item.id ?? null);
const late = lateBy(meet);
const apart = apartBy(meet);

describe('two new things with the same id on a copy that is behind', () => {
  it('keeps both and the lines and the pinned place of the later one follow its new id', () => {
    const box = (label: string): JsonObject => flow({ nodes: [{ id: 'a' }, { id: 'n', label }], edges: [{ from: 'a', to: 'n' }], positions: { n: { x: label.length, y: 0 } } });
    const merged = late(flow(), box('uno'), box('otro'));
    expect(idsOf(merged, 'nodes').sort()).toEqual(['a', 'n', 'n-2']);
    expect(list(merged, 'edges').map(({ to }) => to).sort()).toEqual(['n', 'n-2']);
    expect(merged.positions).toEqual({ n: { x: 3, y: 0 }, 'n-2': { x: 4, y: 0 } });
    expect(() => checkDiagram(merged)).not.toThrow();
  });

  it('does not copy what both wrote alike', () => {
    const same = flow({ nodes: [{ id: 'a' }, { id: 'n' }] });
    expect(idsOf(late(flow(), same, same), 'nodes')).toEqual(['a', 'n']);
  });
});

describe('what two right changes leave wrong', () => {
  it('gives another id to a shape that has the one of a box', () => {
    const merged = apart(flow(), flow({ nodes: [{ id: 'a' }, { id: 'n' }] }), flow({ shapes: [{ id: 'n', kind: 'rect', x: 0, y: 0 }] }));
    expect(idsOf(merged, 'shapes')).toEqual(['n-2']);
    expect(() => checkDiagram(merged)).not.toThrow();
  });

  it('keeps the newest format of what both brought', () => {
    const data = flow({ datasets: { d: { columns: [{ name: 'id', type: 'text' }], rows: [['a']] } } });
    const merged = apart({ type: 'flow', nodes: [{ id: 'a' }], edges: [] }, data, { type: 'flow', format: 2, nodes: [{ id: 'a' }], edges: [] });
    expect(merged.format).toBe(3);
    expect(() => checkDiagram(merged)).not.toThrow();
  });

  it('drops the action on a shape that someone else deleted, also with format 2', () => {
    const start: JsonObject = { type: 'flow', format: 2, nodes: [{ id: 'a' }], edges: [], shapes: [{ id: 's', kind: 'rect', x: 0, y: 0 }] };
    const merged = apart(start, { ...start, shapes: [] }, { ...start, animate: { steps: [{ actions: [{ do: 'hide', on: ['s'] }] }] } });
    expect(() => checkDiagram(merged)).not.toThrow();
  });
});
