import { collabTexts } from '../../../../src/i18n/collab.ts';
import { cloud } from '../../api/cloud';
import { useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { leaveSession } from './state';
import { useAction } from './useAction';

/** Deletes the account of who signed in with Google: what goes, what stays, and the last question. */
export function AccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = collabTexts().deleteAccount;
  const { busy, error, setError, run } = useAction();
  const close = (): void => {
    if (busy) return;
    setError('');
    onClose();
  };
  const remove = (): void => {
    void run(async () => {
      await cloud.deleteAccount();
      onClose();
      leaveSession();
      useUi.getState().notify(t.done);
    });
  };
  return (
    <Dialog open={open} onClose={close} labelledBy="accountttl" className="w-[min(440px,calc(100vw-24px))]">
      <div className="flex max-h-[calc(100dvh-48px)] flex-col gap-3 overflow-auto px-5 pt-[18px] pb-4">
        <h2 id="accountttl" className="text-[15px] font-bold text-navy">
          {t.title}
        </h2>
        <ul className="flex list-disc flex-col gap-1.5 pl-4 text-xs leading-normal text-ink">
          {t.what.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="text-xs font-bold text-risk">{t.noWayBack}</p>
        {error && (
          <p role="alert" className="text-xs text-risk">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button autoFocus onClick={close}>
            {collabTexts().common.cancel}
          </Button>
          <Button variant="danger" aria-disabled={busy} onClick={() => (busy ? undefined : remove())}>
            {t.confirm}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
