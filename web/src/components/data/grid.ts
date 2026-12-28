import { uniqueNames } from '../../../../src/model/data/infer.ts';
import { freshKey } from 'oak-format/engine/model/data/rows.js';
import type { Cell, Dataset } from 'oak-format/engine/model/data/types.js';
import type { DatasetOp } from './commands';

/* What the small spreadsheet asks of the command, and how it reads and writes a cell. */

export interface CellAt {
  row: number;
  column: number;
}

export const shownCell = (cell: Cell | undefined): string => (cell === null || cell === undefined ? '' : String(cell));

export const addRowOp = (set: Dataset): DatasetOp => ({ action: 'row_add', values: set.columns.map((_, i) => (i === 0 ? freshKey(set) : null)) });

export const addColumnOp = (set: Dataset, base: string): DatasetOp => ({ action: 'column_add', column: uniqueNames([...set.columns.map((column) => column.name), base]).at(-1) ?? base });

/** A block of texts written from one place, as one change. */
export const blockOp = (set: Dataset, at: CellAt, block: readonly (readonly string[])[]): DatasetOp => ({
  action: 'set_cells',
  row: at.row,
  column: set.columns[at.column]?.name ?? '',
  cells: block.map((texts) => [...texts]),
});

/** The cells of what a spreadsheet puts in the clipboard: tabs between cells, one line for each row. */
export function clipboardBlock(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  return lines.map((line) => line.split('\t').map((cell) => (/^".*"$/.test(cell) ? cell.slice(1, -1).replaceAll('""', '"') : cell)));
}
