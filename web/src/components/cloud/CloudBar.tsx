import { lazy, useEffect } from 'react';
import { whenIdle } from '../../hooks/when-idle';
import { isReadOnlyRole } from '../../sync/status';
import { closeCloudDialog, useCloudDialog, useDocRole } from './doc-actions';
import { useCloud } from './state';
import { LoadWhen } from '../ui/LoadWhen';

const loadShareDialog = () => import('./ShareDialog');
const ShareDialog = lazy(() => loadShareDialog().then((m) => ({ default: m.ShareDialog })));
const loadTokensDialog = () => import('./TokensDialog');
const TokensDialog = lazy(() => loadTokensDialog().then((m) => ({ default: m.TokensDialog })));
const loadLogoutDialog = () => import('./LogoutDialog');
const LogoutDialog = lazy(() => loadLogoutDialog().then((m) => ({ default: m.LogoutDialog })));
const loadAccountDialog = () => import('./AccountDialog');
const AccountDialog = lazy(() => loadAccountDialog().then((m) => ({ default: m.AccountDialog })));
const loadVersionsPanel = () => import('./VersionsPanel');
const VersionsPanel = lazy(() => loadVersionsPanel().then((m) => ({ default: m.VersionsPanel })));

/** They come when the browser is idle, so that they open also when the server is gone. */
const loadDialogs = (): void => void Promise.all([loadShareDialog(), loadTokensDialog(), loadLogoutDialog(), loadAccountDialog(), loadVersionsPanel()]).catch(() => undefined);

/** The share, versions, tokens, logout and account dialogs, mounted once, each from the first time it opens. */
export function CloudDialogs() {
  const open = useCloudDialog((s) => s.open);
  const docId = useCloud((s) => s.current?.id);
  const role = useDocRole();
  useEffect(() => whenIdle(loadDialogs), []);
  return (
    <>
      {docId && (
        <LoadWhen when={open === 'share'}>
          <ShareDialog open={open === 'share'} onClose={closeCloudDialog} docId={docId} />
        </LoadWhen>
      )}
      {docId && (
        <LoadWhen when={open === 'versions'}>
          <VersionsPanel open={open === 'versions'} onClose={closeCloudDialog} docId={docId} readOnly={!role || isReadOnlyRole(role)} />
        </LoadWhen>
      )}
      <LoadWhen when={open === 'tokens'}>
        <TokensDialog open={open === 'tokens'} onClose={closeCloudDialog} />
      </LoadWhen>
      <LoadWhen when={open === 'logout'}>
        <LogoutDialog open={open === 'logout'} onClose={closeCloudDialog} />
      </LoadWhen>
      <LoadWhen when={open === 'account'}>
        <AccountDialog open={open === 'account'} onClose={closeCloudDialog} />
      </LoadWhen>
    </>
  );
}
