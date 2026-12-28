import { useEffect } from 'react';
import { api } from '../api/client';
import { PANEL_CLIENT_ID } from '../api/panel';
import type { PresenceBody } from '../api/schemas';
import { useDoc } from '../store/doc';
import { usePresence } from '../store/presence';
import { useSelection } from '../store/selection';
import { useWorkspace } from '../store/workspace';
import { isCollabMode, useMode, type Mode } from '../sync/mode';
import { reportCursor } from '../sync/cursor-port';
import { reportPresence } from '../sync/presence-port';
import { throttle } from './throttle';
import { panelPlace } from './usePanelReport';

export const PRESENCE_THROTTLE_MS = 60;
const MAX_SELECTION = 200;

export function presenceBody(): PresenceBody {
  const { me, cursor } = usePresence.getState();
  const { file, page, selection } = panelPlace();
  return { clientId: PANEL_CLIENT_ID, name: me.name, color: me.color, file, page, selection: selection.slice(0, MAX_SELECTION), cursor };
}

async function deliver(mode: Mode, body: PresenceBody): Promise<void> {
  if (isCollabMode(mode)) return reportPresence(body);
  return api.presence(body);
}

/**
 * Tells the other tabs where this one is and where its pointer goes (POST /api/presence, or awareness in collaborative
 * mode, where the pointer has its own channel): throttled, only on change, again after a reconnect, and nothing until
 * the mode is known.
 */
export function usePresenceReport(): void {
  useEffect(() => {
    let last = '';
    const send = (): void => {
      const { mode } = useMode.getState();
      if (mode === undefined) return;
      const body = isCollabMode(mode) ? { ...presenceBody(), cursor: null } : presenceBody();
      const key = JSON.stringify(body);
      if (key === last) return;
      last = key;
      deliver(mode, body).catch(() => {
        last = '';
      });
    };
    const throttled = throttle(send, PRESENCE_THROTTLE_MS);
    const stops = [
      usePresence.subscribe((s, prev) => {
        const collab = isCollabMode(useMode.getState().mode);
        if (s.cursor !== prev.cursor && collab) reportCursor(s.cursor);
        if ((s.cursor !== prev.cursor && !collab) || s.me !== prev.me) throttled();
      }),
      useSelection.subscribe(throttled),
      useDoc.subscribe((s, prev) => {
        // The pointer was on the page left behind; it is on this one once it moves.
        if (s.page !== prev.page && isCollabMode(useMode.getState().mode)) reportCursor(null);
        // The text says which page is open: a document that has just loaded gets one.
        if (s.file !== prev.file || s.page !== prev.page || s.text !== prev.text) throttled();
      }),
      useMode.subscribe((s, prev) => {
        if (s.mode !== prev.mode) throttled();
      }),
      useWorkspace.subscribe((s, prev) => {
        if (s.online && !prev.online) {
          last = '';
          throttled();
        }
      }),
    ];
    throttled();
    return () => {
      throttled.cancel();
      for (const stop of stops) stop();
    };
  }, []);
}
