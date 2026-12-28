import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../model/index.js';
import { settleFormat } from '../model/look/edit.js';
import { CTX, sound } from '../test-utils/commands.js';
import { bodyEditCommand, datasetEditCommand } from './data-edit.js';
import type { Command, CommandResult } from './types.js';

const run = (command: Command, doc: JsonObject, args: unknown, page?: string): CommandResult => {
  const r = command.execute(doc, args, page === undefined ? CTX : { ...CTX, page });
  return r.doc ? { ...r, doc: settleFormat(doc, r.doc) } : r;
};
const data = (doc: JsonObject, args: unknown, page?: string): CommandResult => run(datasetEditCommand, doc, args, page);
const body = (doc: JsonObject, args: unknown, page?: string): CommandResult => run(bodyEditCommand, doc, args, page);

const FILE: JsonObject = {
  type: 'architecture',
  format: 3,
  datasets: {
    pedidos: {
      columns: [{ name: 'id', type: 'number' }, { name: 'producto', type: 'text' }, { name: 'total', type: 'text' }],
      rows: [[1, 'A', '10'], [2, 'B', 'x']],
    },
  },
  bodies: { pedido: { format: 'json', text: '{"id":1}' } },
  packets: { p: { body: 'pedido' } },
  nodes: [{ id: 'api', title: 'API', table: 'pedidos', show: ['id', 'producto'] }, { id: 'db', title: 'DB' }],
  edges: [{ from: 'api', to: 'db', body: 'pedido' }],
  animate: {
    steps: [
      { actions: [{ do: 'insert', data: 'pedidos', row: [3, 'C', '1'] }] },
      { actions: [{ do: 'update', data: 'pedidos', key: 1, cells: { producto: 'Z' } }] },
    ],
  },
};
const set = (doc: JsonObject): { columns: { name: string }[]; rows: unknown[][] } => (doc.datasets as Record<string, { columns: { name: string }[]; rows: unknown[][] }>).pedidos!;
const actions = (doc: JsonObject): unknown => (doc.animate as JsonObject).steps;

describe('dataset_edit', () => {
  it('creates from text in a file without format and raises it', () => {
    const made = sound(data({ type: 'architecture', nodes: [], edges: [] }, { action: 'create', name: 'v', text: 'id,n\n1,a' }));
    expect(made.format).toBe(3);
    expect(made.datasets).toEqual({ v: { columns: [{ name: 'id', type: 'number' }, { name: 'n', type: 'text' }], rows: [[1, 'a']] } });
  });

  it('creates with names that every object has', () => {
    const made = sound(data(FILE, { action: 'create', name: 'constructor', columns: ['toString'], rows: [{ toString: 'a' }] }));
    expect(Object.keys(made.datasets as JsonObject)).toEqual(['pedidos', 'constructor']);
    expect(data(FILE, { action: 'create', name: '__proto__', columns: ['a'] }).refused).toBeDefined();
  });

  it('refuses repeated names, repeated keys and unreadable text', () => {
    expect(data(FILE, { action: 'create', name: 'pedidos', columns: ['a'] }).refused).toMatch(/ya existe/);
    expect(data(FILE, { action: 'row_add', name: 'pedidos', values: [1, 'x', 'y'] }).refused).toBeDefined();
    expect(data(FILE, { action: 'create', name: 'z', text: '[' }).refused).toMatch(/JSON/);
    expect(data(FILE, { action: 'row_add', name: 'pedidos', values: { nada: 1 } }).refused).toMatch(/nada/);
  });

  it('renames a dataset into the boxes and the actions', () => {
    const made = sound(data(FILE, { action: 'rename', name: 'pedidos', to: 'ventas' }));
    expect(Object.keys(made.datasets as JsonObject)).toEqual(['ventas']);
    expect((made.nodes as JsonObject[])[0]?.table).toBe('ventas');
    expect(JSON.stringify(made.animate)).not.toContain('pedidos');
    expect((FILE.nodes as JsonObject[])[0]?.table).toBe('pedidos');
  });

  it('follows column changes into show, cells and inserted rows', () => {
    const renamed = sound(data(FILE, { action: 'column_rename', name: 'pedidos', column: 'producto', to: 'cosa' }));
    expect((renamed.nodes as JsonObject[])[0]?.show).toEqual(['id', 'cosa']);
    expect(JSON.stringify(renamed.animate)).toContain('"cosa":"Z"');
    const moved = sound(data(FILE, { action: 'column_move', name: 'pedidos', column: 'total', to: 1 }));
    expect(JSON.stringify(actions(moved))).toContain('[3,"1","C"]');
    const added = sound(data(FILE, { action: 'column_add', name: 'pedidos', column: 'ok', type: 'bool', at: 1 }));
    expect(JSON.stringify(actions(added))).toContain('[3,null,"C","1"]');
    expect(set(added).rows[0]).toEqual([1, null, 'A', '10']);
  });

  it('says which rows do not fit a new type', () => {
    expect(data(FILE, { action: 'column_retype', name: 'pedidos', column: 'total', type: 'number' }).refused).toMatch(/1 \(x\)/);
    const fixed = sound(data(FILE, { action: 'set_cell', name: 'pedidos', key: 2, column: 'total', value: '5' }));
    const typed = sound(data(fixed, { action: 'column_retype', name: 'pedidos', column: 'total', type: 'number' }));
    expect(set(typed).rows.map((row) => row[2])).toEqual([10, 5]);
    expect(JSON.stringify(actions(typed))).toContain('[3,"C",1]');
  });

  it('refuses to delete what is used, and force takes the uses out', () => {
    expect(data(FILE, { action: 'column_delete', name: 'pedidos', column: 'producto' }).refused).toMatch(/api/);
    const column = sound(data(FILE, { action: 'column_delete', name: 'pedidos', column: 'producto', force: true }));
    expect((column.nodes as JsonObject[])[0]?.show).toEqual(['id']);
    expect((actions(column) as unknown[]).length).toBe(1);
    expect(data(FILE, { action: 'column_delete', name: 'pedidos', column: 'id' }).refused).toMatch(/clave/);
    expect(data(FILE, { action: 'delete', name: 'pedidos' }).refused).toMatch(/force/);
    const gone = sound(data(FILE, { action: 'delete', name: 'pedidos', force: true }));
    expect(gone.datasets).toBeUndefined();
    expect(gone.animate).toBeUndefined();
    expect((gone.nodes as JsonObject[])[0]).toEqual({ id: 'api', title: 'API' });
  });

  it('imports by replacing or appending', () => {
    const more = sound(data(FILE, { action: 'import', name: 'pedidos', mode: 'append', text: 'id;producto\n7;Q' }));
    expect(set(more).rows.at(-1)).toEqual([7, 'Q', null]);
    expect(data(FILE, { action: 'import', name: 'pedidos', mode: 'append', text: 'id,otra\n7,1' }).refused).toMatch(/otra/);
    expect(data(FILE, { action: 'import', name: 'pedidos', text: 'clave\n1' }).refused).toBeDefined();
  });
});

describe('body_edit', () => {
  it('saves a body that does not parse and says it', () => {
    const made = body(FILE, { action: 'create', name: 'roto', text: '{a' });
    expect(made.detail).toMatch(/no se lee como json/);
    expect((sound(made).bodies as JsonObject).roto).toEqual({ format: 'json', text: '{a' });
  });

  it('converts and refuses what cannot be converted', () => {
    expect((sound(body(FILE, { action: 'convert', name: 'pedido', format: 'yaml' })).bodies as JsonObject).pedido).toEqual({ format: 'yaml', text: 'id: 1' });
    const sql = sound(body(FILE, { action: 'set', name: 'pedido', format: 'sql', text: 'select 1' }));
    expect(body(sql, { action: 'convert', name: 'pedido', format: 'json' }).refused).toMatch(/sql/);
  });

  it('renames and deletes with the connections and the packets', () => {
    const made = sound(body(FILE, { action: 'rename', name: 'pedido', to: 'otro' }));
    expect((made.edges as JsonObject[])[0]?.body).toBe('otro');
    expect((made.packets as JsonObject).p).toEqual({ body: 'otro' });
    expect(body(FILE, { action: 'delete', name: 'pedido' }).refused).toMatch(/api -> db/);
    const gone = sound(body(FILE, { action: 'delete', name: 'pedido', force: true }));
    expect(gone.bodies).toBeUndefined();
    expect((gone.packets as JsonObject).p).toEqual({});
  });

  it('attaches and detaches', () => {
    const off = sound(body(FILE, { action: 'detach', connection: 'api->db' }));
    expect((off.edges as JsonObject[])[0]?.body).toBeUndefined();
    const on = sound(body(off, { action: 'attach', name: 'pedido', connection: 'edges.0' }));
    expect((on.edges as JsonObject[])[0]?.body).toBe('pedido');
    expect(body(off, { action: 'attach', name: 'no', connection: 'api->db' }).refused).toMatch(/no existe el cuerpo/);
    expect(body(off, { action: 'attach', name: 'pedido', message: 'api->db' }).refused).toMatch(/sequence/);
    expect(body(off, { action: 'attach', name: 'pedido' }).refused).toMatch(/uno solo/);
  });

  it('keeps the definitions of a page in its page', () => {
    const file: JsonObject = { type: 'pages', format: 3, pages: [{ id: 'uno', name: 'Uno', diagram: { type: 'architecture', nodes: [], edges: [] } }] };
    const made = sound(body(file, { action: 'create', name: 'b', text: '{}' }, 'uno'));
    expect(made.bodies).toBeUndefined();
    expect(JSON.stringify((made.pages as JsonObject[])[0])).toContain('"bodies"');
  });
});

/* Without the actions, whose `insert` takes a key of its own. */
const PLAIN: JsonObject = { ...FILE, animate: {} };

describe('dataset_edit set_cells', () => {
  it('writes a block in one step, adds the rows it needs and leaves out what passes the last column', () => {
    const made = sound(data(PLAIN, { action: 'set_cells', name: 'pedidos', row: 1, column: 'producto', cells: [['X', '1.50'], ['Y', '2', 'fuera']] }));
    expect(set(made).rows).toEqual([[1, 'A', '10'], [2, 'X', '1.50'], [3, 'Y', '2']]);
  });

  it('gives new rows a key that neither the table nor the block has, and reads texts as the column wants them', () => {
    const made = sound(data(PLAIN, { action: 'set_cells', name: 'pedidos', row: 2, column: 'id', cells: [['', 'M'], ['3', 'N']] }));
    expect(set(made).rows.slice(2)).toEqual([[4, 'M', null], [3, 'N', null]]);
  });

  it('says nothing changed for the same cells, and refuses what does not fit', () => {
    expect(data(PLAIN, { action: 'set_cells', name: 'pedidos', row: 0, column: 'producto', cells: [['A']] }).doc).toBeUndefined();
    expect(data(PLAIN, { action: 'set_cells', name: 'pedidos', row: 0, column: 'id', cells: [['x']] }).refused).toBeDefined();
    expect(data(PLAIN, { action: 'set_cells', name: 'pedidos', row: 9, column: 'id', cells: [['1']] }).refused).toBeDefined();
  });

  it('keeps the digits of a pasted text in a text column', () => {
    const made = sound(data(PLAIN, { action: 'import', name: 'pedidos', mode: 'append', text: 'id,producto,total\n7,"a, b",1.50' }));
    expect(set(made).rows.at(-1)).toEqual([7, 'a, b', '1.50']);
  });
});
