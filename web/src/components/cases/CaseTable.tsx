import { casesPanelTexts } from '../../../../src/i18n/cases-panel.ts';
import { scoreOf } from 'oak-format/engine/player/stage.js';
import type { CaseResult } from 'oak-format/engine/player/programs.js';
import { verdictOf } from 'oak-format/engine/player/words.js';
import { VerdictIcon } from '../canvas/player/CaseBar';

interface TableCase {
  id: string;
  title?: string;
  expect?: string | number;
}

interface CaseTableProps {
  cases: readonly TableCase[];
  results: ReadonlyMap<string, CaseResult>;
  chosen?: string | undefined;
  /** Said of a case without a result. */
  pending?: (id: string) => string;
}

const CELL = 'px-2.5 py-2 text-left align-top break-words';

/** What each case had to answer and what it did. */
export function CaseTable({ cases, results, chosen, pending }: CaseTableProps) {
  const t = casesPanelTexts().table;
  const steps = cases.map((item) => ({ ...item, steps: [] }));
  const { good, count } = scoreOf(steps, results);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="max-h-52 overflow-x-hidden overflow-y-auto rounded-[15px] bg-ink/6">
        <table aria-label={t.label} className="w-full table-fixed border-collapse text-[13px] leading-tight text-ink">
          <thead>
            <tr>
              {[t.name, t.expect, t.got].map((name, i) => (
                <th key={name} scope="col" className={`${CELL} text-[12px] font-bold text-muted ${['', 'w-[27%]', 'w-[38%]'][i]}`}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {steps.map((item) => {
              const result = results.get(item.id);
              const verdict = verdictOf(item, result);
              return (
                <tr key={item.id} className={`border-t border-ink/8 ${item.id === chosen ? 'bg-ink/8 font-bold' : ''}`}>
                  <th scope="row" className={`${CELL} font-[inherit]`}>
                    {item.title ?? item.id}
                  </th>
                  <td className={`${CELL} ${item.expect === undefined ? 'text-muted' : ''}`}>{item.expect ?? t.nothing}</td>
                  <td className={CELL}>
                    <span className="flex min-w-0 items-start gap-1">
                      {verdict && <VerdictIcon isGood={verdict.isGood} />}
                      {verdict && <span className="sr-only">{verdict.mark}: </span>}
                      <span className={`min-w-0 ${result?.answer === undefined ? 'text-muted' : ''}`}>{result ? (result.answer ?? t.noAnswer) : (pending?.(item.id) ?? t.pending)}</span>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {count > 0 && <p className="m-0 text-[13px] font-bold text-ink">{good === count ? t.all(count) : t.some(good, count)}</p>}
    </div>
  );
}
