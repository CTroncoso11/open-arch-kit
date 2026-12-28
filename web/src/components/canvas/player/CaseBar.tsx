import { useState } from 'react';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import { HIDDEN, isPrivateName } from 'oak-format/engine/model/data/private.js';
import type { Stage, StageState } from 'oak-format/engine/player/stage.js';
import { caseTitle, verdictOf, type Verdict } from 'oak-format/engine/player/words.js';
import { Button } from '../../ui/Button';
import { Select } from '../../ui/Select';

export const VerdictIcon = ({ isGood }: Pick<Verdict, 'isGood'>) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className={`size-3.5 flex-none fill-none stroke-current stroke-[2.4] ${isGood ? 'text-ok' : 'text-risk'}`}>
    <path d={isGood ? 'M3 8.5l3.2 3.2L13 4.5' : 'M4 4l8 8M12 4l-8 8'} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

interface CaseBarProps {
  stage: Stage;
  state: StageState;
}

/** What a case starts with. A value with a private name waits for a press. */
function CaseData({ data }: { data: Readonly<Record<string, string | number | boolean | null>> }) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const t = playTexts().stage;
  return (
    <p className="m-0 flex flex-wrap items-center gap-1.5 text-xs text-muted">
      {t.data}
      {Object.entries(data).map(([name, value]) => {
        const isHidden = isPrivateName(name) && !seen.has(name);
        const chip = `rounded border border-line bg-soft px-1.5 py-0.5 text-navy`;
        const body = `${name}: ${isHidden ? HIDDEN : String(value)}`;
        return isHidden ? (
          <button key={name} type="button" aria-label={t.showValue(name)} title={t.showValue(name)} onClick={() => setSeen((old) => new Set(old).add(name))} className={`${chip} cursor-pointer font-[inherit] text-xs focus-visible:outline-2 focus-visible:outline-brand`}>
            {body}
          </button>
        ) : (
          <span key={name} className={chip}>
            {body}
          </span>
        );
      })}
    </p>
  );
}

/** The cases of a diagram: buttons, or a list on a phone. */
export function CaseBar({ stage, state: { showing, results, isAll } }: CaseBarProps) {
  const t = playTexts().stage;
  const { cases } = stage;
  const chosen = showing.kind === 'case' ? cases.find(({ id }) => id === showing.id) : undefined;
  return (
    <>
      <div role="group" aria-label={t.cases} className="flex flex-wrap items-center gap-1.5">
        <div className="min-w-0 flex-1 sm:hidden">
          <Select
            label={t.pickCase}
            value={chosen?.id ?? ''}
            blank={t.pickCase}
            options={cases.map((item) => {
              const verdict = verdictOf(item, results.get(item.id));
              return { value: item.id, label: `${caseTitle(item)}${verdict ? ` (${verdict.mark})` : ''}` };
            })}
            onChange={(id) => (id === '' ? stage.reset() : stage.playCase(id))}
          />
        </div>
        <div className="hidden flex-wrap gap-1.5 sm:flex">
          {cases.map((item) => {
            const verdict = verdictOf(item, results.get(item.id));
            return (
              <Button key={item.id} active={item === chosen} aria-pressed={item === chosen} aria-label={verdict ? `${caseTitle(item)}. ${verdict.mark}` : caseTitle(item)} title={verdict?.mark} onClick={() => stage.playCase(item.id)}>
                {verdict && (
                  <span className="rounded-full bg-white p-px">
                    <VerdictIcon isGood={verdict.isGood} />
                  </span>
                )}
                {caseTitle(item)}
              </Button>
            );
          })}
        </div>
        {cases.length > 1 && <Button onClick={() => (isAll ? stage.stopAll() : stage.playAll())}>{isAll ? t.stopAll : t.all}</Button>}
      </div>
      {chosen?.data && <CaseData key={chosen.id} data={chosen.data} />}
    </>
  );
}
