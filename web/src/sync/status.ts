import { create } from 'zustand';
import type { DocRole } from '../api/cloud';
import type { DocAccess, SaveState } from '../store/doc';
import type { Mode } from './mode';

export type SyncStatus = 'idle' | 'connecting' | 'online' | 'offline';

/**
 * Why the open document stopped syncing for good: deleted, no longer shared with this session, the session ended, or
 * the server kept refusing this tab's changes.
 */
export type AccessLoss = 'deleted' | 'revoked' | 'session' | 'refused';

/** Changes the server never took: the role it gave when the document reopened, and the text on screen then. */
interface RefusedChanges {
  role: DocRole;
  text: string;
}

/** The REST status that says access is gone, as the loss it means. */
export function lossOf(status: number): AccessLoss | undefined {
  if (status === 401) return 'session';
  if (status === 403) return 'revoked';
  return status === 404 ? 'deleted' : undefined;
}

interface SyncState {
  docId?: string;
  role?: DocRole;
  /** view: every edit is refused; comment: only comment changes are accepted. */
  access: DocAccess;
  status: SyncStatus;
  /** The server's copy has been received at least once since the last connection. */
  synced: boolean;
  /** The document has as many people connected as it takes: the socket keeps trying until someone leaves. */
  full?: boolean;
  /** The server does not take this tab's changes for their size: the socket stops until the document is smaller. The browser keeps them. */
  tooBig?: boolean;
  /** Set once the server refused the document: the socket stops and the document turns read-only. */
  lost?: AccessLoss;
  /** The document reopened with less access (or after a refused change): what was on screen, to download. */
  refused?: RefusedChanges;
}

export const IDLE_SYNC: SyncState = { docId: undefined, role: undefined, access: 'edit', status: 'idle', synced: false, full: undefined, tooBig: undefined, lost: undefined, refused: undefined };

/** The open shared document's connection; light on purpose, so the top bar reads it without loading Yjs. */
export const useSync = create<SyncState>()(() => IDLE_SYNC);

export type ReadOnlyRole = Extract<DocRole, 'view' | 'comment'>;

export const isReadOnlyRole = (role: DocRole | undefined): role is ReadOnlyRole => role === 'view' || role === 'comment';

export const accessOf = (role: DocRole): DocAccess => (isReadOnlyRole(role) ? role : 'edit');

/** Who may share a document and delete it: its owner, or every editor on a local server (the server's AccessService.manager). */
export const canManage = (role: DocRole | undefined, mode: Mode | undefined): boolean => role === 'owner' || (mode === 'local' && role === 'edit');

/** The socket retries with «connecting» while the server is down: once offline, only a real connection ends it. */
export const nextStatus = (prev: SyncStatus, next: SyncStatus): SyncStatus => (prev === 'offline' && next === 'connecting' ? prev : next);

/** What the save chip of a shared document says: «offline» when the server has every local change but cannot be reached. */
export type CollabSaveView = SaveState | 'offline';

export const collabSaveView = (save: SaveState, status: SyncStatus): CollabSaveView => (save === 'saved' && status === 'offline' ? 'offline' : save);
