import type * as Session from '../../sync/session';

let session: typeof Session | undefined;

/** Yjs, the socket and the browser copy: they come when a shared document opens, not with the list or the login. */
export async function loadSession(): Promise<typeof Session> {
  session ??= await import('../../sync/session');
  return session;
}

/** Closes the open document. Before the session loads there is none. */
export const closeCloudDoc = (): void => session?.closeCloudDoc();
