import { describe, expect, it } from 'vitest';
import { caretMarks } from './remote';

const cursor = (anchor: number, head: number) => ({ clientId: '7', name: 'Ana', color: '#aa3355', anchor, head });

describe('caretMarks', () => {
  const text = 'uno\ndos\ntres';

  it('puts a caret at its line and column', () => {
    expect(caretMarks(text, [cursor(5, 5)])).toEqual([{ key: '7', name: 'Ana', color: '#aa3355', line: 1, col: 1, ranges: [] }]);
  });

  it('splits a selection by line, the caret at its head', () => {
    const [mark] = caretMarks(text, [cursor(9, 1)]);
    expect(mark?.line).toBe(0);
    expect(mark?.col).toBe(1);
    expect(mark?.ranges).toEqual([
      { line: 0, from: 1, to: 3 },
      { line: 1, from: 0, to: 3 },
      { line: 2, from: 0, to: 1 },
    ]);
  });

  it('clamps a position past the end of the text', () => {
    expect(caretMarks(text, [cursor(99, 99)])[0]).toMatchObject({ line: 2, col: 4 });
  });
});
