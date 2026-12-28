import { create } from 'zustand';

/** A selection in the shared text: `anchor` stays put, `head` is where the cursor is. */
export interface TextSelection {
  anchor: number;
  head: number;
}

/** Someone else's cursor in the code panel. */
export interface TextCursor extends TextSelection {
  clientId: string;
  name: string;
  color: string;
}

interface TextCursorsState {
  cursors: TextCursor[];
  /** This tab's cursor is in the code panel. */
  writing: boolean;
}

/** Without Yjs: the code panel reads and reports cursors here, and only a collaboration session (text-cursors.ts) fills and listens. */
export const useTextCursors = create<TextCursorsState>()(() => ({ cursors: [], writing: false }));

type Reporter = (selection: TextSelection | undefined) => void;

let reporter: Reporter | undefined;

/** Publishes this tab's cursor in the code panel (undefined: the panel lost the focus); nothing when no shared document is open. */
export function reportTextCursor(selection: TextSelection | undefined): void {
  const writing = selection !== undefined;
  if (useTextCursors.getState().writing !== writing) useTextCursors.setState({ writing });
  reporter?.(selection);
}

export function setTextCursorReporter(next: Reporter | undefined): void {
  reporter = next;
}
