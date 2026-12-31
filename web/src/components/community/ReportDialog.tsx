import { useEffect, useState, type FormEvent } from 'react';
import { REPORT_REASONS, packages, type PackageSummary, type ReportReason } from '../../api/packages';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { useUi } from '../../store/ui';
import { useAction } from '../cloud/useAction';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { CAPTION } from '../ui/Field';
import { Select } from '../ui/Select';
import { INPUT } from '../ui/TextInput';
import { useRestoreFocus } from './useRestoreFocus';

interface ReportDialogProps {
  open: boolean;
  onClose: () => void;
  package: Pick<PackageSummary, 'owner' | 'name' | 'title'>;
  linkKey?: string | undefined;
}

/** One reason from the list and a text: reports go to the reviewers of Oak. */
export function ReportDialog({ open, onClose, package: pkg, linkKey }: ReportDialogProps) {
  const t = communityTexts();
  const { busy, error, setError, run } = useAction();
  const [reason, setReason] = useState<ReportReason>('copied');
  const [text, setText] = useState('');
  useRestoreFocus(open);

  useEffect(() => {
    if (!open) return;
    setReason('copied');
    setText('');
    setError('');
  }, [open, setError]);

  const close = (): void => {
    if (!busy) onClose();
  };

  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (busy) return;
    void run(async () => {
      await packages.report(pkg.owner, pkg.name, { reason, text: text.trim() }, linkKey);
      useUi.getState().notify(t.report.sent);
      onClose();
    });
  };

  return (
    <Dialog open={open} onClose={close} labelledBy="reportttl" className="w-[min(440px,calc(100vw-24px))]">
      <form onSubmit={submit} className="flex max-h-[calc(100dvh-48px)] flex-col">
        <header className="flex flex-col gap-0.5 border-b border-line px-5 pt-[18px] pb-3">
          <h2 id="reportttl" tabIndex={-1} data-autofocus className="text-[15px] font-bold text-navy outline-none">
            {t.report.title}
          </h2>
          <p className="line-clamp-2 text-xs leading-normal text-muted wrap-anywhere">
            {pkg.title} <span className="font-mono">({pkg.owner}/{pkg.name})</span>
          </p>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 py-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="reportreason" className={CAPTION}>
              {t.report.reason}
            </label>
            <Select
              id="reportreason"
              value={reason}
              options={REPORT_REASONS.map((value) => ({ value, label: t.report.reasons[value] }))}
              onChange={(value) => {
                const next = REPORT_REASONS.find((known) => known === value);
                if (next) setReason(next);
              }}
              className="py-1"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="reporttext" className={CAPTION}>
              {t.report.text}
            </label>
            <textarea
              id="reporttext"
              rows={3}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.report.textPlaceholder}
              className={`${INPUT} min-h-[70px] resize-y leading-[1.45]`}
            />
          </div>
          {error && (
            <p role="alert" className="text-xs text-risk wrap-anywhere">
              {t.report.failed(error)}
            </p>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3">
          <Button onClick={close} disabled={busy}>
            {t.common.cancel}
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? t.report.sending : t.report.submit}
          </Button>
        </footer>
      </form>
    </Dialog>
  );
}
