import { describe, expect, it } from 'vitest';
import { inferDataset, inferType, isPlainNumber, toCell, uniqueNames } from './infer.js';

describe('inferType', () => {
  it('accepts only plain numbers without leading zeros or signs like plus', () => {
    expect(['0', '-2', '1.5', '100'].every(isPlainNumber)).toBe(true);
    expect(['007', '+56912345678', '1e3', '.5', '1.', ' 5', '5 ', '1,5', '01.2', '-00', ''].every(isPlainNumber)).toBe(false);
    expect(inferType(['10', '2.5', null, ''])).toBe('number');
    expect(inferType([1, '2', null])).toBe('number');
    expect(inferType([1, '007'])).toBe('text');
    expect(inferType(['007', '1'])).toBe('text');
    expect(inferType(['+56912345678', '912345678'])).toBe('text');
  });

  it('detects bool, text and empty columns', () => {
    expect(inferType(['true', 'false', null])).toBe('bool');
    expect(inferType([true, false])).toBe('bool');
    expect(inferType(['true', 'yes'])).toBe('text');
    expect(inferType([1, true])).toBe('text');
    expect(inferType([null, '', '  '])).toBe('text');
    expect(inferType([])).toBe('text');
  });
});

describe('toCell and inferDataset', () => {
  it('converts cells to the column type and keeps null for empty', () => {
    expect(toCell('10', 'number')).toBe(10);
    expect(toCell('007', 'number')).toBeNull();
    expect(toCell('', 'number')).toBeNull();
    expect(toCell(7, 'text')).toBe('7');
    expect(toCell(false, 'text')).toBe('false');
    expect(toCell('true', 'bool')).toBe(true);
    expect(toCell(' false ', 'bool')).toBe(false);
    expect(toCell('nope', 'bool')).toBeNull();
    expect(toCell(undefined, 'text')).toBeNull();
  });

  it('builds unique column names and rows with nulls for missing values', () => {
    expect(uniqueNames(['a', 'a', '', 'column3', '__proto__', '__proto__'])).toEqual([
      'a',
      'a_2',
      'column3',
      'column3_2',
      '__proto__',
      '__proto___2',
    ]);
    const dataset = inferDataset(
      [
        { name: 'id', values: ['007', '008'] },
        { name: 'total', values: ['10', null] },
        { name: 'activo', values: [true, 'false'] },
      ],
      'Pedidos',
    );
    expect(dataset).toEqual({
      title: 'Pedidos',
      columns: [
        { name: 'id', type: 'text' },
        { name: 'total', type: 'number' },
        { name: 'activo', type: 'bool' },
      ],
      rows: [
        ['007', 10, true],
        ['008', null, false],
      ],
    });
    expect(inferDataset([{ name: 'a', values: [1, 2] }, { name: 'b', values: ['x'] }])).toEqual({
      columns: [
        { name: 'a', type: 'number' },
        { name: 'b', type: 'text' },
      ],
      rows: [
        [1, 'x'],
        [2, null],
      ],
    });
  });
});
