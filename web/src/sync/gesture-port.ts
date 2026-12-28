import type { GestureFrame, GestureMessage } from '../../../src/gesture.ts';
import { api } from '../api/client';
import { PANEL_CLIENT_ID } from '../api/panel';
import { useDoc } from '../store/doc';
import { isCollabMode, useMode } from './mode';

type Reporter = (frame: GestureFrame) => void;

let reporter: Reporter | undefined;
let sending = false;
let queued: GestureMessage | undefined;

/** The open shared document's awareness writer for gestures; the session sets it while a document is open. */
export function setGestureReporter(next: Reporter | undefined): void {
  reporter = next;
}

/** One request at a time, so frames reach the server in order; while one is out only the newest waits. */
function post(message: GestureMessage): void {
  if (sending) {
    queued = message;
    return;
  }
  sending = true;
  api
    .gesture(message)
    .catch(() => undefined)
    .finally(() => {
      sending = false;
      const next = queued;
      queued = undefined;
      if (next) post(next);
    });
}

/** Sends this tab's gesture frame to the others on the same drawing (awareness, or the file server's relay). */
export function publishGesture(frame: GestureFrame): void {
  const { mode } = useMode.getState();
  if (mode === undefined) return;
  if (isCollabMode(mode)) return reporter?.(frame);
  const file = useDoc.getState().file;
  if (file) post({ clientId: PANEL_CLIENT_ID, file, frame });
}
