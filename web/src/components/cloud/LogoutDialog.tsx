import { useEffect } from 'react';
import { cloud } from '../../api/cloud';
import { errorText } from '../../api/errors';
import { downloadDocument } from '../../export/actions';
import { useUi } from '../../store/ui';
import { useMode } from '../../sync/mode';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { logout, signInToKeep, useCloud } from './state';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { panelTexts } from 'oak-format/engine/i18n/panel.js';

/** A guest cannot come back as the same guest: leaving loses every document, so say so and offer to keep them. */
export function LogoutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const owned = useCloud((s) => s.docs.filter((d) => d.role === 'owner').length);
  const current = useCloud((s) => s.current);
  const google = useMode((s) => s.google);
  const t = collabTexts().logout;
  const common = collabTexts().common;

  useEffect(() => {
    if (open) void useCloud.getState().refresh();
  }, [open]);

  const keep = (): void => {
    if (current) signInToKeep(current.id);
    else location.assign(cloud.googleUrl);
  };

  const download = (): void => {
    try {
      downloadDocument('json');
    } catch (err) {
      useUi.getState().notify(panelTexts().export.failed(errorText(err)), 'bad');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} labelledBy="logoutttl" className="w-[min(400px,calc(100vw-24px))]">
      <div className="flex flex-col gap-3 px-5 pt-[18px] pb-4">
        <h2 id="logoutttl" className="text-[15px] font-bold text-navy">
          {t.title}
        </h2>
        <p className="text-xs leading-normal text-muted">
          {t.warning(owned)}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button autoFocus onClick={onClose}>
            {common.cancel}
          </Button>
          {current && (
            <Button onClick={download}>{common.downloadCopyJson}</Button>
          )}
          {google && (
            <Button variant="primary" onClick={keep}>
              {t.signIn}
            </Button>
          )}
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              void logout();
            }}
          >
            {common.exit}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
