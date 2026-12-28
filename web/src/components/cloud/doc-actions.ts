import { create } from 'zustand';
import type { DocRole } from '../../api/cloud';
import { useMode } from '../../sync/mode';
import { useSync } from '../../sync/status';
import type { SiteId } from './connectors/sites';
import { managesDoc, useCloud } from './state';

/* What the bars and the menus need to know of a shared document, without the dialogs: the file server never downloads those. */

export type CloudDialog = 'share' | 'versions' | 'tokens' | 'logout' | 'account';

interface OpenDialog {
  open: CloudDialog | undefined;
  /** «Compartir» opens on this connector. */
  site?: SiteId;
}

/** Which collaboration dialog is open. */
export const useCloudDialog = create<OpenDialog>()(() => ({ open: undefined }));

export const openCloudDialog = (open: CloudDialog, site?: SiteId): void => useCloudDialog.setState({ open, site });
export const closeCloudDialog = (): void => useCloudDialog.setState({ open: undefined, site: undefined });

/** A dialog belongs to the document it was opened on: going to another one (a link, back/forward) closes it. */
useCloud.subscribe((s, prev) => {
  if (s.current?.id !== prev.current?.id) closeCloudDialog();
});

/** The open document's role: the live session's, else the list's. */
export function useDocRole(): DocRole | undefined {
  const live = useSync((s) => s.role);
  const listed = useCloud((s) => s.current?.role);
  return live ?? listed;
}

export interface DocAccessView {
  /** A shared document is open. */
  isOpen: boolean;
  /** Its owner, an admin of its team, or anyone in local mode. */
  canShare: boolean;
  offline: boolean;
}

export function useDocAccess(): DocAccessView {
  const role = useDocRole();
  const mode = useMode((s) => s.mode);
  const offline = useSync((s) => s.status === 'offline');
  const isOpen = useCloud((s) => s.current !== undefined);
  const teamId = useCloud((s) => s.current?.team?.id);
  const teams = useCloud((s) => s.teams);
  return { isOpen, canShare: isOpen && managesDoc(role, teamId, teams, mode), offline };
}
