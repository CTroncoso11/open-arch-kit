import { describe, expect, it } from 'vitest';
import { readNumber, writeNumber } from './number-text';

const value = (typed: string, lang: 'es' | 'en'): unknown => {
  const read = readNumber(typed, lang);
  return read.kind === 'number' ? read.value : read.kind;
};

describe('a number typed in a table', () => {
  it.each([
    ['1,234', 1.234, 1234],
    ['1.234', 'ambiguous', 1.234],
    ['1,5', 1.5, 'unreadable'],
    ['1.5', 1.5, 1.5],
    ['1.234,5', 1234.5, 'unreadable'],
    ['1,234.5', 'unreadable', 1234.5],
    ['1.234.567', 1234567, 'unreadable'],
    ['1,234,567', 'unreadable', 1234567],
    ['0.125', 0.125, 0.125],
    ['12.3456', 12.3456, 12.3456],
    ['−3', -3, -3],
    [' 1 234 ', 1234, 1234],
    ['1e21', 1e21, 1e21],
    ['-', 'unreadable', 'unreadable'],
    ['', 'empty', 'empty'],
    ['0x10', 'unreadable', 'unreadable'],
    ['Infinity', 'unreadable', 'unreadable'],
  ])('%s', (typed, es, en) => {
    expect([value(typed, 'es'), value(typed, 'en')]).toEqual([es, en]);
  });

  it('offers both readings of what can be two numbers, and each one is read as itself', () => {
    expect(readNumber('-1.234', 'es')).toEqual({ kind: 'ambiguous', whole: '-1234', decimal: '-1,234' });
    expect([value('-1234', 'es'), value('-1,234', 'es')]).toEqual([-1234, -1.234]);
  });

  it('reads back what it writes', () => {
    for (const lang of ['es', 'en'] as const) for (const n of [0, 1.234, -1234, 1234.5, 0.001, 1e-7, 1.5e21, 1234567.891]) expect(value(writeNumber(n, lang), lang)).toBe(n);
  });
});
