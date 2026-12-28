import type { AssistEntry } from '../../store/assist';
import { spendHint, spendText, spentOf } from './costs';

/** What a request, or all of them, took: small, with its explanation as a hint. */
export function Spend({ entries, what }: { entries: readonly Pick<AssistEntry, 'model' | 'usage'>[]; what: 'answer' | 'total' }) {
  const spent = spentOf(entries);
  if (!spent) return null;
  return (
    <span title={spendHint(spent, what)} className="cursor-help truncate text-muted tabular-nums">
      {spendText(spent)}
    </span>
  );
}
