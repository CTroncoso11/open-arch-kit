import { textEdits } from 'oak-sync';
import { useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useDoc, type HistoryMode } from '../../store/doc';
import { mapOffset, rebaseTyping } from '../../sync/text-edit';
import { insertText } from './caret';

export const normalize = (s: string): string => s.replace(/\r\n?/g, '\n');

export interface CodeText {
  text: string;
  /** The text area has something new, typed or put there. */
  onInput: () => void;
  /**
   * Writes in place of a piece of the text, as typing does, and leaves the focus where it is. The caret goes after it.
   * `step`: `push` is a step of the history of its own, and `skip` goes with the one before.
   */
  put: (from: number, to: number, insert: string, step?: HistoryMode) => void;
}

interface Options {
  /** The text area shows another text, or another file when `isNew`. */
  onShown: (isNew: boolean) => void;
}

/** The text of the document in the text area, both ways: what is typed goes to it, and what others write comes without moving the caret from its word. */
export function useCodeText(area: RefObject<HTMLTextAreaElement | null>, { onShown }: Options): CodeText {
  const raw = useDoc((s) => s.code ?? s.text);
  const file = useDoc((s) => s.file);
  const loading = useDoc((s) => s.loading);
  const text = useMemo(() => normalize(raw), [raw]);
  const synced = useRef<string | undefined>(undefined);
  const shownFile = useRef<string | undefined>(undefined);
  const step = useRef<HistoryMode>('coalesce');

  useLayoutEffect(() => {
    const ta = area.current;
    if (!ta || loading) return;
    const isNew = file !== shownFile.current;
    if (!isNew && raw === synced.current) return;
    shownFile.current = file;
    synced.current = raw;
    if (isNew) {
      ta.value = text;
      ta.setSelectionRange(0, 0);
      ta.scrollTop = 0;
      ta.scrollLeft = 0;
    } else if (ta.value !== text) {
      const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = ta;
      const edits = textEdits(ta.value, text);
      ta.value = text;
      ta.setSelectionRange(mapOffset(selectionStart, edits), mapOffset(selectionEnd, edits), selectionDirection);
      ta.scrollTop = scrollTop;
      ta.scrollLeft = scrollLeft;
    }
    onShown(isNew);
  }, [area, raw, text, file, loading, onShown]);

  /** Letters someone else typed may have arrived after the text area last showed the text: what was typed goes on top of them. */
  const onInput = useCallback((): void => {
    const ta = area.current;
    if (!ta) return;
    const doc = useDoc.getState();
    const now = normalize(doc.code ?? doc.text);
    const before = normalize(synced.current ?? '');
    if (now !== before) {
      const caret = ta.selectionEnd;
      const typed = ta.value;
      ta.value = rebaseTyping(before, typed, now);
      const at = mapOffset(caret, textEdits(typed, ta.value));
      ta.setSelectionRange(at, at);
    }
    synced.current = ta.value;
    doc.setText(ta.value, step.current);
  }, [area]);

  const put = useCallback(
    (from: number, to: number, insert: string, mode: HistoryMode = 'coalesce'): void => {
      const ta = area.current;
      if (!ta) return;
      step.current = mode;
      try {
        ta.setSelectionRange(from, to);
        insertText(ta, insert);
      } finally {
        step.current = 'coalesce';
      }
    },
    [area],
  );

  return { text, onInput, put };
}
