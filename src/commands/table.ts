import { z } from 'zod';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { addColumn, addRow, removeColumn, removeRow, setCell, tableRows } from 'oak-format/engine/model/table.js';
import { defineCommand, edited, refuse, type Command } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const TABLE_OPS = ['add-row', 'add-column', 'remove-row', 'remove-column', 'set-cell'] as const;

const tableEditCommand = defineCommand({
  name: 'table_edit',
  title: 'Edit table',
  description:
    'Edits a free table or list: adds or removes rows and columns and changes the text of a cell. Keeps the width and height weights, and does not leave the table without rows or columns. One undoable step.',
  args: z.object({
    id: z.string().min(1).describe('Id of the table or list shape.'),
    op: z.enum(TABLE_OPS).describe('Operation: add-row, add-column, remove-row, remove-column or set-cell.'),
    at: z.number().int().min(0).optional().describe('Index of the row or column where to add or remove (0 at the start; at the end if omitted when adding).'),
    row: z.number().int().min(0).optional().describe('Row of the cell (set-cell only).'),
    col: z.number().int().min(0).optional().describe('Column of the cell (set-cell only).'),
    text: z.string().optional().describe('Cell text (set-cell only; empty deletes the text).'),
  }),
  scope: 'diagram',
  run(doc, args) {
    const { id, op, at, row, col, text } = args;
    const t = commandsTexts().table;
    const shape = findShape(doc, id);
    if (!shape) return refuse(`table_edit: ${t.noShape(id)}`);
    if (shape.kind !== 'table' && shape.kind !== 'list') {
      return refuse(`table_edit: ${t.notTable(id)}`);
    }
    const rows = tableRows(shape);
    const rowCount = rows.length;
    const colCount = rows[0]?.length ?? 1;
    let next = doc;
    switch (op) {
      case 'add-row': {
        const index = at ?? rowCount;
        if (index > rowCount) return refuse(`table_edit: ${t.rowIndex(index, rowCount)}`);
        next = addRow(doc, id, index);
        break;
      }
      case 'add-column': {
        const index = at ?? colCount;
        if (index > colCount) return refuse(`table_edit: ${t.columnIndex(index, colCount)}`);
        next = addColumn(doc, id, index);
        break;
      }
      case 'remove-row': {
        if (at === undefined) return refuse(`table_edit: ${t.missingRowAt}`);
        if (at >= rowCount) return refuse(`table_edit: ${t.rowIndex(at, rowCount - 1)}`);
        if (rowCount <= 1) return refuse(`table_edit: ${t.needsRow}`);
        next = removeRow(doc, id, at);
        break;
      }
      case 'remove-column': {
        if (at === undefined) return refuse(`table_edit: ${t.missingColumnAt}`);
        if (at >= colCount) return refuse(`table_edit: ${t.columnIndex(at, colCount - 1)}`);
        if (colCount <= 1) return refuse(`table_edit: ${t.needsColumn}`);
        next = removeColumn(doc, id, at);
        break;
      }
      case 'set-cell': {
        if (row === undefined || col === undefined) return refuse(`table_edit: ${t.missingCell}`);
        if (row >= rowCount || col >= colCount) {
          return refuse(`table_edit: ${t.cellOutOfRange(row, col, rowCount, colCount)}`);
        }
        next = setCell(doc, id, row, col, text ?? '');
        break;
      }
    }
    return edited(doc, next, [id], t.summary(t.summaries[op], id), { kind: 'shape', ids: [id] });
  },
});

export const TABLE_COMMANDS: readonly Command[] = [tableEditCommand];
