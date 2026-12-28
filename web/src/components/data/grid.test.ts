import { describe, expect, it } from 'vitest';
import { typedCell } from 'oak-format/engine/model/data/cells.js';
import { freshKey } from 'oak-format/engine/model/data/rows.js';
import type { Dataset } from 'oak-format/engine/model/data/types.js';
import { addColumnOp, addRowOp, blockOp, clipboardBlock, shownCell } from './grid';

const SET: Dataset = { columns: [{ name: 'id', type: 'number' }, { name: 'producto', type: 'text' }], rows: [[1, 'A'], [2, null]] };

describe('the cells of the spreadsheet', () => {
  it('take what was written with the type of their column', () => {
    expect([typedCell('', 'text'), typedCell('  a ', 'text'), typedCell(' 12 ', 'number'), typedCell('true', 'bool'), typedCell('x', 'number')]).toEqual([null, '  a ', 12, true, 'x']);
    expect([shownCell(null), shownCell(false), shownCell(0)]).toEqual(['', 'false', '0']);
  });

  it('give a key that no row has', () => {
    expect(freshKey(SET)).toBe(3);
    expect(freshKey({ columns: [{ name: 'id', type: 'text' }], rows: [['id-2']] })).toBe('id-3');
    expect(addRowOp(SET)).toEqual({ action: 'row_add', values: [3, null] });
  });

  it('name a new column without repeating one', () => {
    expect(addColumnOp(SET, 'producto')).toEqual({ action: 'column_add', column: 'producto_2' });
  });
});

describe('a block that is pasted', () => {
  it('is read as a spreadsheet writes it', () => {
    expect(clipboardBlock('a\tb\r\n"c ""d"""\t\r\n')).toEqual([['a', 'b'], ['c "d"', '']]);
  });

  it('is written from one place as one change', () => {
    expect(blockOp(SET, { row: 1, column: 1 }, [['1.50']])).toEqual({ action: 'set_cells', row: 1, column: 'producto', cells: [['1.50']] });
  });
});
