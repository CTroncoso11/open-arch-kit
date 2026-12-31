/** What the collaborative server, the browsers and the terminal client say to each other: one value for all of them. */

/** First number of each message of the sync socket. The first four are those of y-websocket; the pointers have theirs in `cursors.ts`. */
export const MESSAGE_SYNC = 0;
export const MESSAGE_AWARENESS = 1;
export const MESSAGE_AUTH = 2;
export const MESSAGE_QUERY_AWARENESS = 3;
/**
 * Server to client: `[5, 0]` while the server holds changes that its database did not take yet, `[5, 1]` once it has
 * them all. A client that does not know it ignores it.
 */
export const MESSAGE_STORED = 5;

export const storedMessage = (stored: boolean): Uint8Array => Uint8Array.of(MESSAGE_STORED, stored ? 1 : 0);

/** Why a sync socket closed. */
export const CLOSE = {
  /** The document was deleted. */
  gone: 1000,
  /** The other side went away, or the connection broke without a word. */
  away: 1001,
  broken: 1006,
  /** A message that does not decode. */
  invalid: 1007,
  /** No permission, or too many messages. */
  policy: 1008,
  /** A change over the limit of a message or of the document: sending it again gives the same answer. */
  tooBig: 1009,
  failed: 1011,
  /** The server restarts, or cannot keep more changes until its database is back: come again soon. */
  restart: 1012,
  /** The document has as many people as it takes. */
  full: 1013,
} as const;

export const SESSION_COOKIE = 'oak_session';

/** What the event stream of the server sends when a document list or the teams of the user changed. */
export const DOCS_CHANGED = 'docs-changed';

/** The roles of a document, from the least to the most. */
export const ROLE_RANK = { view: 0, comment: 1, edit: 2, owner: 3 } as const;
