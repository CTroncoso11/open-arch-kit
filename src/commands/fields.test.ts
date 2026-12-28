import { describe, expect, it } from 'vitest';
import { getAt, type Box, type IconCatalog, type JsonObject } from '../model/index.js';
import { readDiagram } from 'oak-format/engine/read-diagram.js';
import { runCommand, type CommandCall } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-18T10:00:00.000Z', author: { name: 'Agente', agent: true } };
const ICONS: IconCatalog = {
  libs: () => [],
  has: (name) => name === 'aws4:lambda',
  search: () => [],
};
const ICON_CTX: CommandCtx = { ...CTX, icons: ICONS };

const FLOW: JsonObject = {
  type: 'flow',
  nodes: [
    { id: 'a', label: 'Recibir' },
    { id: 'b', label: 'Validar', kind: 'decision' },
  ],
  edges: [{ from: 'a', to: 'b', label: 'json' }],
  lanes: [{ id: 'core', title: 'Core', nodes: ['a', 'b'] }],
  shapes: [
    { id: 'nota', kind: 'rect', x: 0, y: 0, width: 120, height: 60, text: 'Hola' },
    { id: 'tabla', kind: 'table', x: 0, y: 0, rows: [['A']] },
    { id: 'lista', kind: 'list', x: 0, y: 0 },
  ],
};

const ARCH: JsonObject = {
  type: 'architecture',
  nodes: [{ id: 'user', title: 'Usuario', tech: 'user' }],
  zones: [{ id: 'gcp', title: 'GCP', kind: 'gcp', nodes: [{ id: 'api', title: 'Core API', tech: 'gcp.cloudrun' }, { id: 'db', tech: 'gcp.cloudsql' }] }],
  edges: [
    { from: 'user', to: 'api', label: 'HTTPS' },
    { from: 'api', to: 'db', label: 'SQL' },
  ],
  comments: [{ id: 'q', x: 0, y: 0, on: 'user', by: 'Ana', text: 'nota' }],
};

const ER: JsonObject = {
  type: 'er',
  entities: [
    { id: 'users', label: 'Users', columns: [{ name: 'id', key: 'pk' }] },
    { id: 'orders', label: 'Orders', columns: [] },
  ],
  relations: [{ from: 'users', to: 'orders', fromCard: 'one', toCard: 'zero-many' }],
};

const CLASS: JsonObject = {
  type: 'class',
  classes: [
    { id: 'Order', label: 'Order' },
    { id: 'Item', label: 'Item' },
  ],
  relations: [{ from: 'Order', to: 'Item' }],
  namespaces: [{ id: 'ventas', title: 'Ventas', classes: ['Order', 'Item'] }],
};

const STATE: JsonObject = {
  type: 'state',
  states: [
    { id: 'idle', label: 'Inactivo' },
    { id: 'run', label: 'Corriendo', note: 'nota', states: [{ id: 'fetch', label: 'Leer' }] },
  ],
  transitions: [{ from: 'idle', to: 'run' }],
};

const MINDMAP: JsonObject = { type: 'mindmap', root: { label: 'Centro', children: [{ label: 'Idea' }] } };

const PAGES: JsonObject = {
  type: 'pages',
  pages: [
    { id: 'p1', name: 'Uno', diagram: FLOW },
    { id: 'p2', name: 'Dos', diagram: ARCH },
  ],
};

const run = (doc: JsonObject, name: string, args: unknown, ctx: CommandCtx = CTX, page?: string): CommandResult => {
  const call: CommandCall = { name, args, ...(page === undefined ? {} : { page }) };
  return runCommand(doc, call, ctx);
};

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

describe('set_text', () => {
  it('changes the label of a node, zone, lane, edge and free shape', () => {
    const flow = changed(run(FLOW, 'set_text', { id: 'a', text: 'Recibir pago' }));
    expect(getAt(flow, 'nodes.0.label')).toBe('Recibir pago');
    expect(getAt(flow, 'lanes.0.title')).toBe('Core');
    expect(getAt(changed(run(FLOW, 'set_text', { id: 'core', text: 'Núcleo' })), 'lanes.0.title')).toBe('Núcleo');
    expect(getAt(changed(run(FLOW, 'set_text', { id: 'a->b', text: 'válido' })), 'edges.0.label')).toBe('válido');
    const arch = changed(run(ARCH, 'set_text', { id: 'gcp', text: 'Google Cloud' }));
    expect(getAt(arch, 'zones.0.title')).toBe('Google Cloud');
    const shaped = changed(run(FLOW, 'set_text', { id: 'nota', text: 'Nuevo texto' }));
    expect(getAt(shaped, 'shapes.0.text')).toBe('Nuevo texto');
    const cleared = changed(run(FLOW, 'set_text', { id: 'nota', text: '' }));
    expect(getAt(cleared, 'shapes.0.text')).toBeUndefined();
  });

  it('removes an empty label and folds line breaks only where the element allows them', () => {
    const erased = changed(run(FLOW, 'set_text', { id: 'b', text: '' }));
    expect(getAt(erased, 'nodes.1.label')).toBeUndefined();
    const multi = changed(run(FLOW, 'set_text', { id: 'a', text: 'Uno\ndos' }));
    expect(getAt(multi, 'nodes.0.label')).toBe('Uno\ndos');
    const zone = changed(run(ARCH, 'set_text', { id: 'gcp', text: 'Google\nCloud' }));
    expect(getAt(zone, 'zones.0.title')).toBe('Google Cloud');
    const edge = changed(run(FLOW, 'set_text', { id: 'a->b', text: 'con\nsalto' }));
    expect(getAt(edge, 'edges.0.label')).toBe('con\nsalto');
  });

  it('follows the text with a new id on a node, taking edges, positions and comments', () => {
    const doc: JsonObject = { ...FLOW, positions: { a: { x: 1, y: 2 } }, comments: [{ id: 'c', x: 0, y: 0, on: 'a', text: 'ey' }] };
    const r = run(doc, 'set_text', { id: 'a', text: 'Recibir pago', followId: true });
    const next = changed(r);
    expect(getAt(next, 'nodes.0.id')).toBe('recibir-pago');
    expect(getAt(next, 'edges.0.from')).toBe('recibir-pago');
    expect(getAt(next, 'lanes.0.nodes.0')).toBe('recibir-pago');
    expect(getAt(next, 'positions.recibir-pago')).toEqual({ x: 1, y: 2 });
    expect(getAt(next, 'comments.0.on')).toBe('recibir-pago');
    expect(r.selection).toEqual({ kind: 'node', ids: ['recibir-pago'] });
    expect(r.touched).toEqual(['recibir-pago']);
    expect(getAt(next, 'nodes.0.label')).toBe('Recibir pago');
  });

  it('writes the note of an attached state note through its owner', () => {
    const r = run(STATE, 'set_text', { id: 'run__note', text: 'nueva nota' });
    const next = changed(r);
    expect(getAt(next, 'states.1.note')).toBe('nueva nota');
    expect(getAt(next, 'states.1.label')).toBe('Corriendo');
  });

  it('changes the text of a mind map node by path', () => {
    const r = run(MINDMAP, 'set_text', { id: 'root.children.0', text: 'Nueva idea' });
    const next = changed(r);
    expect(getAt(next, 'root.children.0.label')).toBe('Nueva idea');
    expect(r.selection).toEqual({ kind: 'node', ids: ['root.children.0'] });
  });

  it('returns a no-change result when the text stays the same', () => {
    const r = run(FLOW, 'set_text', { id: 'a', text: 'Recibir' });
    expect(r.refused).toBeUndefined();
    expect(r.doc).toBeUndefined();
    expect(r.touched).toEqual([]);
    expect(r.summary).toMatch(/^Sin cambios: /);
  });

  it('refuses the root and comments naming the right command', () => {
    expect(run(FLOW, 'set_text', { id: '.', text: 'x' }).instead).toEqual(['diagram_settings']);
    const comment: JsonObject = { ...FLOW, comments: [{ id: 'q', x: 0, y: 0, text: 'hola' }] };
    expect(run(comment, 'set_text', { id: 'q', text: 'x' }).instead).toContain('reply_comment');
  });

  it('edits the requested page of a pages document', () => {
    const next = changed(run(PAGES, 'set_text', { id: 'a', text: 'Solo p1' }, CTX, 'p1'));
    expect(getAt(next, 'pages.0.diagram.nodes.0.label')).toBe('Solo p1');
    expect(getAt(next, 'pages.1.diagram.nodes.0.title')).toBe('Usuario');
  });
});

describe('set_fields', () => {
  it('gives a template to a box, and only one that the file has', () => {
    const doc: JsonObject = { ...FLOW, format: 4, templates: { service: { sub: 'x' } } };
    const made = changed(run(doc, 'set_fields', { ids: ['a'], fields: { as: 'service' } }));
    expect(getAt(made, 'nodes.0')).toEqual({ id: 'a', label: 'Recibir', as: 'service' });
    expect(getAt(changed(run(made, 'set_fields', { ids: ['a'], fields: { as: null } })), 'nodes.0')).toEqual({ id: 'a', label: 'Recibir' });
    expect(run(doc, 'set_fields', { ids: ['a'], fields: { as: 'zz' } }).refused).toContain('zz');
    expect(run(doc, 'set_fields', { ids: ['nota'], fields: { as: 'service' } }).refused).toContain('caja');
  });

  it('writes content fields for every element role', () => {
    const arch = changed(
      run(ARCH, 'set_fields', {
        ids: ['api'],
        fields: { kind: 'component', tech: 'redis', icon: 'aws4:lambda', stereotype: 'API', lines: ['uno', 'dos'], width: 220, variant: 'dark', box3d: true },
      }, ICON_CTX),
    );
    expect(getAt(arch, 'zones.0.nodes.0')).toMatchObject({
      kind: 'component',
      tech: 'redis',
      icon: 'aws4:lambda',
      stereotype: 'API',
      lines: ['uno', 'dos'],
      width: 220,
      variant: 'dark',
      box3d: true,
    });
    expect(getAt(arch, 'zones.0.nodes.0.icon')).toBe('aws4:lambda');
    const flow = changed(run(FLOW, 'set_fields', { ids: ['a'], fields: { sub: 'Entrada', kind: 'start', tech: 'redis', icon: 'db' } }));
    expect(getAt(flow, 'nodes.0')).toMatchObject({ sub: 'Entrada', kind: 'start', tech: 'redis', icon: 'db' });
    const er = changed(run(ER, 'set_fields', { ids: ['users'], fields: { columns: [{ name: 'id', type: 'uuid', key: 'pk', nullable: false, note: 'clave' }] } }));
    expect(getAt(er, 'entities.0.columns.0')).toMatchObject({ name: 'id', type: 'uuid', key: 'pk', nullable: false, note: 'clave' });
    const cls = changed(run(CLASS, 'set_fields', { ids: ['Order'], fields: { kind: 'actor', stereotype: 'entidad', attributes: ['id: uuid'], methods: ['pagar()'] } }));
    expect(getAt(cls, 'classes.0')).toMatchObject({ kind: 'actor', stereotype: 'entidad', attributes: ['id: uuid'], methods: ['pagar()'] });
    const state = changed(run(STATE, 'set_fields', { ids: ['idle'], fields: { kind: 'start', entry: 'in', do: 'work', exit: 'out', note: 'nota' } }));
    expect(getAt(state, 'states.0')).toMatchObject({ kind: 'start', entry: 'in', do: 'work', exit: 'out', note: 'nota' });
    const zone = changed(run(ARCH, 'set_fields', { ids: ['gcp'], fields: { kind: 'store', note: 'zona nota' } }));
    expect(getAt(zone, 'zones.0')).toMatchObject({ kind: 'store', note: 'zona nota' });
    const edge = changed(run(FLOW, 'set_fields', { ids: ['a->b'], fields: { kind: 'async', fromCard: '1', toCard: 'n', fromRole: 'web', toRole: 'api' } }));
    expect(getAt(edge, 'edges.0')).toMatchObject({ kind: 'async', fromCard: '1', toCard: 'n', fromRole: 'web', toRole: 'api' });
    const erRel = changed(run(ER, 'set_fields', { ids: ['relations.0'], fields: { fromCard: 'zero-one', toCard: 'many', identifying: true } }));
    expect(getAt(erRel, 'relations.0')).toMatchObject({ fromCard: 'zero-one', toCard: 'many', identifying: true });
    const clsRel = changed(run(CLASS, 'set_fields', { ids: ['relations.0'], fields: { kind: 'usage', fromCard: '1', toCard: '*', fromRole: 'web', toRole: 'api' } }));
    expect(getAt(clsRel, 'relations.0')).toMatchObject({ kind: 'usage', fromCard: '1', toCard: '*', fromRole: 'web', toRole: 'api' });
    const trans = changed(run(STATE, 'set_fields', { ids: ['idle->run'], fields: { kind: 'ret', fromCard: '1', toCard: '2', fromRole: 'a', toRole: 'b' } }));
    expect(getAt(trans, 'transitions.0')).toMatchObject({ kind: 'ret', fromCard: '1', toCard: '2', fromRole: 'a', toRole: 'b' });
    const root = changed(run(FLOW, 'set_fields', { ids: ['.'], fields: { kicker: 'K', lead: 'L', direction: 'down', iconColor: 'brand', legend: false } }));
    expect(root).toMatchObject({ kicker: 'K', lead: 'L', direction: 'down', iconColor: 'brand', legend: false });
    const table = changed(run(FLOW, 'set_fields', { ids: ['tabla'], fields: { rows: [['A', 'B']], header: true } }));
    expect(getAt(table, 'shapes.1')).toMatchObject({ rows: [['A', 'B']], header: true });
    const list = changed(run(FLOW, 'set_fields', { ids: ['lista'], fields: { rows: [['uno']], header: true, listStyle: 'bullet' } }));
    expect(getAt(list, 'shapes.2')).toMatchObject({ rows: [['uno']], header: true, listStyle: 'bullet' });
    const iconShape = changed(run(FLOW, 'add_node', { shape: 'icon', icon: 'db', label: 'Icono' }));
    const iconId = String((iconShape.shapes as JsonObject[]).at(-1)?.id);
    const iconSet = changed(run(iconShape, 'set_fields', { ids: [iconId], fields: { icon: 'aws4:lambda' } }, ICON_CTX));
    expect(getAt(iconSet, `shapes.${(iconSet.shapes as JsonObject[]).length - 1}.icon`)).toBe('aws4:lambda');
  });

  it('removes fields with null', () => {
    const doc: JsonObject = { ...ARCH, nodes: [{ id: 'user', title: 'Usuario', lines: ['a'], variant: 'dark', box3d: true }] };
    const next = changed(run(doc, 'set_fields', { ids: ['user'], fields: { lines: null, variant: null, box3d: null } }));
    expect(getAt(next, 'nodes.0')).toEqual({ id: 'user', title: 'Usuario' });
    const flow = changed(run({ ...FLOW, nodes: [{ id: 'a', label: 'A', sub: 'sub' }] }, 'set_fields', { ids: ['a'], fields: { sub: null } }));
    expect(getAt(flow, 'nodes.0')).toEqual({ id: 'a', label: 'A' });
  });

  it('refuses unknown keys listing the allowed ones and redirects keys of other commands', () => {
    expect(run(FLOW, 'set_fields', { ids: ['a'], fields: { foo: 1 } }).refused).toMatch(/campo desconocido "foo".*campos permitidos: .*kind/);
    expect(run(FLOW, 'set_fields', { ids: ['a'], fields: { id: 'b' } })).toMatchObject({ refused: 'set_fields: "id" no se escribe aquí: renombra el elemento.', instead: ['rename'] });
    expect(run(FLOW, 'set_fields', { ids: ['a'], fields: { label: 'X' } }).instead).toEqual(['set_text']);
    expect(run(ARCH, 'set_fields', { ids: ['user'], fields: { title: 'X' } }).instead).toContain('set_text');
    expect(run(ARCH, 'set_fields', { ids: ['user'], fields: { fill: '#ffffff' } }).instead).toEqual(['style']);
    expect(run(FLOW, 'set_fields', { ids: ['a->b'], fields: { status: 'prop' } }).instead).toEqual(['style']);
    expect(run(FLOW, 'set_fields', { ids: ['a->b'], fields: { from: 'b' } }).instead).toEqual(['reconnect_edge {end: from, node}']);
    expect(run(FLOW, 'set_fields', { ids: ['a'], fields: { x: 10 } }).instead).toEqual(['move']);
    expect(run(FLOW, 'set_fields', { ids: ['.'], fields: { title: 'X' } }).instead).toContain('diagram_settings');
    expect(run(FLOW, 'set_fields', { ids: ['lista'], fields: { direction: 'left' } }).instead).toEqual(['style']);
    expect(run(FLOW, 'set_fields', { ids: ['a'], fields: {} }).refused).toMatch(/al menos un campo/);
    expect(run(ER, 'set_fields', { ids: ['relations.0'], fields: { fromRole: 'x' } }).instead).toEqual(['style']);
  });

  it('validates values with the role schema and refuses with Spanish messages', () => {
    expect(run(ARCH, 'set_fields', { ids: ['user'], fields: { kind: 'nope' } }).refused).toMatch(/^set_fields: kind: valor no válido/);
    expect(run(ARCH, 'set_fields', { ids: ['user'], fields: { width: 0 } }).refused).toMatch(/^set_fields: width: /);
    expect(run(ARCH, 'set_fields', { ids: ['user'], fields: { box3d: 'sí' } }).refused).toMatch(/box3d: debe ser true o false/);
    expect(run(ARCH, 'set_fields', { ids: ['user'], fields: { tech: 'no existe' } }).refused).toMatch(/tecnología desconocida/);
    expect(run(FLOW, 'set_fields', { ids: ['a'], fields: { icon: 'aws4:nope' } }, ICON_CTX).refused).toMatch(/ícono desconocido/);
    expect(run(ER, 'set_fields', { ids: ['users'], fields: { columns: [{ type: 'uuid' }] } }).refused).toMatch(/columns/);
    expect(run(FLOW, 'set_fields', { ids: ['tabla'], fields: { listStyle: 'bullet' } }).refused).toMatch(/campo desconocido/);
    expect(run({ type: 'sequence', participants: [{ id: 'x' }], steps: [] }, 'set_fields', { ids: ['x'], fields: { label: null } }).instead).toContain('part_rename');
  });

  it('edits every id in one document and returns the ids as touched', () => {
    const r = run(FLOW, 'set_fields', { ids: ['a', 'b'], fields: { sub: 'compartido' } });
    const next = changed(r);
    expect(r.touched).toEqual(['a', 'b']);
    expect(getAt(next, 'nodes.0.sub')).toBe('compartido');
    expect(getAt(next, 'nodes.1.sub')).toBe('compartido');
  });

  it('returns a no-change result when the value stays the same', () => {
    const doc: JsonObject = { ...ARCH, nodes: [{ id: 'user', title: 'Usuario', width: 120 }] };
    const r = run(doc, 'set_fields', { ids: ['user'], fields: { width: 120 } });
    expect(r.refused).toBeUndefined();
    expect(r.doc).toBeUndefined();
    expect(r.touched).toEqual([]);
    expect(r.summary).toMatch(/^Sin cambios: /);
  });

  it('edits the requested page of a pages document', () => {
    const next = changed(run(PAGES, 'set_fields', { ids: ['api'], fields: { stereotype: 'servicio' } }, CTX, 'p2'));
    expect(getAt(next, 'pages.1.diagram.zones.0.nodes.0.stereotype')).toBe('servicio');
    expect(getAt(next, 'pages.0.diagram.nodes.0.label')).toBe('Recibir');
  });
});

describe('diagram_settings', () => {
  it('writes title, kicker, lead, direction, iconColor and legend', () => {
    const next = changed(
      run(FLOW, 'diagram_settings', { title: 'Pagos', kicker: 'Arquitectura', lead: 'Flujo de pago', direction: 'down', iconColor: 'brand', legend: false }),
    );
    expect(next).toMatchObject({ title: 'Pagos', kicker: 'Arquitectura', lead: 'Flujo de pago', direction: 'down', iconColor: 'brand', legend: false });
  });

  it('removes fields with null and returns a no-change result when nothing changes', () => {
    const doc: JsonObject = { ...FLOW, title: 'Pagos', kicker: 'K', legend: false };
    const next = changed(run(doc, 'diagram_settings', { kicker: null, legend: null }));
    expect(next.title).toBe('Pagos');
    expect(next.kicker).toBeUndefined();
    expect(next.legend).toBeUndefined();
    const same = run(doc, 'diagram_settings', { title: 'Pagos' });
    expect(same.doc).toBeUndefined();
    expect(same.touched).toEqual([]);
    expect(same.summary).toMatch(/^Sin cambios: /);
  });

  it('requires at least one field, refuses unknown keys and non-diagrams', () => {
    expect(run(FLOW, 'diagram_settings', {}).refused).toMatch(/al menos un ajuste/);
    expect(run(FLOW, 'diagram_settings', { titulo: 'X' }).refused).toMatch(/ajuste desconocido/);
    expect(run({ title: 'X' }, 'diagram_settings', { title: 'X' }).refused).toMatch(/no es un diagrama/);
  });

  it('is page-aware', () => {
    const next = changed(run(PAGES, 'diagram_settings', { title: 'Página uno' }, CTX, 'p1'));
    expect(getAt(next, 'pages.0.diagram.title')).toBe('Página uno');
    expect(getAt(next, 'pages.1.diagram.title')).toBeUndefined();
  });
});

describe('lock', () => {
  const BOXES: Record<string, Box> = {
    a: { x: 10, y: 20, w: 100, h: 40 },
    b: { x: 200, y: 30, w: 100, h: 40 },
  };
  const LOCK_CTX: CommandCtx = { ...CTX, boxes: BOXES };

  it('locks and unlocks nodes, pinning every box first', () => {
    const r = run(FLOW, 'lock', { ids: ['a'], locked: true }, LOCK_CTX);
    const next = changed(r);
    expect(next.positions).toEqual({ a: { x: 10, y: 20, locked: true }, b: { x: 200, y: 30 } });
    expect(r.touched).toEqual(['a']);
    expect(r.selection).toEqual({ kind: 'node', ids: ['a'] });
    const unlocked = changed(run(next, 'lock', { ids: ['a'], locked: false }, LOCK_CTX));
    expect(getAt(unlocked, 'positions.a')).toEqual({ x: 10, y: 20 });
  });

  it('refuses non-node targets', () => {
    expect(run(ARCH, 'lock', { ids: ['gcp'], locked: true }, LOCK_CTX).refused).toMatch(/no es un nodo/);
    expect(run(FLOW, 'lock', { ids: ['a->b'], locked: true }, LOCK_CTX).refused).toMatch(/no es un nodo/);
    expect(run(ARCH, 'lock', { ids: ['gcp'], locked: true }, LOCK_CTX).instead).toBeUndefined();
    expect(run(FLOW, 'lock', { ids: ['nada'], locked: true }, LOCK_CTX).refused).toMatch(/No existe/);
  });

  it('returns a no-change result when the lock already has that value', () => {
    const locked = changed(run(FLOW, 'lock', { ids: ['a'], locked: true }, LOCK_CTX));
    const again = run(locked, 'lock', { ids: ['a'], locked: true }, LOCK_CTX);
    expect(again.doc).toBeUndefined();
    expect(again.touched).toEqual([]);
    expect(again.summary).toMatch(/^Sin cambios: /);
  });

  it('is page-aware', () => {
    const next = changed(run(PAGES, 'lock', { ids: ['a'], locked: true }, LOCK_CTX, 'p1'));
    expect(getAt(next, 'pages.0.diagram.positions.a')).toEqual({ x: 10, y: 20, locked: true });
    expect(getAt(next, 'pages.1.diagram.positions')).toBeUndefined();
  });
});

describe('set_text on what cannot be without a text', () => {
  it.each<[string, JsonObject, string]>([
    ['a zone', ARCH, 'gcp'],
    ['a box without a technology', { ...ARCH, nodes: [{ id: 'user', title: 'Usuario' }] }, 'user'],
    ['a lane', FLOW, 'core'],
  ])('an empty text in %s leaves a diagram that draws', (_what, doc, id) => {
    const next = runCommand(doc, { name: 'set_text', args: { id, text: '' } }, CTX).doc;
    expect(next).toBeDefined();
    expect(() => readDiagram(next)).not.toThrow();
  });

  it('taking away the technology of a box that only said its name leaves that name as the title', () => {
    const next = runCommand(ARCH, { name: 'set_fields', args: { ids: ['db', 'api'], fields: { tech: null } } }, CTX).doc;
    expect(getAt(next ?? {}, 'zones.0.nodes')).toEqual([{ id: 'api', title: 'Core API' }, { id: 'db', title: 'Cloud SQL' }]);
    expect(() => readDiagram(next)).not.toThrow();
  });

  it('a lane can say the same as its id', () => {
    const next = runCommand(FLOW, { name: 'set_text', args: { id: 'core', text: 'core' } }, CTX).doc;
    expect(getAt(next ?? {}, 'lanes.0.title')).toBe('core');
  });

  it('writes the message of a commit, and refuses the actions that show no text', () => {
    const git: JsonObject = { type: 'gitgraph', actions: [{ do: 'commit', id: 'c1', message: 'Base' }, { do: 'branch', name: 'dev' }, { do: 'cherry-pick', id: 'c1' }] };
    expect(getAt(runCommand(git, { name: 'set_text', args: { id: 'c1', text: 'Inicio' } }, CTX).doc ?? {}, 'actions.0')).toEqual({ do: 'commit', id: 'c1', message: 'Inicio' });
    expect(runCommand(git, { name: 'set_text', args: { id: 'actions.1', text: 'x' } }, CTX).refused).toBeDefined();
  });
});
