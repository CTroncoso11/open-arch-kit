import { applyTextEdits, textEdits } from 'oak-sync';
import type { Fix, TextEdit } from 'oak-format/engine/analysis/types.js';
import { mapOffset } from '../../sync/text-edit';
import { normalize } from './useCodeText';

/** One piece of the text to write again, and where the caret is after. */
export interface Mended {
  from: number;
  to: number;
  insert: string;
  caret: number;
}

/**
 * All the edits of a fix as only one, which one step undoes. `read` is the text that the fix was made for, as it is in the file, and `caret`
 * is in it with the line ends of a text area. What is created goes somewhere else, so the caret stays on its word.
 */
export function mended(read: string, { kind, edits }: Fix, caret: number): Mended | undefined {
  const inOrder = [...edits].sort((a, b) => a.from - b.from);
  const first = inOrder[0];
  if (!first) return undefined;
  const now = normalize(read);
  const made = applyTextEdits(read, inOrder.map(({ from, to, insert }) => ({ index: from, remove: to - from, insert })));
  const next = normalize(made);
  const changes = textEdits(now, next);
  const [start, end] = [changes[0], changes.at(-1)];
  if (!start || !end) return undefined;
  const to = end.index + end.remove;
  return {
    from: start.index,
    to,
    insert: next.slice(start.index, next.length - (now.length - to)),
    caret: kind === 'create' ? mapOffset(caret, changes) : normalize(made.slice(0, first.from + first.insert.length)).length,
  };
}

/** Edits that do not overlap as only one, with the caret after what `target`, one of them, writes. */
export function asOne(text: string, edits: readonly TextEdit[], target: TextEdit): Mended {
  const inOrder = [...edits].sort((a, b) => a.from - b.from);
  const from = inOrder[0]?.from ?? target.from;
  let to = from;
  let insert = '';
  let caret = from;
  for (const edit of inOrder) {
    insert += text.slice(to, edit.from) + edit.insert;
    to = edit.to;
    if (edit === target) caret = from + insert.length;
  }
  return { from, to, insert, caret };
}
