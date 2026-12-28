import { applyTextEdits, textEdits, type TextEdit } from 'oak-sync';

/** Where `offset` of a text lands after `edits`: past an edit it moves with it, inside removed text it goes to where that text was. */
export function mapOffset(offset: number, edits: readonly TextEdit[]): number {
  let shift = 0;
  for (const e of edits) {
    if (offset <= e.index) break;
    if (offset < e.index + e.remove) return e.index + shift;
    shift += e.insert.length - e.remove;
  }
  return offset + shift;
}

/** What this tab typed over `base` (giving `mine`), applied on `theirs`: the same text with someone else's letters that arrived meanwhile. */
export function rebaseTyping(base: string, mine: string, theirs: string): string {
  const others = textEdits(base, theirs);
  if (others.length === 0) return mine;
  const moved = textEdits(base, mine).map((e) => {
    const index = mapOffset(e.index, others);
    return { index, remove: Math.max(0, mapOffset(e.index + e.remove, others) - index), insert: e.insert };
  });
  return applyTextEdits(theirs, moved);
}
