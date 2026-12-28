import { outlineOf, type LineKind } from 'oak-format/engine/analysis/suggest/outline.js';
import { FORMAT_DATA, FORMAT_STYLES } from 'oak-format/engine/model/look/rules.js';
import { lineAt, lineStarts, lineTextAt } from './text-lines';

/** The lines that hold others, with the words that they need for it and the first format where something goes under them. */
const HOLDERS: Partial<Record<LineKind, { words: number; format?: number }>> = {
  animate: { words: 1 },
  step: { words: 1, format: FORMAT_STYLES },
  motion: { words: 3 },
  packet: { words: 2, format: FORMAT_DATA },
  dataset: { words: 2 },
  scenario: { words: 2 },
  trace: { words: 2 },
  on: { words: 3 },
  zone: { words: 2 },
  page: { words: 2 },
  entity: { words: 2 },
  class: { words: 2 },
  screen: { words: 2 },
};

/** Whether what goes under the line of the caret is written with more indent. Only at its end: in the middle, the line is cut in two. */
export function opensBlock(text: string, at: number): boolean {
  const { start, line } = lineTextAt(text, at);
  if (line.slice(at - start).trim() !== '') return false;
  const no = lineAt(lineStarts(text), at);
  const visit = outlineOf(text).find((one) => one.line.no === no);
  if (!visit) return false;
  const holder = HOLDERS[visit.kind];
  return holder !== undefined && visit.line.tokens.length >= holder.words && visit.env.format >= (holder.format ?? 1);
}
