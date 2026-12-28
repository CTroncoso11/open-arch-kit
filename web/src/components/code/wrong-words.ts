import { textEdits } from 'oak-sync';
import type { Problem, Suggestions } from 'oak-format/engine/analysis/types.js';
import { mapOffset } from '../../sync/text-edit';
import type { WrongKind, WrongPiece } from './code-lines';
import { lineAt, lineStarts, offsetOf } from './text-lines';

/** A problem where it is now in the text: the text may have changed since it was read. */
export interface WrongWord {
  problem: Problem;
  line: number;
  from: number;
  to: number;
}

/** `read`: the text that the problems were found in. */
export function wrongWords(problems: readonly Problem[], read: string, text: string): WrongWord[] {
  if (problems.length === 0) return [];
  const starts = lineStarts(read);
  const edits = textEdits(read, text);
  const nowStarts = edits.length === 0 ? starts : lineStarts(text);
  return problems.map((problem) => {
    const from = mapOffset(offsetOf(starts, read.length, problem.line, problem.col), edits);
    const to = Math.max(from, mapOffset(offsetOf(starts, read.length, problem.line, problem.endCol), edits));
    return { problem, line: lineAt(nowStarts, from), from, to };
  });
}

export const kindOf = ({ problem }: WrongWord): WrongKind => (problem.isNotice ? 'notice' : 'error');

/** What is marked in each line. What is missing at the end of a line marks its last letter: there is nothing else to see. */
export function wrongPieces(words: readonly WrongWord[], text: string): Map<number, WrongPiece[]> {
  const starts = lineStarts(text);
  const lines = new Map<number, WrongPiece[]>();
  for (const word of words) {
    const start = starts[word.line - 1] ?? 0;
    const end = (starts[word.line] ?? text.length + 1) - 1 - start;
    const from = Math.min(word.from - start, Math.max(0, end - 1));
    const piece: WrongPiece = { from, to: Math.max(from + 1, Math.min(word.to - start, end)), kind: kindOf(word) };
    lines.set(word.line, [...(lines.get(word.line) ?? []), piece]);
  }
  return lines;
}

/** What the gutter says of each line: its first error, or its first notice. */
export function wrongLines(words: readonly WrongWord[]): Map<number, { kind: WrongKind; message: string }> {
  const lines = new Map<number, { kind: WrongKind; message: string }>();
  for (const word of words) {
    const kind = kindOf(word);
    const known = lines.get(word.line);
    if (!known || (known.kind === 'notice' && kind === 'error')) lines.set(word.line, { kind, message: word.problem.message });
  }
  return lines;
}

/** A word that can still become one of the suggestions is not wrong yet. */
export function isBeingWritten({ from, to }: WrongWord, text: string, { from: start, to: end, items, brands }: Suggestions): boolean {
  if (items.length === 0 && brands === undefined) return false;
  return from <= end && (to >= start || text.slice(to, start).trim() === '') && !text.slice(from, start).includes('\n');
}

/** The place in the list of the one that is nearest to the caret: its word, then its line. Without a caret, the first error. */
export function nearestWrong(words: readonly WrongWord[], caret: number | undefined, line: number): number {
  if (caret === undefined) return Math.max(0, words.findIndex((word) => kindOf(word) === 'error'));
  const farOf = (word: WrongWord): [number, number] => [Math.abs(word.line - line), Math.max(0, word.from - caret, caret - word.to)];
  return words.reduce((best, word, i) => {
    const other = words[best];
    if (!other) return i;
    const [lines, letters] = farOf(word);
    const [otherLines, otherLetters] = farOf(other);
    return lines < otherLines || (lines === otherLines && letters < otherLetters) ? i : best;
  }, 0);
}
