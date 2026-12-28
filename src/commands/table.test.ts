import { describe, expect, it } from 'vitest';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { commandByName, COMMANDS } from './registry.js';
import { runCommand } from './run.js';
import type { CommandCtx, CommandResult } from './types.js';

const CTX: CommandCtx = { boxes: {}, now: '2026-12-19T10:00:00.000Z', author: { name: 'Agente', agent: true } };

const DOC: JsonObject = {
  type: 'flow',
  nodes: [{ id: 'a', label: 'A' }],
  edges: [],
  shapes: [
    {
      id: 't1',
      kind: 'table',
      x: 20,
      y: 30,
      width: 240,
      height: 120,
      rows: [
        ['A', 'B', 'C'],
        ['D', 'E', 'F'],
      ],
      header: true,
      colWidths: [1, 2, 3],
      rowHeights: [2, 1],
    },
    { id: 'l1', kind: 'list', x: 0, y: 0, rows: [['Uno']] },
    { id: 'r1', kind: 'rect', x: 0, y: 0 },
  ],
};

const run = (args: unknown, doc: JsonObject = DOC): CommandResult => runCommand(doc, { name: 'table_edit', args }, CTX);

function changed(r: CommandResult): JsonObject {
  if (r.refused !== undefined) throw new Error(r.refused);
  if (!r.doc) throw new Error(`sin cambios: ${r.summary}`);
  return r.doc;
}

const tableOf = (doc: JsonObject, id = 't1'): JsonObject => {
  const shape = findShape(doc, id);
  if (!shape) throw new Error(`forma ${id} ausente`);
  return shape;
};

describe('table_edit command', () => {
  it('is registered with a Spanish title and description', () => {
    const command = commandByName('table_edit');
    expect(command).toBeDefined();
    expect(COMMANDS.map((c) => c.name)).toContain('table_edit');
    expect(command?.title).toBe('Editar tabla');
    expect(command?.description).toMatch(/tabla/);
    expect(command?.description).toMatch(/\b(la|el|una|los|las)\b/);
  });

  it('adds, removes and edits cells as one new document', () => {
    const before = JSON.stringify(DOC);
    const addedRow = run({ id: 't1', op: 'add-row' });
    const rowDoc = changed(addedRow);
    expect(tableOf(rowDoc).rows).toEqual([
      ['A', 'B', 'C'],
      ['D', 'E', 'F'],
      ['', '', ''],
    ]);
    expect(tableOf(rowDoc).rowHeights).toEqual([2, 1, 1]);
    expect(addedRow.touched).toEqual(['t1']);
    expect(addedRow.selection).toEqual({ kind: 'shape', ids: ['t1'] });

    const addedCol = changed(run({ id: 't1', op: 'add-column', at: 1 }));
    expect(tableOf(addedCol).rows).toEqual([
      ['A', '', 'B', 'C'],
      ['D', '', 'E', 'F'],
    ]);
    expect(tableOf(addedCol).colWidths).toEqual([1, 1, 2, 3]);

    const removedRow = changed(run({ id: 't1', op: 'remove-row', at: 0 }));
    expect(tableOf(removedRow).rows).toEqual([['D', 'E', 'F']]);
    expect(tableOf(removedRow).rowHeights).toEqual([1]);

    const removedCol = changed(run({ id: 't1', op: 'remove-column', at: 2 }));
    expect(tableOf(removedCol).rows).toEqual([
      ['A', 'B'],
      ['D', 'E'],
    ]);
    expect(tableOf(removedCol).colWidths).toEqual([1, 2]);

    const cell = changed(run({ id: 't1', op: 'set-cell', row: 1, col: 1, text: 'Nuevo' }));
    expect(tableOf(cell).rows).toEqual([
      ['A', 'B', 'C'],
      ['D', 'Nuevo', 'F'],
    ]);
    expect(JSON.stringify(DOC)).toBe(before);
  });

  it('edits lists and reports no change when the cell keeps its text', () => {
    const list = changed(run({ id: 'l1', op: 'add-row' }));
    expect(tableOf(list, 'l1').rows).toEqual([['Uno'], ['']]);
    const same = run({ id: 't1', op: 'set-cell', row: 0, col: 0, text: 'A' });
    expect(same.doc).toBeUndefined();
    expect(same.summary).toMatch(/^Sin cambios: /);
    expect(same.refused).toBeUndefined();
  });

  it('refuses unknown ids, other shapes and out-of-range indexes in Spanish', () => {
    expect(run({ id: 'nada', op: 'add-row' }).refused).toBe('table_edit: no existe la forma "nada".');
    expect(run({ id: 'r1', op: 'add-row' }).refused).toBe('table_edit: "r1" no es una tabla ni una lista.');
    expect(run({ id: 't1', op: 'add-row', at: 3 }).refused).toBe('table_edit: índice de fila 3 fuera de rango (0 a 2).');
    expect(run({ id: 't1', op: 'add-column', at: 4 }).refused).toBe('table_edit: índice de columna 4 fuera de rango (0 a 3).');
    expect(run({ id: 't1', op: 'remove-row' }).refused).toBe('table_edit: falta at para quitar la fila.');
    expect(run({ id: 't1', op: 'remove-row', at: 2 }).refused).toBe('table_edit: índice de fila 2 fuera de rango (0 a 1).');
    expect(run({ id: 't1', op: 'remove-column', at: 3 }).refused).toBe('table_edit: índice de columna 3 fuera de rango (0 a 2).');
    expect(run({ id: 'l1', op: 'remove-row', at: 0 }).refused).toBe('table_edit: la tabla necesita al menos una fila.');
    expect(run({ id: 'l1', op: 'remove-column', at: 0 }).refused).toBe('table_edit: la tabla necesita al menos una columna.');
    expect(run({ id: 't1', op: 'set-cell', row: 0 }).refused).toBe('table_edit: faltan row y col para editar la celda.');
    expect(run({ id: 't1', op: 'set-cell', row: 2, col: 0, text: 'x' }).refused).toBe('table_edit: celda (2, 0) fuera de rango (2 × 3).');
  });

  it('validates its arguments with Spanish messages', () => {
    expect(run({ id: 't1', op: 'volar' }).refused).toMatch(/^table_edit: op:/);
    expect(run({ id: 't1', op: 'add-row', at: -1 }).refused).toMatch(/^table_edit: at:/);
    expect(run({ op: 'add-row' }).refused).toMatch(/^table_edit: id:/);
    expect(run({ id: 't1', op: 'set-cell', row: 0, col: 0 }).refused).toBeUndefined();
  });
});
