import { useState } from 'react';
import { bodiesPanelTexts } from '../../../../src/i18n/bodies-panel.ts';
import type { BodyChange } from '../../../../src/model/data/body/diff.ts';
import { MASK } from './body-view';
import { ShowMore } from './ShowMore';

const PAGE = 100;

const MARKS: Readonly<Record<BodyChange['kind'], { sign: string; tone: string }>> = {
  new: { sign: '+', tone: 'bg-[#eef7ea] text-[#3f7a2b]' },
  gone: { sign: '−', tone: 'bg-risk-soft text-risk' },
  other: { sign: '~', tone: 'bg-prop-soft text-prop' },
};

export function BodyChanges({ changes, revealed }: { changes: readonly BodyChange[]; revealed: boolean }) {
  const texts = bodiesPanelTexts();
  const [limit, setLimit] = useState(PAGE);
  if (changes.length === 0) return <p className="m-0 p-3 text-xs text-muted">{texts.noChanges}</p>;
  return (
    <div className="flex flex-col gap-1 p-2">
      <p className="m-0 text-[11px] text-muted">{texts.changes(changes.length)}</p>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {changes.slice(0, limit).map((change) => {
          const mark = MARKS[change.kind];
          const value = (text: string): string => (change.private && !revealed ? MASK : text.slice(0, 300));
          return (
            <li key={`${change.kind} ${change.path}`} data-change={change.kind} className="rounded border border-line p-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded px-1.5 text-[11px] font-bold ${mark.tone}`}>
                  <span aria-hidden>{mark.sign} </span>
                  {texts.kinds[change.kind]}
                </span>
                <code className="min-w-0 break-all font-mono">{change.path}</code>
              </div>
              {change.before !== undefined && (
                <p className="m-0 mt-1 flex gap-1.5 font-mono break-all">
                  <span className="flex-none font-sans text-muted">{texts.before}</span>
                  <del className="min-w-0 text-muted no-underline">{value(change.before)}</del>
                </p>
              )}
              {change.after !== undefined && (
                <p className="m-0 mt-0.5 flex gap-1.5 font-mono break-all">
                  <span className="flex-none font-sans text-muted">{texts.after}</span>
                  <span className="min-w-0">{value(change.after)}</span>
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <ShowMore rest={changes.length - limit} onClick={() => setLimit(limit + PAGE * 5)} />
    </div>
  );
}
