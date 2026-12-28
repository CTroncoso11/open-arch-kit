import { useCallback, useEffect, useState, type RefObject } from 'react';
import { reportTextCursor } from '../../sync/text-cursor-store';

/** What is selected in the text; both are the same offset for a caret. */
export interface Caret {
  from: number;
  to: number;
}

export interface CaretState {
  /** It stays where it was when the text loses the focus. Undefined until someone puts it somewhere. */
  caret: Caret | undefined;
  /** Reads it again from the text area. */
  readCaret: () => void;
  forgetCaret: () => void;
}

/** Where the caret of the text area is, told also to the others who write in the same text. */
export function useCaret(area: RefObject<HTMLTextAreaElement | null>): CaretState {
  const [caret, setCaret] = useState<Caret>();

  const readCaret = useCallback((): void => {
    const ta = area.current;
    if (!ta) return;
    const { selectionStart: from, selectionEnd: to, selectionDirection } = ta;
    setCaret((old) => (old?.from === from && old.to === to ? old : { from, to }));
    if (document.activeElement !== ta) return;
    reportTextCursor(selectionDirection === 'backward' ? { anchor: to, head: from } : { anchor: from, head: to });
  }, [area]);
  const forgetCaret = useCallback((): void => setCaret(undefined), []);

  useEffect(() => {
    const onChange = (): void => {
      if (document.activeElement === area.current) readCaret();
    };
    document.addEventListener('selectionchange', onChange);
    return () => {
      document.removeEventListener('selectionchange', onChange);
      reportTextCursor(undefined);
    };
  }, [area, readCaret]);

  return { caret, readCaret, forgetCaret };
}
