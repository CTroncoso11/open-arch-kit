import { isReadOnlyRole } from '../../sync/status';
import { closeCloudDialog, useCloudDialog, useDocRole } from './doc-actions';
import { AccountDialog } from './AccountDialog';
import { LogoutDialog } from './LogoutDialog';
import { ShareDialog } from './ShareDialog';
import { useCloud } from './state';
import { TokensDialog } from './TokensDialog';
import { VersionsPanel } from './VersionsPanel';

/** The share, versions, tokens, logout and account dialogs, mounted once. */
export function CloudDialogs() {
  const open = useCloudDialog((s) => s.open);
  const docId = useCloud((s) => s.current?.id);
  const role = useDocRole();
  return (
    <>
      {docId && <ShareDialog open={open === 'share'} onClose={closeCloudDialog} docId={docId} />}
      {docId && <VersionsPanel open={open === 'versions'} onClose={closeCloudDialog} docId={docId} readOnly={!role || isReadOnlyRole(role)} />}
      <TokensDialog open={open === 'tokens'} onClose={closeCloudDialog} />
      <LogoutDialog open={open === 'logout'} onClose={closeCloudDialog} />
      <AccountDialog open={open === 'account'} onClose={closeCloudDialog} />
    </>
  );
}
