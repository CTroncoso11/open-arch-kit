import { useState } from 'react';
import { errorText } from '../../api/errors';
import { packages, type ReviewDecision, type ReviewRow } from '../../api/packages';
import { useUi } from '../../store/ui';
import { communityTexts } from '../../../../src/i18n/community.ts';
import { Button } from '../ui/Button';
import { INPUT } from '../ui/TextInput';
import { ConfirmRow } from '../cloud/ConfirmRow';
import { pkgHash } from '../cloud/route';
import { updatedLabel } from '../cloud/state';
import { CAPTION } from '../ui/Field';
import { EMPTY_BOX, TAG, TEXT_LINK } from './look';

interface ReviewListProps {
  rows: readonly ReviewRow[];
  onChanged: () => void;
}

/** The reports that a reviewer sees, with leave, hide and block for each package. */
export function ReviewList({ rows, onChanged }: ReviewListProps) {
  const t = communityTexts();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [error, setError] = useState('');
  /** The package whose author is about to be blocked. */
  const [blocking, setBlocking] = useState<string>();

  if (rows.length === 0) return <p className={EMPTY_BOX}>{t.review.empty}</p>;

  const decide = async (row: ReviewRow, decision: ReviewDecision): Promise<void> => {
    const id = `${row.package.owner}/${row.package.name}`;
    setBusy(id);
    setError('');
    try {
      await packages.decide(row.package.owner, row.package.name, decision, reasons[id] ?? '');
      setReasons((old) => ({ ...old, [id]: '' }));
      useUi.getState().notify(t.review.decided(t.review.decision[decision], id));
      setBlocking(undefined);
      onChanged();
    } catch (err) {
      setError(t.review.failed(errorText(err)));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p role="alert" className="text-xs text-risk">
          {error}
        </p>
      )}
      <ul aria-label={t.review.title} className="flex flex-col gap-2">
        {rows.map((row) => {
          const id = `${row.package.owner}/${row.package.name}`;
          const disabled = busy === id;
          return (
            <li key={id} className="flex flex-col gap-2 rounded-md border border-line bg-white px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 wrap-anywhere">
                <a href={pkgHash(row.package.owner, row.package.name)} className={TEXT_LINK}>
                  {row.package.title}
                </a>
                <span className="font-mono text-[11px] text-muted">{id}</span>
                <span className="text-[11px] text-muted">{t.card.by(row.package.author)}</span>
                <span className={`${TAG} ${row.hidden ? 'bg-risk-soft text-risk' : 'bg-soft'}`}>{row.hidden ? t.review.hidden : t.review.visible}</span>
              </div>
              <ul className="flex flex-col gap-1 text-xs">
                {row.reports.map((report, index) => (
                  <li key={`${report.createdAt}-${index}`} className="rounded-sm bg-soft px-2 py-1.5 leading-normal wrap-anywhere">
                    <b>{t.report.reasons[report.reason]}</b>
                    {report.text && <span>: {report.text}</span>}
                    <span className="ml-1.5 text-[11px] whitespace-nowrap text-muted">{updatedLabel(report.createdAt)}</span>
                  </li>
                ))}
              </ul>
              {row.answer !== null && <p className="text-xs leading-normal text-ink wrap-anywhere">{t.review.answer(row.answer)}</p>}
              <label className="flex flex-col gap-1">
                <span className={CAPTION}>{t.review.reasonLabel}</span>
                <input
                  type="text"
                  value={reasons[id] ?? ''}
                  onChange={(e) => setReasons((old) => ({ ...old, [id]: e.target.value }))}
                  placeholder={t.review.reasonPlaceholder}
                  className={`${INPUT} py-1`}
                />
              </label>
              <div className="flex flex-wrap gap-1.5">
                <Button disabled={disabled} onClick={() => void decide(row, 'leave')}>
                  {t.review.leave}
                </Button>
                <Button disabled={disabled} onClick={() => void decide(row, 'hide')}>
                  {t.review.hide}
                </Button>
                <Button variant="danger" disabled={disabled} aria-expanded={blocking === id} onClick={() => setBlocking(id)}>
                  {t.review.block}
                </Button>
              </div>
              {blocking === id && (
                <ConfirmRow label={t.review.block} confirm={t.review.confirmBlock} danger busy={disabled} onCancel={() => setBlocking(undefined)} onConfirm={() => void decide(row, 'block')}>
                  {t.review.blockQuestion(row.package.owner)}
                </ConfirmRow>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
