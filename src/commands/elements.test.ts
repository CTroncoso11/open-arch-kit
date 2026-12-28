import { describe, expect, it } from 'vitest';
import { langFrom } from 'oak-format/engine/i18n/lang.js';
import { getAt, type Box, type IconCatalog, type JsonObject } from '../model/index.js';
import { parseDiagram } from 'oak-format/engine/render/index.js';
import { serializeClip, copyPayload, isObject } from '../model/index.js';
import { runCommand, runCommands, type CommandCall } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Validar', kind: 'decision' },
  ],
  edges: [{ from: 'a', to: 'b', label: 'json' }],
  lanes: [{ id: 'core', title: 'Core', nodes: ['a', 'b'] }],
  shapes: [{ id: 'flecha', kind: 'arrow', x: 10, y: 10, x2: 110, y2: 40 }],
  comments: [{ id: 'q', x: 0, y: 0, on: 'a', by: 'Ana', text: '¿Pull o push?' }],
};

const ARCH: JsonObject = {
  type: 'architecture',
  nodes: [{ id: 'user', title: 'Usuario', tech: 'user' }],
  zones: [{ id: 'gcp', title: 'GCP', kind: 'gcp', nodes: [{ id: 'api', title: 'Core API', tech: 'gcp.cloudrun' }, { id: 'db', tech: 'gcp.cloudsql' }] }],
  edges: [
    { from: 'user', to: 'api', label: 'HTTPS' },
    { from: 'api', to: 'db', label: 'SQL' },
  ],
  comments: [{ id: 'c', x: 5, y: 6, on: 'gcp', by: 'Ana', at: '2026-01-01T10:00:00Z', text: 'zona' }],
};

const STATE: JsonObject = { type: 'state', states: [{ id: 'idle', label: 'Inactivo' }, { id: 'run', label: 'Corriendo', states: [{ id: 'fetch', label: 'Leer' }] }], transitions: [{ from: 'idle', to: 'run' }] };
const CLASS: JsonObject = { type: 'class', classes: [{ id: 'Order' }], namespaces: [{ id: 'ventas', title: 'Ventas', classes: ['Order'] }] };
const ER: JsonObject = { type: 'er', entities: [{ id: 'users', columns: [{ name: 'id', type: 'uuid', key: 'pk' }] }] };
const PAGES: JsonObject = { type: 'pages', pages: [{ id: 'p1', name: 'Uno', diagram: FLOW }, { id: 'p2', name: 'Dos', diagram: { file: 'x.oak' } }] };

const run = (doc: JsonObject, name: string, args: unknown, ctx: CommandCtx = CTX, page?: string): CommandResult =>
  runCommand(doc, { name, args, ...(page === undefined ? {} : { page }) }, ctx);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

describe('add_node', () => {
  it('adds a flow node to a lane, connects it and pins it', () => {
    const r = run(FLOW, 'add_node', { label: 'Guardar en BD', parent: 'core', from: 'b', edgeLabel: 'válido', x: 300.4, y: 40, sub: 'INSERT' });
    expect(r.touched).toEqual(['guardar-en-bd']);
    const spec = parseDiagram(changed(r));
    if (spec.type !== 'flow') throw new Error('flow esperado');
    expect(spec.nodes.at(-1)).toMatchObject({ id: 'guardar-en-bd', label: 'Guardar en BD', sub: 'INSERT' });
    expect(spec.lanes?.[0]?.nodes).toEqual(['a', 'b', 'guardar-en-bd']);
    expect(spec.edges.at(-1)).toMatchObject({ from: 'b', to: 'guardar-en-bd', label: 'válido' });
    expect(spec.positions?.['guardar-en-bd']).toEqual({ x: 300, y: 40 });
    expect(r.selection).toEqual({ kind: 'node', ids: ['guardar-en-bd'] });
  });

  it('makes ids unique, refuses a taken id and leaves unplaced nodes to the layout', () => {
    const r = run(FLOW, 'add_node', { label: 'a' });
    expect(r.touched).toEqual(['a-2']);
    expect(changed(r).positions).toBeUndefined();
    expect(run(FLOW, 'add_node', { id: 'b', label: 'B' }).refused).toMatch(/ya existe/);
  });

  it('puts an architecture node in a zone with title, tech and stereotype', () => {
    const spec = parseDiagram(changed(run(ARCH, 'add_node', { label: 'Caché', tech: 'redis', sub: 'sesiones', parent: 'gcp', to: 'db' })));
    if (spec.type !== 'architecture') throw new Error('architecture esperado');
    expect(spec.zones[0]?.nodes.at(-1)).toMatchObject({ id: 'cache', title: 'Caché', stereotype: 'sesiones' });
    expect(spec.edges.at(-1)).toMatchObject({ from: 'cache', to: 'db' });
  });

  it('nests a state, adds a class to a namespace and an ER entity', () => {
    const state = parseDiagram(changed(run(STATE, 'add_node', { label: 'Parsear', parent: 'run' })));
    if (state.type !== 'state') throw new Error('state esperado');
    expect(state.states[1]?.states.map((s) => s.id)).toEqual(['fetch', 'parsear']);
    const cls = parseDiagram(changed(run(CLASS, 'add_node', { id: 'Item', label: 'Item', parent: 'ventas' })));
    if (cls.type !== 'class') throw new Error('class esperado');
    expect(cls.namespaces?.[0]?.classes).toEqual(['Order', 'Item']);
    const er = parseDiagram(changed(run(ER, 'add_node', { label: 'orders' })));
    if (er.type !== 'er') throw new Error('er esperado');
    expect(er.entities.map((e) => e.id)).toEqual(['users', 'orders']);
  });

  it('gives ER nodes _ ids and keeps - in the other graph kinds', () => {
    const once = changed(run(ER, 'add_node', { label: 'Entidad' }));
    expect(run(once, 'add_node', { label: 'Entidad' }).touched).toEqual(['entidad_2']);
    const er = parseDiagram(changed(run(ER, 'add_node', { label: 'Pedidos Cliente' })));
    if (er.type !== 'er') throw new Error('er esperado');
    expect(er.entities.map((e) => e.id)).toEqual(['users', 'pedidos_cliente']);
    for (const doc of [FLOW, ARCH, CLASS, STATE]) {
      const first = changed(run(doc, 'add_node', { label: 'Nuevo' }));
      expect(run(first, 'add_node', { label: 'Nuevo' }).touched).toEqual(['nuevo-2']);
    }
  });

  it('refuses types without nodes, groups of the wrong kind and unknown ends', () => {
    const gantt = run({ type: 'gantt', sections: [] }, 'add_node', { label: 'x' });
    expect(gantt.refused).toBe('add_node: en los diagramas gantt no se agregan nodos: agrega una pieza de ese dibujo o una forma libre.');
    expect(gantt.instead).toEqual(['part_add', 'add_node {shape}']);
    const untyped = run({ title: 'X' }, 'add_node', { label: 'x' });
    expect(untyped.refused).toMatch(/no se agregan nodos: agrega una forma libre\.$/);
    expect(untyped.instead).toEqual(['add_node {shape}']);
    langFrom(() => 'en');
    try {
      expect(run({ type: 'gantt', sections: [] }, 'add_node', { label: 'x' }).refused).toBe('add_node: nodes are not added to gantt diagrams: add a piece of that drawing or a free shape.');
    } finally {
      langFrom(() => 'es');
    }
    expect(run(FLOW, 'add_node', { label: 'x', parent: 'a' }).refused).toMatch(/no es un carril/);
    expect(run(ER, 'add_node', { label: 'x', parent: 'users' }).refused).toMatch(/no tiene grupos/);
    expect(run(FLOW, 'add_node', { label: 'x', from: 'nada' }).refused).toBe('add_node: No existe el elemento "nada".');
  });

  it('pins a node inside a pages document through its own positions', () => {
    const r = run(PAGES, 'add_node', { label: 'Nuevo', x: 5, y: 6 }, CTX, 'p1');
    expect(changed(r)).toMatchObject({ pages: [{ diagram: { positions: { nuevo: { x: 5, y: 6 } } } }, {}] });
  });

  it('creates a node from a catalog shape id, merging its fields under the explicit args', () => {
    const flow = parseDiagram(changed(run(FLOW, 'add_node', { label: 'Inicio', shape: 'flow-terminator' })));
    if (flow.type !== 'flow') throw new Error('flow esperado');
    expect(flow.nodes.at(-1)).toMatchObject({ id: 'inicio', kind: 'terminator', label: 'Inicio' });
    const arch = parseDiagram(changed(run(ARCH, 'add_node', { label: 'Cliente', shape: 'c4-person', parent: 'gcp', sub: 'usuario' })));
    if (arch.type !== 'architecture') throw new Error('architecture esperado');
    expect(arch.zones[0]?.nodes.at(-1)).toMatchObject({ id: 'cliente', kind: 'person', title: 'Cliente', stereotype: 'usuario' });
    const cls = parseDiagram(changed(run(CLASS, 'add_node', { label: 'Pedido', shape: 'uml-object' })));
    if (cls.type !== 'class') throw new Error('class esperado');
    expect(cls.classes.at(-1)).toMatchObject({ id: 'pedido', kind: 'object', label: 'Pedido', attributes: ['campo = valor'] });
    const overridden = parseDiagram(changed(run(FLOW, 'add_node', { label: 'Doc', shape: 'flow-document', kind: 'action' })));
    if (overridden.type !== 'flow') throw new Error('flow esperado');
    expect(overridden.nodes.at(-1)).toMatchObject({ id: 'doc', kind: 'action', label: 'Doc' });
  });

  it('refuses unknown shape ids and shapes from another diagram type', () => {
    expect(run(FLOW, 'add_node', { label: 'X', shape: 'no-existe' }).refused).toMatch(/no existe la forma "no-existe"/);
    expect(run(FLOW, 'add_node', { label: 'X', shape: 'c4-person' }).refused).toMatch(/es de diagramas architecture, no de flow/);
  });

  it('adds a free shape in flow, class and sequence documents', () => {
    const flow = changed(run(FLOW, 'add_node', { shape: 'rect', label: 'Nube de prueba', x: 12, y: 24, w: 140, h: 70 }));
    expect(getAt(flow, 'shapes.1')).toMatchObject({ kind: 'rect', x: 12, y: 24, width: 140, height: 70, text: 'Nube de prueba' });
    const cls = changed(run(CLASS, 'add_node', { shape: 'ellipse', label: 'Óvalo' }));
    expect((cls.shapes as JsonObject[])[0]).toMatchObject({ kind: 'ellipse', text: 'Óvalo' });
    expect(typeof (cls.shapes as JsonObject[])[0]?.x).toBe('number');
    const seq: JsonObject = { type: 'sequence', participants: [{ id: 'a' }, { id: 'b' }], steps: [{ from: 'a', to: 'b', text: 'hola' }] };
    const withShape = changed(run(seq, 'add_node', { shape: 'diamond', label: 'Decisión libre', x: 30, y: 40 }));
    expect((withShape.shapes as JsonObject[])[0]).toMatchObject({ kind: 'diamond', x: 30, y: 40, text: 'Decisión libre' });
    expect(run(seq, 'add_node', { label: 'Nodo normal' }).refused).toMatch(/^add_node: en los diagramas sequence no se agregan nodos/);
  });

  it('puts a free shape right of the content when no position is given and honours id and size', () => {
    const withContent: JsonObject = {
      type: 'flow',
      nodes: [],
      edges: [],
      shapes: [{ id: 'base', kind: 'rect', x: 0, y: 0, width: 100, height: 50 }],
    };
    const r = run(withContent, 'add_node', { shape: 'rect', id: 'nueva', label: 'Nueva', w: 80, h: 40 });
    const made = getAt(changed(r), 'shapes.1') as JsonObject;
    expect(made).toMatchObject({ id: 'nueva', kind: 'rect', width: 80, height: 40, text: 'Nueva' });
    expect(Number(made.x)).toBeGreaterThanOrEqual(100);
    expect(r.selection).toEqual({ kind: 'shape', ids: ['nueva'] });
  });

  it('accepts w and h overrides for nodes', () => {
    const doc = changed(run(FLOW, 'add_node', { label: 'Grande', shape: 'flow-terminator', w: 190, h: 90 }));
    expect(getAt(doc, 'nodes.2')).toMatchObject({ id: 'grande', kind: 'terminator', w: 190, h: 90 });
  });

  it('sets box3d and variant on architecture nodes', () => {
    const r = run(ARCH, 'add_node', { label: 'Externo', variant: 'ext', box3d: true });
    const made = getAt(changed(r), 'nodes.1') as JsonObject;
    expect(made).toMatchObject({ id: 'externo', title: 'Externo', variant: 'ext', box3d: true });
    const withCatalog = parseDiagram(changed(run(ARCH, 'add_node', { label: 'Propio', shape: 'c4-person', variant: 'prop', box3d: false })));
    if (withCatalog.type !== 'architecture') throw new Error('architecture esperado');
    expect(withCatalog.nodes.at(-1)).toMatchObject({ id: 'propio', title: 'Propio', kind: 'person', variant: 'prop', box3d: false });
  });

  it('refuses a node kind that does not belong to the diagram and lists the valid ones', () => {
    const arch = run(ARCH, 'add_node', { label: '1', kind: '' });
    expect(arch.refused).toMatch(/^add_node: /);
    expect(arch.refused).toContain('box');
    expect(arch.refused).toContain('person');
    const flow = run(FLOW, 'add_node', { label: 'X', kind: 'box' });
    expect(flow.refused).toContain('action');
    expect(flow.refused).toContain('terminator');
    const free = run(FLOW, 'add_node', { shape: 'rect', kind: 'action' });
    expect(free.refused).toContain('rect');
  });

  it('refuses box3d and variant outside architecture and on free shapes', () => {
    expect(run(FLOW, 'add_node', { label: 'X', variant: 'ext' }).refused).toMatch(/box3d y variant solo aplican a nodos de architecture/);
    expect(run(FLOW, 'add_node', { label: 'X', box3d: true }).refused).toMatch(/box3d y variant solo aplican a nodos de architecture/);
    expect(run(ARCH, 'add_node', { shape: 'rect', label: 'Forma', variant: 'dark' }).refused).toMatch(/formas libres/);
  });
});

describe('delete', () => {
  it('a node takes its edges, lane entry and position; comments on it stay where they were', () => {
    const doc = changed(run({ ...FLOW, positions: { a: { x: 1, y: 2 } } }, 'delete', { ids: ['a'] }));
    expect(doc.nodes).toEqual([{ id: 'b', label: 'Validar', kind: 'decision' }]);
    expect(doc.edges).toEqual([]);
    expect(getAt(doc, 'lanes.0.nodes')).toEqual(['b']);
    expect(doc.positions).toBeUndefined();
    expect(getAt(doc, 'comments.0')).toEqual({ id: 'q', x: 0, y: 0, by: 'Ana', text: '¿Pull o push?' });
  });

  it('a zone hands its nodes to the parent: no dangling edges', () => {
    const doc = changed(run(ARCH, 'delete', { ids: ['gcp'] }));
    const spec = parseDiagram(doc);
    if (spec.type !== 'architecture') throw new Error('architecture esperado');
    expect(spec.nodes.map((n) => n.id)).toEqual(['user', 'api', 'db']);
    expect(spec.zones).toEqual([]);
    expect(spec.edges).toHaveLength(2);
    expect(getAt(doc, 'comments.0.on')).toBeUndefined();
  });

  it('a lane hands its members to the first remaining lane', () => {
    const doc = changed(run({ ...FLOW, lanes: [{ id: 'l1', nodes: ['a'] }, { id: 'l2', nodes: ['b'] }] }, 'delete', { ids: ['l2'] }));
    expect(doc.lanes).toEqual([{ id: 'l1', nodes: ['a', 'b'] }]);
    expect(doc.nodes).toHaveLength(2);
  });

  it('deletes connections by from->to or path, shapes and comments in one step', () => {
    const doc = changed(run(FLOW, 'delete', { ids: ['a->b', 'flecha', 'q'] }));
    expect(doc.edges).toEqual([]);
    expect(doc.shapes).toBeUndefined();
    expect(doc.comments).toBeUndefined();
    expect(changed(run(ARCH, 'delete', { ids: ['edges.0', 'edges.1'] })).edges).toEqual([]);
  });

  it('deletes elements of other diagram types with their references and refuses the root', () => {
    const seq: JsonObject = { type: 'sequence', participants: [{ id: 'x' }, { id: 'y' }], steps: [{ from: 'x', to: 'y', text: 'hola' }] };
    const doc = changed(run(seq, 'delete', { ids: ['y'] }));
    expect(doc.participants).toEqual([{ id: 'x' }]);
    expect(doc.steps).toEqual([]);
    expect(run(FLOW, 'delete', { ids: ['.'] }).refused).toMatch(/raíz/);
    expect(run(FLOW, 'delete', { ids: ['nada'] }).refused).toBe('No existe el elemento "nada".');
  });
});

describe('rename', () => {
  const doc: JsonObject = {
    ...FLOW,
    positions: { a: { x: 1, y: 2, locked: true } },
    animate: { steps: [{ ids: ['a'] }, { ids: ['b'], edges: [{ from: 'a', to: 'b' }] }] },
  };

  it('moves edges, lanes, positions, comments and animation steps to the new id', () => {
    const r = run(doc, 'rename', { id: 'a', to: 'inicio' });
    const next = changed(r);
    expect(getAt(next, 'nodes.0.id')).toBe('inicio');
    expect(next.edges).toEqual([{ from: 'inicio', to: 'b', label: 'json' }]);
    expect(getAt(next, 'lanes.0.nodes')).toEqual(['inicio', 'b']);
    expect(next.positions).toEqual({ inicio: { x: 1, y: 2, locked: true } });
    expect(getAt(next, 'comments.0.on')).toBe('inicio');
    expect(next.animate).toEqual({ steps: [{ ids: ['inicio'] }, { ids: ['b'], edges: [{ from: 'inicio', to: 'b' }] }] });
    expect(r.selection).toEqual({ kind: 'node', ids: ['inicio'] });
  });

  it('refuses taken and invalid ids with the editor texts, and other elements', () => {
    expect(run(doc, 'rename', { id: 'a', to: 'b' }).refused).toBe('Ya existe «b».');
    expect(run(doc, 'rename', { id: 'a', to: 'con espacio' }).refused).toBe('Solo letras, números, _ . -');
    expect(run(doc, 'rename', { id: 'flecha', to: 'f' }).refused).toMatch(/no se renombra/);
    expect(run(doc, 'rename', { id: 'a', to: 'a' }).doc).toBeUndefined();
  });

  it('renames zones and lanes', () => {
    expect(getAt(changed(run(ARCH, 'rename', { id: 'gcp', to: 'nube' })), 'zones.0.id')).toBe('nube');
    expect(getAt(changed(run(FLOW, 'rename', { id: 'core', to: 'nucleo' })), 'lanes.0.id')).toBe('nucleo');
  });
});

describe('duplicate and paste', () => {
  const boxes: Record<string, Box> = { a: { x: 0, y: 0, w: 160, h: 56 }, b: { x: 240, y: 0, w: 160, h: 56 } };
  const ctx: CommandCtx = { ...CTX, boxes };

  it('duplicate copies the nodes beside the originals with the edges between them', () => {
    const r = run(FLOW, 'duplicate', { ids: ['a', 'b'] }, ctx);
    const doc = changed(r);
    expect(r.touched).toEqual(['a-2', 'b-2']);
    expect(doc.edges).toEqual([
      { from: 'a', to: 'b', label: 'json' },
      { from: 'a-2', to: 'b-2', label: 'json' },
    ]);
    expect(getAt(doc, 'lanes.0.nodes')).toEqual(['a', 'b', 'a-2', 'b-2']);
    const pos = getAt(doc, 'positions');
    expect(pos).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 240, y: 0 } });
    expect(r.selection).toEqual({ kind: 'node', ids: ['a-2', 'b-2'] });
  });

  it('duplicate keeps the connections that go to a row of a box', () => {
    const doc: JsonObject = { type: 'architecture', format: 3, nodes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B', endpoints: [{ id: 'crear', method: 'POST', path: '/x' }] }], edges: [{ from: 'a', to: 'b.crear' }] };
    expect(changed(run(doc, 'duplicate', { ids: ['a', 'b'] }, ctx)).edges).toEqual([{ from: 'a', to: 'b.crear' }, { from: 'a-2', to: 'b-2.crear' }]);
  });

  it('duplicate of a single node copies no edge and duplicates free shapes', () => {
    const doc = changed(run(FLOW, 'duplicate', { ids: ['a', 'flecha'] }, ctx));
    expect(doc.edges).toHaveLength(1);
    expect(doc.shapes).toHaveLength(2);
    const kept = changed(run({ ...FLOW, shapes: [{ id: 'r', kind: 'rect', x: 0, y: 100 }] }, 'duplicate', { ids: ['a', 'r'] }, ctx));
    const copy = getAt(kept, 'positions.a-2');
    expect(getAt(kept, 'shapes.1')).toMatchObject(isObject(copy) ? { x: copy.x, y: Number(copy.y) + 100 } : {});
    expect(run(FLOW, 'duplicate', { ids: ['a->b'] }, ctx).refused).toMatch(/no se duplica/);
  });

  it('paste inserts the clipboard of the editor with new ids and internal edges', () => {
    const clip = copyPayload(FLOW, ['a', 'b'], boxes);
    if (!clip) throw new Error('clip esperado');
    const r = run(FLOW, 'paste', { clip: serializeClip(clip), x: 400, y: 200, into: 'core' }, ctx);
    const doc = changed(r);
    expect(r.touched).toEqual(['a-2', 'b-2']);
    expect(doc.edges).toHaveLength(2);
    expect(getAt(doc, 'positions.a-2')).toEqual({ x: 400, y: 200 });
    expect(run(ARCH, 'paste', { clip: serializeClip(clip), x: 0, y: 0 }, ctx).refused).toBe('No se puede pegar aquí: los nodos copiados son de otro tipo de diagrama.');
    expect(run(FLOW, 'paste', { clip: 'hola', x: 0, y: 0 }, ctx).refused).toMatch(/portapapeles/);
  });
});

describe('style', () => {
  it('sets node paint, edge style and free shape colour, and null clears', () => {
    const doc = changed(run({ ...FLOW, edges: [{ from: 'a', to: 'b', route: 'curved' }] }, 'style', { ids: ['a', 'a->b', 'flecha'], fill: '#fde68a', line: 'dashed', color: 'red', route: null }));
    expect(getAt(doc, 'nodes.0')).toEqual({ id: 'a', label: 'Recibir', fill: '#fde68a', line: 'dashed' });
    expect(getAt(doc, 'edges.0')).toEqual({ from: 'a', to: 'b', line: 'dashed', color: 'red' });
    expect(getAt(doc, 'shapes.0')).toMatchObject({ color: 'red', fill: true });
    const spec = parseDiagram(doc);
    if (spec.type !== 'flow') throw new Error('flow esperado');
    expect(spec.edges[0]).toMatchObject({ line: 'dashed', color: 'red' });
  });

  it('sets colours and text style on er entities and free shapes', () => {
    const doc = changed(run({ ...ER, entities: [{ id: 'users', valign: 'top' }] }, 'style', { ids: ['users'], fill: '#fde68a', textColor: 'red', font: 'mono', fontSize: 14, align: 'center', valign: null }));
    expect(getAt(doc, 'entities.0')).toEqual({ id: 'users', fill: '#fde68a', textColor: 'red', font: 'mono', fontSize: 14, align: 'center' });
    expect(getAt(changed(run(FLOW, 'style', { ids: ['flecha'], textColor: 'blue' })), 'shapes.0.textColor')).toBe('blue');
  });

  it('sets and clears z on nodes and free shapes', () => {
    expect(getAt(changed(run(ER, 'style', { ids: ['users'], z: 5 })), 'entities.0.z')).toBe(5);
    const shaped: JsonObject = { ...FLOW, shapes: [{ id: 'flecha', kind: 'arrow', x: 0, y: 0, x2: 1, y2: 1, z: 3 }] };
    expect(getAt(changed(run(shaped, 'style', { ids: ['flecha'], z: null })), 'shapes.0.z')).toBeUndefined();
  });

  it('says which fields do not apply and validates the values', () => {
    expect(run(ER, 'style', { ids: ['users'], route: 'curved' }).refused).toMatch(/route no aplica a users \(er\)/);
    expect(run(FLOW, 'style', { ids: ['a'] }).refused).toMatch(/faltan campos/);
    expect(run(FLOW, 'style', { ids: ['a'], fill: 'rojo' }).refused).toMatch(/^style: fill: no existe el color "rojo"/);
  });

  it('sets shadow on boxes and movement on connections, each only where it applies, and null clears', () => {
    const flow: JsonObject = { ...FLOW, edges: [{ from: 'a', to: 'b' }], shapes: [{ id: 'r', kind: 'rect', x: 0, y: 0 }, { id: 'f', kind: 'arrow', x: 0, y: 0, x2: 9, y2: 9 }] };
    const styled = changed(run(flow, 'style', { ids: ['a', 'a->b', 'r', 'f'], shadow: 'deep', motion: 'dot', speed: 'slow' }));
    expect(getAt(styled, 'nodes.0')).toMatchObject({ shadow: 'deep' });
    expect(getAt(styled, 'edges.0')).toEqual({ from: 'a', to: 'b', motion: 'dot', speed: 'slow' });
    expect(getAt(styled, 'shapes')).toEqual([
      { id: 'r', kind: 'rect', x: 0, y: 0, shadow: 'deep' },
      { id: 'f', kind: 'arrow', x: 0, y: 0, x2: 9, y2: 9, motion: 'dot', speed: 'slow' },
    ]);
    const cleared = changed(run(styled, 'style', { ids: ['a', 'a->b'], shadow: null, motion: null, speed: null }));
    expect(getAt(cleared, 'nodes.0.shadow')).toBeUndefined();
    expect(getAt(cleared, 'edges.0')).toEqual({ from: 'a', to: 'b' });
    expect(run(flow, 'style', { ids: ['f'], shadow: 'soft' }).refused).toMatch(/shadow no aplica a f/);
    expect(run(flow, 'style', { ids: ['a', 'r'], motion: 'dot' }).refused).toMatch(/dashes, dot y glow son de las conexiones/);
    for (const doc of [ER, CLASS]) {
      const key = doc === ER ? 'entities' : 'classes';
      const id = String(getAt(doc, `${key}.0.id`));
      const linked: JsonObject = { ...doc, relations: [{ from: id, to: id }] };
      const out = changed(run(linked, 'style', { ids: [id, 'relations.0'], shadow: 'none', motion: 'glow', speed: 'fast' }));
      expect(getAt(out, `${key}.0.shadow`)).toBe('none');
      expect(getAt(out, 'relations.0')).toEqual({ from: id, to: id, motion: 'glow', speed: 'fast' });
    }
  });

  it('styles free shapes with radius, line, weight, start, end, direction and fixed, and null clears', () => {
    const shaped: JsonObject = { ...FLOW, shapes: [{ id: 'r1', kind: 'rect', x: 0, y: 0, width: 100, height: 60 }] };
    const styled = changed(
      run(shaped, 'style', {
        ids: ['r1'],
        radius: 14,
        line: 'dashed',
        weight: 'thick',
        start: 'circle',
        end: 'open',
        direction: 'down',
        fixed: true,
      }),
    );
    expect(getAt(styled, 'shapes.0')).toMatchObject({
      radius: 14,
      line: 'dashed',
      weight: 'thick',
      start: 'circle',
      end: 'open',
      direction: 'down',
      fixed: true,
    });
    const cleared = changed(run(styled, 'style', { ids: ['r1'], radius: null, fixed: null, end: null }));
    expect(getAt(cleared, 'shapes.0')).not.toHaveProperty('radius');
    expect(getAt(cleared, 'shapes.0')).not.toHaveProperty('fixed');
    expect(getAt(cleared, 'shapes.0')).not.toHaveProperty('end');
  });

  it('styles generic edges and class relations with markers, ends and relation kinds', () => {
    const edge = changed(
      run({ ...FLOW, edges: [{ from: 'a', to: 'b' }] }, 'style', {
        ids: ['a->b'],
        start: 'circle',
        end: 'open',
        line: 'dotted',
        fromCard: '1',
        toCard: '*',
        fromRole: 'origen',
        toRole: 'destino',
      }),
    );
    expect(getAt(edge, 'edges.0')).toMatchObject({
      start: 'circle',
      end: 'open',
      line: 'dotted',
      fromCard: '1',
      toCard: '*',
      fromRole: 'origen',
      toRole: 'destino',
    });
    const cls = changed(
      run({ ...CLASS, relations: [{ from: 'Order', to: 'Order' }] }, 'style', {
        ids: ['relations.0'],
        relation: 'usage',
        fromRole: 'cliente',
        toRole: 'servicio',
      }),
    );
    expect(getAt(cls, 'relations.0')).toMatchObject({ kind: 'usage', fromRole: 'cliente', toRole: 'servicio' });
    expect(run(FLOW, 'style', { ids: ['a->b'], preset: 'no-existe' }).refused).toMatch(/no existe el preset/);
  });
});

describe('add_node icon shape', () => {
  const ICONS: IconCatalog = {
    libs: () => [],
    has: (name) => name === 'aws4:lambda',
    search: () => [],
  };
  const ICON_CTX: CommandCtx = { ...CTX, icons: ICONS };

  it('creates a free icon shape with default size, icon field and label', () => {
    const doc = changed(run(FLOW, 'add_node', { shape: 'icon', icon: 'aws4:lambda', label: 'Lambda', x: 12, y: 24 }, ICON_CTX));
    expect(getAt(doc, 'shapes.1')).toMatchObject({
      kind: 'icon',
      x: 12,
      y: 24,
      width: 64,
      height: 64,
      icon: 'aws4:lambda',
      text: 'Lambda',
    });
    const seq = changed(run({ type: 'sequence', title: 'S', participants: [], steps: [] }, 'add_node', { shape: 'icon', icon: 'db', label: 'Base' }));
    expect(getAt(seq, 'shapes.0')).toMatchObject({ kind: 'icon', icon: 'db', width: 64, height: 64 });
  });

  it('refuses a missing icon and unknown library names with the exact messages', () => {
    expect(run(FLOW, 'add_node', { shape: 'icon', label: 'Sin icono' }, ICON_CTX).refused).toBe('add_node: falta icon, el nombre de un ícono, como db.');
    expect(run(FLOW, 'add_node', { shape: 'icon', icon: 'aws4:nope', label: 'Malo' }, ICON_CTX).refused).toMatch(/^add_node: ícono desconocido: "aws4:nope"/);
    expect(run(FLOW, 'add_node', { shape: 'icon', icon: 'aws4:Bad Key', label: 'Malo' }, ICON_CTX).refused).toMatch(/^add_node: ícono desconocido: "aws4:Bad Key"/);
    expect(run(FLOW, 'add_node', { shape: 'icon', icon: 'aws4:lambda', label: 'Ok' }, CTX).refused).toBeUndefined();
  });
});

describe('one batch', () => {
  it('folds several commands into one document', () => {
    const calls: CommandCall[] = [
      { name: 'add_node', args: { label: 'Nuevo', from: 'b' } },
      { name: 'rename', args: { id: 'nuevo', to: 'fin' } },
      { name: 'style', args: { ids: ['fin'], status: 'prop' } },
    ];
    const r = runCommands(FLOW, calls, CTX);
    expect(r.refused).toBeUndefined();
    expect(getAt(r.doc ?? {}, 'nodes.2')).toEqual({ id: 'fin', label: 'Nuevo', status: 'prop' });
    expect(r.touched).toEqual(['nuevo', 'fin']);
    expect(r.summary).toBe('agrega nuevo; renombra nuevo → fin; estilo de fin');
  });
});

describe('delete in a diagram made of parts', () => {
  const task = (id: string): JsonObject => ({ id, name: id, start: '2026-01-05', end: '2026-01-07' });
  const PLAN: JsonObject = { type: 'gantt', sections: [{ title: 'Uno', tasks: [task('a')] }, { title: 'Dos', tasks: [task('b'), task('c')] }] };

  it('the last task of a section leaves a diagram that draws', () => {
    const { doc } = run(PLAN, 'delete', { ids: ['a'] });
    expect(doc).toBeDefined();
    expect(() => parseDiagram(doc)).not.toThrow();
    expect(JSON.stringify(doc)).not.toContain('"id":"a"');
  });
});
