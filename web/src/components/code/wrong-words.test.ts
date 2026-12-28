import { describe, expect, it } from 'vitest';
import type { Problem, Suggestions } from 'oak-format/engine/analysis/types.js';
import { isBeingWritten, nearestWrong, wrongLines, wrongPieces, wrongWords } from './wrong-words';

const problem = (line: number, col: number, endCol: number, message = 'mal', isNotice?: true): Problem => ({ line, col, endCol, message, path: '', fixes: [], ...(isNotice ? { isNotice } : {}) });
const READ = 'flow\na -> xx\nb -> yy\n';
const PROBLEMS = [problem(2, 6, 8, 'xx no existe'), problem(3, 6, 8, 'yy no existe', true)];

const fitting = (over: Partial<Suggestions>): Suggestions => ({ from: 0, to: 0, prefix: '', items: [{ label: 'x', insert: 'x', help: '', picture: { kind: 'glyph', name: 'word' } }], ...over });

describe('the wrong words', () => {
  it('follow the text that is written before the next reading', () => {
    const text = `# hola\n${READ}`;
    const words = wrongWords(PROBLEMS, READ, text);
    expect(words.map(({ line, from, to }) => [line, text.slice(from, to)])).toEqual([[3, 'xx'], [4, 'yy']]);
  });

  it('mark only their letters, and the last one of a line for what is missing after it', () => {
    expect([...wrongPieces(wrongWords(PROBLEMS, READ, READ), READ)]).toEqual([
      [2, [{ from: 5, to: 7, kind: 'error' }]],
      [3, [{ from: 5, to: 7, kind: 'notice' }]],
    ]);
    const missing = wrongWords([problem(1, 5, 5)], 'a "A', 'a "A');
    expect(wrongPieces(missing, 'a "A').get(1)).toEqual([{ from: 3, to: 4, kind: 'error' }]);
    expect(wrongPieces(wrongWords([problem(1, 1, 1)], '', ''), '').get(1)).toEqual([{ from: 0, to: 1, kind: 'error' }]);
  });

  it('a line says its error before its notice', () => {
    const words = wrongWords([problem(2, 1, 2, 'aviso', true), problem(2, 6, 8, 'error')], READ, READ);
    expect(wrongLines(words).get(2)).toEqual({ kind: 'error', message: 'error' });
  });

  it('the bar tells the nearest one to the caret; without a caret, the first error', () => {
    const words = wrongWords([problem(1, 1, 2, 'aviso', true), ...PROBLEMS], READ, READ);
    expect(nearestWrong(words, undefined, 1)).toBe(1);
    expect(nearestWrong(words, READ.indexOf('b'), 3)).toBe(2);
    expect(nearestWrong(words, 0, 1)).toBe(0);
  });

  it('a word that can still become a suggestion is not wrong yet', () => {
    const [word] = wrongWords(PROBLEMS, READ, READ);
    if (!word) throw new Error('no word');
    expect(isBeingWritten(word, READ, fitting({ from: word.from, to: word.to }))).toBe(true);
    expect(isBeingWritten(word, READ, fitting({ from: word.from, to: word.to, items: [] }))).toBe(false);
    const other = READ.indexOf('yy');
    expect(isBeingWritten(word, READ, fitting({ from: other, to: other + 2 }))).toBe(false);
  });
});
