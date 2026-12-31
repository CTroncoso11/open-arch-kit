import { describe, expect, it } from 'vitest';
import type { Json, JsonObject } from '../model/index.js';
import { unreadable } from '../doc-text.js';
import { runCommand } from './run.js';
import { RawOpSchema, applyRawOp, atPath, deleteRaw, findElement, summarizeRawOps, toJson, type DataOp, type RawOp } from './raw.js';
import type { CommandCtx } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true }, unreadable };

const flow = (): Json =>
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

function run(doc: Json, ...ops: DataOp[]): Json {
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

describe('replace', () => {
  it('puts back a whole document exactly, with the steps of its own animation', () => {
    const [first, second] = [{ from: 'a', to: 'b', label: 'uno' }, { from: 'b', to: 'a', label: 'dos' }];
    const saved: JsonObject = { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [first, second], animate: { steps: [{ ids: ['steps.0'] }] } };
    const now: JsonObject = { ...saved, steps: [second, first], animate: { steps: [{ ids: ['steps.1'] }] } };
    expect(runCommand(now, { name: 'replace', args: { doc: saved } }, CTX).doc).toEqual(saved);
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

  it('move writes rounded positions, keeps the lock flag, and only for positioned types', () => {
    expect(atPath(run(flow(), { op: 'move', id: 'c', x: 10.4, y: 20.6 }), 'positions.c')).toEqual({ x: 10, y: 21 });
    const locked = toJson({ type: 'flow', nodes: [{ id: 'a' }], edges: [], positions: { a: { x: 0, y: 0, locked: true } } });
    expect(atPath(run(locked, { op: 'move', id: 'a', x: 5, y: 6 }), 'positions.a')).toEqual({ x: 5, y: 6, locked: true });
    expect(() => run(toJson({ type: 'gantt', sections: [] }), { op: 'move', id: 'a', x: 0, y: 0 })).toThrow(/no guarda posiciones/);
    const state = toJson({ type: 'state', states: [{ id: 's', note: 'n' }], transitions: [] });
    expect(atPath(run(state, { op: 'move', id: 's__note', x: 5, y: 6 }), 'positions.s__note')).toEqual({ x: 5, y: 6 });
    // Only a state has a note with a box of its own: in another place nothing would draw the position.
    expect(() => run({ type: 'state', states: [{ id: 's' }], transitions: [] }, { op: 'move', id: 's__note', x: 5, y: 6 })).toThrow(/s__note/);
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

describe('RawOpSchema and summarizeRawOps', () => {
  it('parses every op kind and rejects unknown ones', () => {
    const ops: RawOp[] = [
      { op: 'set', id: 'a', fields: { label: 'x' } },
      { op: 'add', to: 'nodes', item: { id: 'n' } },
      { op: 'delete', ids: ['b', 'c'] },
      { op: 'move', id: 'a', x: 1.2, y: 3 },
      { op: 'replace', text: 'flow' },
    ];
    expect(ops.map((op) => RawOpSchema.parse(op))).toEqual(ops);
    expect(RawOpSchema.safeParse({ op: 'rename', id: 'a' }).success).toBe(false);
    expect(summarizeRawOps(ops)).toBe('a: label; +n en nodes; borra b, c; mueve a a 1,3; reemplaza el texto');
  });

  it('keeps the summary short', () => {
    const long = summarizeRawOps([{ op: 'delete', ids: Array.from({ length: 80 }, (_, i) => `nodo${i}`) }]);
    expect(long.length).toBe(160);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('prototype keys', () => {
  it('never reach or write Object.prototype', () => {
    expect(() => run(flow(), { op: 'set', id: '__proto__', fields: { polluted: 'yes' } })).toThrow(/No existe el elemento/);
    expect(() => run(flow(), { op: 'add', to: '__proto__.x', item: { id: 'p' } })).toThrow();
    expect(() => run(flow(), { op: 'add', to: '__proto__', item: { id: 'p' } })).toThrow();
    const fields: Record<string, unknown> = JSON.parse('{"__proto__":{"polluted":"yes"}}');
    expect(() => run(flow(), { op: 'set', id: 'a', fields })).toThrow(/no es un nombre de campo permitido/);
    expect(() => run(flow(), { op: 'set', id: 'constructor.prototype', fields: { polluted: 'yes' } })).toThrow(/No existe el elemento/);
    expect(findElement(flow(), '__proto__')).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
    expect(Object.prototype).not.toHaveProperty('x');
  });
});

describe('raw commands', () => {
  const file = (): JsonObject => {
    const doc = flow();
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) throw new Error('objeto esperado');
    return doc;
  };

  it('run on the whole file and never touch the input', () => {
    const before = file();
    const snapshot = JSON.stringify(before);
    const r = runCommand(before, { name: 'raw_set', args: { id: 'a', fields: { label: 'Alfa' } } }, CTX);
    expect(r.refused).toBeUndefined();
    expect(r.doc && findElement(r.doc, 'a')).toMatchObject({ label: 'Alfa' });
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(r.summary).toBe('a: label');
  });

  it('report the ids or paths they touched, so presence works for raw ops too', () => {
    const touched = (name: string, args: unknown): string[] => runCommand(file(), { name, args }, CTX).touched;
    expect(touched('raw_set', { id: 'a', fields: { label: 'Alfa' } })).toEqual(['a']);
    expect(touched('raw_set', { id: 'edges.1', fields: { label: 'x' } })).toEqual(['edges.1']);
    expect(touched('raw_add', { to: 'nodes', item: { id: 'd' } })).toEqual(['d']);
    expect(touched('raw_add', { to: 'edges', item: { from: 'a', to: 'b' } })).toEqual(['edges.3']);
    expect(touched('raw_delete', { ids: ['b', 'edges.0'] })).toEqual(['b', 'edges.0']);
    expect(touched('raw_move', { id: 'c', x: 5, y: 6 })).toEqual(['c']);
  });

  it('turn the thrown errors into refusals', () => {
    expect(runCommand(file(), { name: 'raw_delete', args: { ids: ['zz'] } }, CTX).refused).toBe('No existe el elemento "zz".');
    expect(runCommand(file(), { name: 'raw_add', args: { to: 'nodes.0.label', item: {} } }, CTX).refused).toMatch(/no es un arreglo/);
  });

  it('refuse fields that the written text does not read, naming the field', () => {
    const pages: JsonObject = { type: 'pages', pages: [{ id: '1', name: 's', diagram: { type: 'gitgraph', actions: [{ do: 'commit', id: 'n1' }] } }] };
    const set = runCommand(pages, { name: 'raw_set', args: { id: 'n1', fields: { actions: 0 } } }, CTX);
    expect(set.refused).toMatch(/^raw_set: /);
    expect(set.refused).toContain('actions');
    expect(set.doc).toBeUndefined();
    const er = runCommand({ type: 'er', entities: [{ id: 'n1' }] }, { name: 'raw_set', args: { id: 'n1', fields: { do: 0 } } }, CTX);
    expect(er.refused).toContain('do');
    const added = runCommand(file(), { name: 'raw_add', args: { to: 'nodes', item: { id: 'd', nope: 1 } } }, CTX);
    expect(added.refused).toMatch(/^raw_add: /);
    expect(added.refused).toContain('nope');
  });

  it('replace swaps the whole document', () => {
    const r = runCommand(file(), { name: 'replace', args: { doc: { type: 'flow', nodes: [], edges: [] } } }, CTX);
    expect(r.doc).toEqual({ type: 'flow', nodes: [], edges: [] });
    expect(runCommand(file(), { name: 'replace', args: { doc: [1] } }, CTX).refused).toMatch(/objeto JSON/);
  });

  it('deleteRaw returns a pruned copy', () => {
    const doc = file();
    expect(atPath(deleteRaw(doc, ['b']), 'edges')).toEqual([{ from: 'a', to: 'c' }]);
    expect(atPath(doc, 'edges')).toHaveLength(3);
  });
});
