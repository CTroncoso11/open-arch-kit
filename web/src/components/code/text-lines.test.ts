import { describe, expect, it } from 'vitest';
import { lineAt, lineStarts, lineTextAt, offsetOf } from './text-lines';

const TEXT = 'uno\n\ntres';

describe('the lines of a text', () => {
  it('go from an offset to its line and back', () => {
    const starts = lineStarts(TEXT);
    expect(starts).toEqual([0, 4, 5]);
    expect([0, 3, 4, 5, 9].map((at) => lineAt(starts, at))).toEqual([1, 1, 2, 3, 3]);
    expect(offsetOf(starts, TEXT.length, 3, 2)).toBe(6);
    expect(offsetOf(starts, TEXT.length, 9, 1)).toBe(TEXT.length);
    expect(offsetOf(starts, TEXT.length, 3, 99)).toBe(TEXT.length);
  });

  it('gives the line that holds an offset, also an empty one', () => {
    expect(lineTextAt(TEXT, 2)).toEqual({ start: 0, line: 'uno' });
    expect(lineTextAt(TEXT, 4)).toEqual({ start: 4, line: '' });
    expect(lineTextAt(TEXT, 9)).toEqual({ start: 5, line: 'tres' });
    expect(lineTextAt('\na', 0)).toEqual({ start: 0, line: '' });
  });
});
