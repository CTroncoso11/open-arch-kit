import { describe, expect, it } from 'vitest';
import { findShape, getAt, selectionOfParts, type Box, type JsonObject } from '../model/index.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
  edges: [{ from: 'a', to: 'b' }],
  shapes: [{ id: 'flecha', kind: 'arrow', x: 10, y: 10, x2: 110, y2: 40 }],
  comments: [{ id: 'q', x: 0, y: 0, by: 'Ana', text: 'hola' }],
};

const BOXES: Record<string, Box> = {
  a: { x: 0, y: 0, w: 100, h: 40 },
  b: { x: 200, y: 37, w: 100, h: 60 },
  c: { x: 500, y: 90, w: 100, h: 40 },
};

const run = (doc: JsonObject, name: string, args: unknown, boxes: Record<string, Box> = {}): CommandResult => runCommand(doc, { name, args }, { ...CTX, boxes });

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

describe('move', () => {
  it('pins nodes and moves free arrows keeping their length, and comments', () => {
    const doc = changed(run(FLOW, 'move', { moves: [{ id: 'a', x: 1, y: 2 }, { id: 'flecha', x: 20, y: 20 }, { id: 'q', x: 7, y: 8 }] }));
    expect(doc).toMatchObject({ positions: { a: { x: 1, y: 2 } }, shapes: [{ x: 20, y: 20, x2: 120, y2: 50 }], comments: [{ x: 7, y: 8 }] });
  });

  it('pins the rest of the canvas first, as a drag in the editor does', () => {
    expect(changed(run(FLOW, 'move', { moves: [{ id: 'a', x: 40, y: 40 }] }, BOXES)).positions).toEqual({ a: { x: 40, y: 40 }, b: { x: 200, y: 37 }, c: { x: 500, y: 90 } });
  });

  it('leaves locked nodes in place and keeps the lock flag of the ones it moves', () => {
    const doc: JsonObject = { ...FLOW, positions: { a: { x: 1, y: 2, locked: true }, b: { x: 3, y: 4, locked: false } } };
    const r = run(doc, 'move', { moves: [{ id: 'a', x: 50, y: 50 }, { id: 'b', x: 60, y: 60 }] });
    expect(changed(r).positions).toEqual({ a: { x: 1, y: 2, locked: true }, b: { x: 60, y: 60, locked: false } });
    expect(r.summary).toBe('mueve b (bloqueados, no se mueven: a)');
    expect(run(doc, 'move', { moves: [{ id: 'a', x: 50, y: 50 }] }).doc).toBeUndefined();
  });

  it('refuses connections and types without positions', () => {
    expect(run(FLOW, 'move', { moves: [{ id: 'a->b', x: 0, y: 0 }] }).refused).toMatch(/no se puede mover/);
    expect(run({ type: 'mindmap', root: { label: 'x', id: 'r' } }, 'move', { moves: [{ id: 'r', x: 0, y: 0 }] }).refused).toMatch(/no guarda posiciones/);
  });

  it('moves a zone with content by the shift of its canvas box', () => {
    const arch: JsonObject = { type: 'architecture', nodes: [], zones: [{ id: 'z', nodes: [{ id: 'n' }] }], edges: [] };
    const boxes = { z: { x: 0, y: 0, w: 300, h: 200 }, n: { x: 20, y: 40, w: 100, h: 50 } };
    expect(changed(run(arch, 'move', { moves: [{ id: 'z', x: 100, y: 10 }] }, boxes)).positions).toEqual({ n: { x: 120, y: 50 } });
    expect(run(arch, 'move', { moves: [{ id: 'z', x: 100, y: 10 }] }).refused).toMatch(/zona con contenido/);
  });
});

describe('nudge', () => {
  it('moves what a zone holds once, even when it is given too', () => {
    const arch: JsonObject = { type: 'architecture', nodes: [], zones: [{ id: 'z', title: 'Z', nodes: [{ id: 'a' }, { id: 'b' }] }], edges: [] };
    const doc = changed(run(arch, 'nudge', { ids: ['z', 'a'], dx: 10, dy: 0 }, BOXES));
    expect(doc.positions).toMatchObject({ a: { x: 10, y: 0 }, b: { x: 210, y: 37 } });
  });

  it('shifts nodes, shapes and comments by dx, dy', () => {
    const doc = changed(run(FLOW, 'nudge', { ids: ['a', 'flecha', 'q'], dx: 8, dy: -8 }, BOXES));
    expect(getAt(doc, 'positions.a')).toEqual({ x: 8, y: -8 });
    expect(getAt(doc, 'shapes.0')).toMatchObject({ x: 18, y: 2, x2: 118, y2: 32 });
    expect(getAt(doc, 'comments.0')).toMatchObject({ x: 8, y: -8 });
  });
});

describe('nudge in a drawing that is laid out from its content', () => {
  const SEQUENCE: JsonObject = { type: 'sequence', participants: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', shiftX: 10 }], steps: [{ from: 'a', to: 'b', label: 'go' }] };

  it('takes a piece anywhere by its look, from where it already is', () => {
    const doc = changed(run(SEQUENCE, 'nudge', { ids: ['a', 'b'], dx: 24, dy: -8 }));
    expect(getAt(doc, 'participants')).toMatchObject([{ id: 'a', shiftX: 24, shiftY: -8 }, { id: 'b', shiftX: 34, shiftY: -8 }]);
    expect(doc.format).toBe(5);
  });

  it('writes nothing when it is back in its place', () => {
    expect(getAt(changed(run(SEQUENCE, 'nudge', { ids: ['b'], dx: -10, dy: 0 })), 'participants.1')).toEqual({ id: 'b', label: 'B' });
  });

  it('counts from what its style says, and a 0 wins over it', () => {
    const doc: JsonObject = { ...SEQUENCE, format: 5, styles: { node: { order: 1, shiftX: 30 } } };
    expect(getAt(changed(run(doc, 'nudge', { ids: ['a'], dx: 5, dy: 0 })), 'participants.0')).toMatchObject({ shiftX: 35 });
    expect(getAt(changed(run(doc, 'nudge', { ids: ['a'], dx: -30, dy: 0 })), 'participants.0')).toMatchObject({ shiftX: 0 });
  });

  it('does not go further than the look lets it, nor moves a message', () => {
    expect(getAt(changed(run(SEQUENCE, 'nudge', { ids: ['a'], dx: 9000, dy: 0 })), 'participants.0.shiftX')).toBe(4000);
    expect(run(SEQUENCE, 'nudge', { ids: ['steps.0'], dx: 8, dy: 0 }).refused).toBeDefined();
  });
});

describe('align and distribute', () => {
  it('align top snaps the boxes to the grid, as the editor does', () => {
    const r = run(FLOW, 'align', { ids: ['a', 'b'], mode: 'top' }, BOXES);
    expect(changed(r).positions).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 200, y: 0 } });
    expect(r.selection).toEqual({ kind: 'node', ids: ['a', 'b'] });
  });

  it('align needs two nodes and skips locked ones', () => {
    expect(run(FLOW, 'align', { ids: ['a'], mode: 'left' }, BOXES).refused).toBe('Selecciona al menos 2 nodos para alinear.');
    expect(run(FLOW, 'align', { ids: ['a', 'flecha'], mode: 'left' }, BOXES).refused).toBe('align: "flecha" no es un nodo.');
    const locked: JsonObject = { ...FLOW, positions: { a: { x: 0, y: 0, locked: true } } };
    expect(run(locked, 'align', { ids: ['a', 'b'], mode: 'top' }, BOXES).doc).toBeUndefined();
  });

  it('lines up a turned node by the room it is seen to take', () => {
    const doc: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'z', rotate: 90 }, { id: 'c' }], edges: [], positions: { a: { x: 40, y: 40 }, z: { x: 300, y: 200 }, c: { x: 800, y: 40 } } };
    const boxes = { a: { x: 40, y: 40, w: 120, h: 40 }, z: { x: 300, y: 200, w: 200, h: 40 }, c: { x: 800, y: 40, w: 120, h: 40 } };
    expect(getAt(changed(run(doc, 'align', { ids: ['a', 'z'], mode: 'top' }, boxes)), 'positions.z')).toEqual({ x: 300, y: 120 });
    expect(getAt(changed(run(doc, 'distribute', { ids: ['a', 'z', 'c'], axis: 'h' }, boxes)), 'positions.z.x')).toBe(384);
  });

  it('distribute spreads the middle boxes with equal gaps', () => {
    const doc = changed(run(FLOW, 'distribute', { ids: ['a', 'b', 'c'], axis: 'h' }, BOXES));
    expect(getAt(doc, 'positions.b.x')).toBe(248);
    expect(run(FLOW, 'distribute', { ids: ['a', 'b'], axis: 'h' }, BOXES).refused).toBe('Selecciona al menos 3 nodos para distribuir.');
  });

  it('refuses diagram types without positions', () => {
    expect(run({ type: 'gantt', sections: [] }, 'align', { ids: ['a', 'b'], mode: 'left' }).refused).toMatch(/^align: este cambio no aplica a diagramas gantt/);
  });
});

describe('auto_arrange', () => {
  it('drops manual positions and keeps the locked ones', () => {
    const doc: JsonObject = { ...FLOW, positions: { a: { x: 1, y: 2, locked: true }, b: { x: 3, y: 4 } } };
    const r = run(doc, 'auto_arrange', {});
    expect(changed(r).positions).toEqual({ a: { x: 1, y: 2, locked: true } });
    expect(r.touched).toEqual(['b']);
    expect(run(FLOW, 'auto_arrange', {}).doc).toBeUndefined();
  });
});

describe('reparent', () => {
  const LANES: JsonObject = {
    type: 'flow',
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    lanes: [{ id: 'l1', nodes: ['a', 'b'] }, { id: 'l2', nodes: ['c'] }],
    edges: [],
  };
  const ARCH: JsonObject = {
    type: 'architecture',
    nodes: [{ id: 'api' }, { id: 'db' }],
    zones: [{ id: 'z1', nodes: [{ id: 'old' }] }, { id: 'z2', nodes: [] }],
    edges: [],
  };

  it('moves nodes between lanes and refuses the root in flow', () => {
    const r = run(LANES, 'reparent', { ids: ['a'], into: 'l2' });
    const doc = changed(r);
    expect(getAt(doc, 'lanes.0.nodes')).toEqual(['b']);
    expect(getAt(doc, 'lanes.1.nodes')).toEqual(['c', 'a']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['a'] });
    expect(run(LANES, 'reparent', { ids: ['a'], into: 'l1' }).doc).toBeUndefined();
    expect(run(LANES, 'reparent', { ids: ['a'], into: 'root' }).doc).toBeUndefined();
  });

  it('moves architecture nodes into a zone and back to root', () => {
    const inZone = changed(run(ARCH, 'reparent', { ids: ['api'], into: 'z1' }));
    expect(getAt(inZone, 'nodes')).toEqual([{ id: 'db' }]);
    expect(getAt(inZone, 'zones.0.nodes')).toEqual([{ id: 'old' }, { id: 'api' }]);
    const toRoot = changed(run(inZone, 'reparent', { ids: ['api'], into: 'root' }));
    expect(getAt(toRoot, 'nodes')).toEqual([{ id: 'db' }, { id: 'api' }]);
    expect(getAt(toRoot, 'zones.0.nodes')).toEqual([{ id: 'old' }]);
  });

  it('moves class nodes between namespaces and out to root', () => {
    const namespaced: JsonObject = {
      type: 'class',
      classes: [{ id: 'A' }, { id: 'B' }],
      relations: [],
      namespaces: [{ id: 'ns', title: 'NS', classes: ['A'] }],
    };
    const into = changed(run(namespaced, 'reparent', { ids: ['B'], into: 'ns' }));
    expect(getAt(into, 'namespaces.0.classes')).toEqual(['A', 'B']);
    const out = changed(run(into, 'reparent', { ids: ['B'], into: 'root' }));
    expect(getAt(out, 'namespaces.0.classes')).toEqual(['A']);
  });

  it('moves state nodes into a composite state', () => {
    const states: JsonObject = {
      type: 'state',
      states: [{ id: 'outer', states: [{ id: 'inner' }] }, { id: 'other' }],
      transitions: [],
    };
    const doc = changed(run(states, 'reparent', { ids: ['other'], into: 'outer' }));
    expect(getAt(doc, 'states')).toHaveLength(1);
    expect(getAt(doc, 'states.0.states')).toEqual([{ id: 'inner' }, { id: 'other' }]);
  });

  it('moves dx/dy and reparents in the same single result', () => {
    const boxes: Record<string, Box> = {
      api: { x: 10, y: 20, w: 80, h: 40 },
      db: { x: 300, y: 20, w: 80, h: 40 },
      z1: { x: 0, y: 0, w: 200, h: 200 },
    };
    const doc = changed(run(ARCH, 'reparent', { ids: ['api'], into: 'z1', dx: 8, dy: -8 }, boxes));
    expect(getAt(doc, 'positions.api')).toEqual({ x: 18, y: 12 });
    expect(getAt(doc, 'positions.db')).toEqual({ x: 300, y: 20 });
    expect(getAt(doc, 'zones.0.nodes')).toEqual([{ id: 'old' }, { id: 'api' }]);
  });

  it('leaves locked nodes alone, both when reparenting and when moving', () => {
    const locked: JsonObject = { ...LANES, positions: { a: { x: 0, y: 0, locked: true }, b: { x: 10, y: 10 } } };
    const r = run(locked, 'reparent', { ids: ['a'], into: 'l2' });
    expect(r.doc).toBeUndefined();
    expect(r.summary).toContain('bloqueados, no se mueven: a');
    const mixed = changed(run(locked, 'reparent', { ids: ['a', 'b'], into: 'l2' }));
    expect(getAt(mixed, 'lanes.0.nodes')).toEqual(['a']);
    expect(getAt(mixed, 'lanes.1.nodes')).toEqual(['c', 'b']);
    const boxes: Record<string, Box> = { a: { x: 0, y: 0, w: 100, h: 40 }, b: { x: 10, y: 10, w: 100, h: 40 } };
    expect(run(locked, 'reparent', { ids: ['a'], into: 'l2', dx: 8, dy: 8 }, boxes).doc).toBeUndefined();
  });

  it('refuses non-node refs, unknown containers and types without containers', () => {
    expect(run(LANES, 'reparent', { ids: ['a'], into: 'nope' }).refused).toMatch(/No existe el elemento "nope"/);
    expect(run(LANES, 'reparent', { ids: ['l1'], into: 'l2' }).refused).toBe('reparent: "l1" no es un nodo.');
    expect(run({ ...LANES, edges: [{ from: 'a', to: 'b' }] }, 'reparent', { ids: ['a->b'], into: 'l2' }).refused).toBe('reparent: "a->b" no es un nodo.');
    expect(run(ARCH, 'reparent', { ids: ['api'], into: 'nope' }).refused).toMatch(/No existe el elemento "nope"/);
    expect(run({ type: 'er', entities: [{ id: 'u' }], relations: [] }, 'reparent', { ids: ['u'], into: 'z' }).refused).toMatch(/no tiene grupos/);
  });
});

describe('group', () => {
  const SHAPES: JsonObject = {
    type: 'flow',
    nodes: [{ id: 'a' }, { id: 'b' }],
    shapes: [
      { id: 's1', kind: 'rect', x: 0, y: 0, width: 40, height: 40 },
      { id: 's2', kind: 'rect', x: 20, y: 0, width: 40, height: 40 },
      { id: 'grupo', kind: 'rect', x: 50, y: 0, width: 40, height: 40 },
    ],
    edges: [{ from: 'a', to: 'b' }],
  };

  it('groups free shapes with a group name that does not clash with an id, and selects them', () => {
    const r = run(SHAPES, 'group', { ids: ['s1', 's2'] });
    const doc = changed(r);
    expect(findShape(doc, 's1')?.group).toBe('grupo-2');
    expect(findShape(doc, 's2')?.group).toBe('grupo-2');
    expect(findShape(doc, 'grupo')).not.toHaveProperty('group');
    expect(r.selection).toEqual({ kind: 'shape', ids: ['s1', 's2'] });
  });

  it('ungroups the whole group from any of its shapes and returns no change when already ungrouped', () => {
    const grouped = changed(run(SHAPES, 'group', { ids: ['s1', 's2'] }));
    const r = run(grouped, 'group', { ids: ['s1'], mode: 'ungroup' });
    const doc = changed(r);
    expect(findShape(doc, 's1')).not.toHaveProperty('group');
    expect(findShape(doc, 's2')).not.toHaveProperty('group');
    expect(r.selection).toEqual({ kind: 'shape', ids: ['s1', 's2'] });
    expect(run(SHAPES, 'group', { ids: ['s1', 's2'], mode: 'ungroup' }).doc).toBeUndefined();
  });

  it('refuses fewer than two shapes, shapes with boxes, connections and unknown refs', () => {
    expect(run(SHAPES, 'group', { ids: ['s1'] }).refused).toBe('Selecciona al menos 2 formas libres para agrupar.');
    expect(run(SHAPES, 'group', { ids: ['s1', 's1'] }).refused).toBe('Selecciona al menos 2 formas libres para agrupar.');
    expect(run(SHAPES, 'group', { ids: ['s1', 'a'] }).refused).toMatch(/^group: las formas libres no van dentro de una zona/);
    expect(run(SHAPES, 'group', { ids: ['s1', 'a->b'] }).refused).toBe('group: "a->b" no se puede agrupar (solo formas libres, cajas y zonas).');
    expect(run(SHAPES, 'group', { ids: ['a'], mode: 'ungroup' }).refused).toBe('group: "a" no es una forma libre, una zona ni un carril.');
    expect(run(SHAPES, 'group', { ids: ['s1', 'nope'] }).refused).toBe('No existe el elemento "nope".');
  });
});

describe('containers around boxes and zones', () => {
  const ARCH: JsonObject = {
    type: 'architecture',
    nodes: [{ id: 'web' }, { id: 'api' }],
    zones: [{ id: 'data', title: 'Data', nodes: [{ id: 'db' }], zones: [{ id: 'cold', title: 'Cold', nodes: [{ id: 'files' }] }] }],
    edges: [{ from: 'web', to: 'api' }],
  };
  const AT: Record<string, Box> = {
    web: { x: 0, y: 0, w: 80, h: 40 },
    api: { x: 200, y: 0, w: 80, h: 40 },
    db: { x: 400, y: 0, w: 80, h: 40 },
    files: { x: 600, y: 0, w: 80, h: 40 },
  };

  it('puts boxes in a new zone, selects it, and leaves them in their place', () => {
    const r = run(ARCH, 'group', { ids: ['web', 'api'] }, AT);
    const doc = changed(r);
    expect(r.selection).toEqual({ kind: 'zone', id: 'nueva-zona' });
    expect(getAt(doc, 'nodes')).toEqual([]);
    expect(getAt(doc, 'zones.1')).toMatchObject({ id: 'nueva-zona', nodes: [{ id: 'web' }, { id: 'api' }] });
    expect(doc.positions).toMatchObject({ web: { x: 0, y: 0 }, files: { x: 600, y: 0 } });
    const free = run(doc, 'group', { ids: ['nueva-zona'], mode: 'ungroup' }, AT);
    expect(getAt(changed(free), 'nodes')).toEqual([{ id: 'web' }, { id: 'api' }]);
    expect(free.selection).toEqual({ kind: 'node', ids: ['web', 'api'] });
  });

  it('selects what a removed zone held, with the zones in it whole', () => {
    const r = run(ARCH, 'group', { ids: ['data'], mode: 'ungroup' }, AT);
    expect(r.selection).toEqual(selectionOfParts({ nodes: ['db'], shapes: [], zones: ['cold'] }));
    expect(getAt(changed(r), 'zones')).toMatchObject([{ id: 'cold', nodes: [{ id: 'files' }] }]);
  });

  it('takes a zone into another one with a move, in one step', () => {
    const wrapped = changed(run(ARCH, 'group', { ids: ['web', 'api'] }, AT));
    const r = run(wrapped, 'reparent', { ids: ['data', 'db'], into: 'nueva-zona', dx: 10, dy: 5 }, AT);
    const doc = changed(r);
    expect(getAt(doc, 'zones')).toHaveLength(1);
    expect(getAt(doc, 'zones.0.zones.0.id')).toBe('data');
    expect(doc.positions).toMatchObject({ web: { x: 0, y: 0 }, db: { x: 410, y: 5 }, files: { x: 610, y: 5 } });
    expect(r.selection).toEqual({ kind: 'zone', id: 'data' });
    expect(getAt(changed(run(doc, 'reparent', { ids: ['data'], into: 'root' }, AT)), 'zones.1.id')).toBe('data');
  });

  it('refuses a zone inside itself, and containers that do not nest', () => {
    expect(run(ARCH, 'reparent', { ids: ['data'], into: 'cold' }, AT).refused).toMatch(/"data" no puede ir dentro de "cold"/);
    const classes: JsonObject = { type: 'class', classes: [{ id: 'A' }], relations: [], namespaces: [{ id: 'one', title: 'One', classes: ['A'] }, { id: 'two', title: 'Two', classes: [] }] };
    expect(run(classes, 'reparent', { ids: ['one'], into: 'two' }).refused).toMatch(/no puede ir dentro de otro/);
    expect(run(classes, 'group', { ids: ['one'] }).refused).toMatch(/no puede ir dentro de otro/);
    expect(run({ type: 'er', entities: [{ id: 'a' }], relations: [] }, 'group', { ids: ['a'] }).refused).toMatch(/no tiene contenedores/);
  });

  it('makes a lane, and takes it away', () => {
    const flow: JsonObject = { type: 'flow', nodes: [{ id: 'a' }, { id: 'b' }], edges: [] };
    const r = run(flow, 'group', { ids: ['a'] });
    expect(r.selection).toEqual({ kind: 'lane', id: 'nuevo-carril' });
    expect(run(changed(r), 'group', { ids: ['nuevo-carril'], mode: 'ungroup' }).doc?.lanes).toBeUndefined();
  });
});

describe('a command on many elements', () => {
  const doc: JsonObject = {
    type: 'architecture',
    nodes: [{ id: 'a', title: 'A' }, { id: 'held', title: 'Held', locked: true }],
    zones: [{ id: 'z', title: 'Z', nodes: [{ id: 'b', title: 'B' }], zones: [{ id: 'y', title: 'Y', nodes: [{ id: 'c', title: 'C' }] }] }],
    edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }],
    shapes: [{ id: 's', kind: 'rect', x: 5, y: 5, width: 50, height: 50 }],
    comments: [{ id: 'q', x: 0, y: 0, by: 'Ana', text: 'hello' }],
  };
  const boxes = Object.fromEntries(['a', 'held', 'b', 'c'].map((id, i): [string, Box] => [id, { x: i * 200, y: 0, w: 100, h: 40 }]));
  const ids = ['s', 'a', 'q', 'b', 'c'];
  const inTurn = (name: string, args: (id: string) => object, order = ids): JsonObject => order.reduce((d, id) => changed(run(d, name, args(id), boxes)), doc);

  it('leaves what the same command leaves on each one in turn', () => {
    expect(changed(run(doc, 'nudge', { ids, dx: 7, dy: 3 }, boxes))).toEqual(inTurn('nudge', (id) => ({ ids: [id], dx: 7, dy: 3 })));
    expect(changed(run(doc, 'style', { ids: ['a', 'b', 'edges.1', 's'], opacity: 0.5 }, boxes))).toEqual(inTurn('style', (id) => ({ ids: [id], opacity: 0.5 }), ['a', 'b', 'edges.1', 's']));
    expect(changed(run(doc, 'rotate', { ids: ['a', 'b', 's'], by: 30 }, boxes))).toEqual(inTurn('rotate', (id) => ({ ids: [id], by: 30 }), ['a', 'b', 's']));
    const at = { ...boxes, s: { x: 5, y: 5, w: 50, h: 50 } };
    const one = (d: JsonObject, id: string): JsonObject => changed(run(d, 'resize', { ids: [id], w: 180, h: 90 }, at));
    expect(changed(run(doc, 'resize', { ids: ['a', 'b', 's'], w: 180, h: 90 }, at))).toEqual(['a', 'b', 's'].reduce(one, doc));
  });

  it('moves twice what is named twice, and once what is in two of the zones', () => {
    const next = changed(run(doc, 'nudge', { ids: ['q', 'z', 'y', 's', 'q', 's'], dx: 10, dy: 0 }, boxes));
    expect(next).toMatchObject({ comments: [{ x: 20 }], shapes: [{ x: 25 }], positions: { b: { x: 410 }, c: { x: 610 } } });
  });

  it('deletes connections by the place that they had', () => {
    expect(changed(run(doc, 'delete', { ids: ['edges.0', 'edges.2'] })).edges).toEqual([{ from: 'b', to: 'c' }]);
  });
});
