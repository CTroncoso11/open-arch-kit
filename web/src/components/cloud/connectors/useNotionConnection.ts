import { useCallback, useEffect, useRef, useState } from 'react';
import { cloud, type Connection } from '../../../api/cloud';

interface NotionState {
  /** Undefined while the server does not offer Notion. A new object after each reading. */
  connection?: Connection;
  /** Notion took the permission away. */
  lost: boolean;
  /** The person went to the tab of Notion: the connection is read again when they come back. */
  waiting: boolean;
}

export interface NotionConnection extends NotionState {
  wait: (waiting: boolean) => void;
  /** Not connected any more: the person disconnected, or the permission was lost. */
  close: (lost: boolean) => void;
}

/** The person's Notion, for the whole tab: it outlives the choice of another place. */
export function useNotionConnection(enabled: boolean): NotionConnection {
  const [state, setState] = useState<NotionState>({ lost: false, waiting: false });
  const asked = useRef(0);
  /** The newest reading, or the closing, that is on the screen: older answers change nothing. */
  const shown = useRef(0);

  const read = useCallback(async (): Promise<void> => {
    const turn = ++asked.current;
    const all = await cloud.connections().catch(() => undefined);
    if (!all || turn < shown.current) return;
    shown.current = turn;
    const connection = all.find((item) => item.provider === 'notion');
    setState((prev) => {
      const connected = connection?.connected ?? false;
      return { connection, lost: prev.lost && !connected, waiting: prev.waiting && connected === (prev.connection?.connected ?? false) };
    });
  }, []);

  const wait = useCallback((waiting: boolean): void => setState((prev) => ({ ...prev, waiting })), []);

  const close = useCallback((lost: boolean): void => {
    shown.current = ++asked.current;
    setState({ connection: { provider: 'notion', connected: false, workspace: null }, lost, waiting: false });
  }, []);

  useEffect(() => {
    if (enabled) void read();
  }, [enabled, read]);

  const { waiting } = state;
  useEffect(() => {
    if (!enabled || !waiting) return;
    const back = (): void => {
      if (document.visibilityState === 'visible') void read();
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [enabled, waiting, read]);

  return { ...state, ...(enabled ? {} : { connection: undefined }), wait, close };
}
