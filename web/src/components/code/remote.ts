import type { TextCursor } from '../../sync/text-cursor-store';

/** A run of selected text on one line: columns `from` to `to` of line `line` (0-based). */
export interface MarkRange {
  line: number;
  from: number;
  to: number;
}

/** Someone else's cursor drawn in the code panel: the caret at `line`/`col` and the lines of their selection. */
export interface CaretMark {
  key: string;
  name: string;
  color: string;
  line: number;
  col: number;
  ranges: MarkRange[];
}

/** Selections longer than this many lines draw only their first lines. */
const MAX_LINES = 200;

interface Place {
  line: number;
  col: number;
}

/** The line and column of each offset, found in one walk down `text` that stops at the last one. */
function placesIn(text: string, offsets: readonly number[]): Map<number, Place> {
  const places = new Map<number, Place>();
  let line = 0;
  let start = 0;
  let end = text.indexOf('\n');
  for (const offset of [...offsets].sort((a, b) => a - b)) {
    while (end !== -1 && end < offset) {
      line++;
      start = end + 1;
      end = text.indexOf('\n', start);
    }
    places.set(offset, { line, col: offset - start });
  }
  return places;
}

/** The part of each line that a selection from `first` to `last` covers; `selected` is its text. */
function markRanges(selected: string, first: Place, last: Place): MarkRange[] {
  const ranges = selected.split('\n', MAX_LINES).map((part, i): MarkRange => {
    const from = i === 0 ? first.col : 0;
    return { line: first.line + i, from, to: from + part.length };
  });
  return ranges.filter(({ line, from, to }) => line < last.line || to > from);
}

/** Where to draw `cursors` over `text`: positions past the end of the text are clamped to it. */
export function caretMarks(text: string, cursors: readonly TextCursor[]): CaretMark[] {
  const inText = (offset: number): number => Math.max(0, Math.min(offset, text.length));
  const ends = cursors.map((c) => ({ head: inText(c.head), from: inText(Math.min(c.anchor, c.head)), to: inText(Math.max(c.anchor, c.head)) }));
  const places = placesIn(text, ends.flatMap(({ from, to }) => [from, to]));
  const place = (offset: number): Place => places.get(offset) ?? { line: 0, col: 0 };
  return cursors.map((c, i) => {
    const { head, from, to } = ends[i] ?? { head: 0, from: 0, to: 0 };
    return { key: c.clientId, name: c.name, color: c.color, ...place(head), ranges: from === to ? [] : markRanges(text.slice(from, to), place(from), place(to)) };
  });
}
