import type { Finding } from 'oak-format/engine/visual-lint/types.js';
import { reviewTexts } from '../../../../src/i18n/review-panel.ts';
import { Button } from '../ui/Button';
import { activeFindings, namesOf, useReview, type Proposal } from './store';

type Left = NonNullable<Proposal['result']>['left'][number];

/** What stays wrong and why. A line placed by hand stays as it is until a person says the contrary. */
function LeftList({ left, findings }: { left: readonly Left[]; findings: readonly Finding[] }) {
  const t = reviewTexts().proposal;
  const reasons = [...new Set(left.map(({ reason }) => reason))];
  const { propose } = useReview.getState();
  return (
    <ul className="flex flex-col gap-1.5">
      {reasons.map((reason) => (
        <li key={reason} className="flex flex-col items-start gap-1">
          {t.reasons[reason]}
          {reason === 'manual' &&
            left
              .filter((one) => one.reason === 'manual')
              .map(({ key }) => {
                const own = findings.find((f) => f.key === key);
                const names = own ? namesOf(own) : '';
                return (
                  <Button key={key} aria-label={t.relayOf(names)} className="h-auto min-h-7 py-1 text-left !whitespace-normal" onClick={() => void propose(key, { withManual: true })}>
                    {left.length > 1 ? t.relayOf(names) : t.relay}
                  </Button>
                );
              })}
        </li>
      ))}
    </ul>
  );
}

/** The fix that was found, before anybody applies it. */
export function ProposalCard() {
  const proposal = useReview((s) => s.proposal);
  if (!proposal) return null;
  const t = reviewTexts().proposal;
  const { status, result, isAgain } = proposal;
  const { apply, dismiss } = useReview.getState();
  const hasPatch = result?.patch !== undefined;
  const [before, after] = [activeFindings(result?.before), activeFindings(result?.after)];
  return (
    <section aria-label={t.title} className="mx-3.5 my-2 flex flex-col gap-2 rounded border border-line bg-soft px-2.5 py-2 text-xs leading-4 text-ink">
      <div role="status" className="flex flex-col gap-1">
        {status === 'searching' && <span>{t.searching}</span>}
        {status === 'error' && <span className="text-risk">{t.failed}</span>}
        {result && (
          <>
            {isAgain && <span>{t.again}</span>}
            <b>{hasPatch ? t.counts(before.length, after.length) : t.none}</b>
            {hasPatch && <span className="break-words">{t.changes(result.changed.join(', '))}</span>}
          </>
        )}
      </div>
      {result && result.left.length > 0 && (
        <div>
          {hasPatch && <span className="text-muted">{t.left(result.left.length)}</span>}
          <LeftList left={result.left} findings={before} />
        </div>
      )}
      <div className="flex justify-end gap-1.5">
        <Button onClick={dismiss}>{status === 'searching' || hasPatch ? t.cancel : t.close}</Button>
        {hasPatch && (
          <Button variant="primary" onClick={() => void apply()}>
            {t.apply}
          </Button>
        )}
      </div>
    </section>
  );
}
