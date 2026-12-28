import { z } from 'zod';
import { findShape } from 'oak-format/engine/model/shapes.js';
import { addColumn, addRow, removeColumn, removeRow, setCell, tableRows } from 'oak-format/engine/model/table.js';
import { defineCommand, edited, refuse, type Command } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

const TABLE_OPS = ['add-row', 'add-column', 'remove-row', 'remove-column', 'set-cell'] as const;

export const tableEditCommand = defineCommand({
  name: 'table_edit',
  title: 'Editar tabla',
  description:
    'Edita una tabla o lista libre: agrega o quita filas y columnas y cambia el texto de una celda. Conserva los pesos de ancho y alto, y no deja la tabla sin filas ni columnas. Un solo paso deshacible.',
  args: z.object({
    id: z.string().min(1).describe('Id de la forma table o list.'),
    op: z.enum(TABLE_OPS).describe('Operación: add-row, add-column, remove-row, remove-column o set-cell.'),
    at: z.number().int().min(0).optional().describe('Índice de la fila o columna donde agregar o quitar (0 al inicio; al final si se omite al agregar).'),
    row: z.number().int().min(0).optional().describe('Fila de la celda (solo set-cell).'),
    col: z.number().int().min(0).optional().describe('Columna de la celda (solo set-cell).'),
    text: z.string().optional().describe('Texto de la celda (solo set-cell; vacío borra el texto).'),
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
