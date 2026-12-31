/**
 * A browser opens at most 6 connections to one address over HTTP/1.1, which is what the local server speaks, and the
 * stream of each tab of the editor holds one. With all of them taken, another tab waits forever.
 */
const CHANNEL = 'oak-live-tabs';
/** Tabs that keep their stream. The rest of the connections are for loading and saving. */
export const LIVE_TABS = 4;

/**
 * Holds a connection while this tab is seen, and also hidden until `LIVE_TABS` others were seen after it. Seen again,
 * it connects again. Returns the stop.
 */
export function holdWhileRecent(connect: () => () => void): () => void {
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL);
  const id = `${Date.now()}-${Math.random()}`;
  /** The tabs seen after this one. */
  const later = new Set<string>();
  let disconnect: (() => void) | undefined;

  const seen = (): void => {
    if (document.hidden) return;
    later.clear();
    channel?.postMessage(id);
    disconnect ??= connect();
  };
  if (channel) {
    channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (typeof data !== 'string') return;
      later.add(data);
      if (!document.hidden || later.size < LIVE_TABS) return;
      disconnect?.();
      disconnect = undefined;
    };
  }
  // A tab opened behind the others also loads.
  disconnect = connect();
  seen();
  document.addEventListener('visibilitychange', seen);
  return () => {
    document.removeEventListener('visibilitychange', seen);
    channel?.close();
    disconnect?.();
    disconnect = undefined;
  };
}
