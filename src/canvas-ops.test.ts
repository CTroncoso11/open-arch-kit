import { describe, expect, it } from 'vitest';
import { CanvasOpSchema, atPath, findElement, summarize, toJson, type CanvasOp, type DataOp, type JsonValue } from './canvas-ops.js';
import { applyRawOp } from './commands/raw.js';

const flow = (): JsonValue =>
  toJson({
    type: 'flow',
    lanes: [{ id: 'l1', title: 'L', nodes: ['a', 'b', 'c'] }],
    nodes: [{ id: 'a', label: 'A', sub: 'x' }, { id: 'b' }, { id: 'c' }],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'a', to: 'c' },
    ],
    positions: { a: { x: 1, y: 2 }, b: { x: 3, y: 4 } },
  });

function run(doc: JsonValue, ...ops: DataOp[]): JsonValue {
  for (const op of ops) applyRawOp(doc, op);
  return doc;
}

describe('findElement', () => {
  const doc = toJson({ type: 'architecture', zones: [{ id: 'z', title: 'Z', nodes: [{ id: 'deep', title: 'D' }] }], nodes: [], edges: [{ from: 'deep', to: 'deep' }] });

  it('finds by id anywhere, by JSON path, and the root with "."', () => {
    expect(findElement(doc, 'deep')).toEqual({ id: 'deep', title: 'D' });
    expect(findElement(doc, 'edges.0')).toEqual({ from: 'deep', to: 'deep' });
    expect(findElement(doc, '.')).toBe(doc);
    expect(findElement(doc, 'nada')).toBeUndefined();
    expect(atPath(doc, 'zones.0.nodes.0.title')).toBe('D');
  });
});

describe('applyRawOp', () => {
  it('set merges fields and null deletes them', () => {
    const doc = run(flow(), { op: 'set', id: 'a', fields: { label: 'Alfa', sub: null, status: 'prop' } }, { op: 'set', id: '.', fields: { title: 'T' } });
    expect(findElement(doc, 'a')).toEqual({ id: 'a', label: 'Alfa', status: 'prop' });
    expect(atPath(doc, 'title')).toBe('T');
  });

  it('set edits an edge by path', () => {
    expect(findElement(run(flow(), { op: 'set', id: 'edges.1', fields: { label: 'sí' } }), 'edges.1')).toEqual({ from: 'b', to: 'c', label: 'sí' });
  });

  it('add inserts at the end or at an index, and creates a missing array', () => {
    const doc = run(flow(), { op: 'add', to: 'nodes', item: { id: 'd' } }, { op: 'add', to: 'nodes', item: { id: 'first' }, index: 0 }, { op: 'add', to: 'notes', item: 'n' });
    expect(atPath(doc, 'nodes.0.id')).toBe('first');
    expect(atPath(doc, 'nodes.4.id')).toBe('d');
    expect(atPath(doc, 'notes')).toEqual(['n']);
  });

  it('delete removes the elements, their edges, lane entries and positions', () => {
    const doc = run(flow(), { op: 'delete', ids: ['b'] });
    expect(atPath(doc, 'nodes')).toEqual([{ id: 'a', label: 'A', sub: 'x' }, { id: 'c' }]);
    expect(atPath(doc, 'edges')).toEqual([{ from: 'a', to: 'c' }]);
    expect(atPath(doc, 'lanes.0.nodes')).toEqual(['a', 'c']);
    expect(atPath(doc, 'positions')).toEqual({ a: { x: 1, y: 2 } });
  });

  it('delete accepts several edge paths at once', () => {
    expect(atPath(run(flow(), { op: 'delete', ids: ['edges.0', 'edges.2'] }), 'edges')).toEqual([{ from: 'b', to: 'c' }]);
  });

  it('move writes rounded positions and only for positioned types', () => {
    expect(atPath(run(flow(), { op: 'move', id: 'c', x: 10.4, y: 20.6 }), 'positions.c')).toEqual({ x: 10, y: 21 });
    expect(() => run(toJson({ type: 'gantt', sections: [] }), { op: 'move', id: 'a', x: 0, y: 0 })).toThrow(/no guarda posiciones/);
    const state = toJson({ type: 'state', states: [{ id: 's', note: 'n' }], transitions: [] });
    expect(atPath(run(state, { op: 'move', id: 's__note', x: 5, y: 6 }), 'positions.s__note')).toEqual({ x: 5, y: 6 });
  });

  it.each<[string, DataOp, RegExp]>([
    ['an unknown id', { op: 'set', id: 'zz', fields: {} }, /No existe el elemento "zz"/],
    ['a path that is not an array', { op: 'add', to: 'nodes.0.label', item: {} }, /no es un arreglo/],
    ['a missing item', { op: 'add', to: 'nodes', item: undefined }, /falta item/],
    ['the root', { op: 'delete', ids: ['.'] }, /raíz/],
    ['moving an unknown node', { op: 'move', id: 'zz', x: 0, y: 0 }, /No existe/],
  ])('rejects %s', (_label, op, message) => {
    expect(() => applyRawOp(flow(), op)).toThrow(message);
  });
});

describe('CanvasOpSchema and summarize', () => {
  it('parses every op kind and rejects unknown ones', () => {
    const ops: CanvasOp[] = [
      { op: 'set', id: 'a', fields: { label: 'x' } },
      { op: 'add', to: 'nodes', item: { id: 'n' } },
      { op: 'delete', ids: ['b', 'c'] },
      { op: 'move', id: 'a', x: 1.2, y: 3 },
      { op: 'replace', text: 'flow' },
    ];
    expect(ops.map((op) => CanvasOpSchema.parse(op))).toEqual(ops);
    expect(CanvasOpSchema.safeParse({ op: 'rename', id: 'a' }).success).toBe(false);
    expect(summarize(ops)).toBe('a: label; +n en nodes; borra b, c; mueve a a 1,3; reemplaza el texto');
  });

  it('keeps the summary short', () => {
    const long = summarize([{ op: 'delete', ids: Array.from({ length: 80 }, (_, i) => `nodo${i}`) }]);
    expect(long.length).toBe(160);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('prototype keys', () => {
  it('never reach or write Object.prototype', () => {
    expect(() => run(flow(), { op: 'set', id: '__proto__', fields: { polluted: 'yes' } })).toThrow(/No existe el elemento/);
    expect(() => run(flow(), { op: 'add', to: '__proto__.x', item: { id: 'p' } })).toThrow();
    expect(() => run(flow(), { op: 'add', to: '__proto__', item: { id: 'p' } })).toThrow();
    expect(() => run(flow(), { op: 'set', id: 'a', fields: JSON.parse('{"__proto__":{"polluted":"yes"}}') })).toThrow(/no es un nombre de campo permitido/);
    expect(() => run(flow(), { op: 'set', id: 'constructor.prototype', fields: { polluted: 'yes' } })).toThrow(/No existe el elemento/);
    expect(findElement(flow(), '__proto__')).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.prototype).not.toHaveProperty('x');
  });
});
