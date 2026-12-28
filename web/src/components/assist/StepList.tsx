import { useState } from 'react';
import type { AssistStep } from '../../store/assist';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import { TOUCH_TARGET } from '../ui/Button';
import { Glyph } from '../ui/Glyph';
import { Line } from './marks';

/** The steps in sight while it works; the ones before are folded. */
const LAST = 3;

export const WORKING = <span aria-hidden className="m-[3px] block size-2 flex-none animate-pulse rounded-full bg-brand motion-reduce:animate-none" />;

const MARKS: Record<AssistStep['state'], typeof WORKING> = {
  running: WORKING,
  done: <Line name="check" className="size-3.5 text-ok" />,
  failed: <Line name="alert" className="size-3.5 text-prop" />,
};

export const stepText = ({ kind, state, detail }: AssistStep): string => {
  const said = collabTexts().assist.steps[kind][state];
  return detail ? `${said} · ${detail}` : said;
};

interface StepListProps {
  steps: readonly AssistStep[];
  isWorking: boolean;
}

/** What the assistant did, in plain words: the last steps while it works, and only how many when it ends. */
export function StepList({ steps, isWorking }: StepListProps) {
  const t = collabTexts().assist;
  const [open, setOpen] = useState(false);
  // One step alone behind a button would take the same room as the button.
  const folded = !isWorking ? steps.length : steps.length > LAST + 1 ? steps.length - LAST : 0;
  const shown = open ? steps : steps.slice(folded);
  return (
    <div className="flex flex-col items-start gap-1.5 empty:hidden">
      {folded > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`-ml-1 flex cursor-pointer items-center gap-0.5 rounded-lg pr-1.5 text-[11px] leading-6 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand ${TOUCH_TARGET} pointer-coarse:-my-2 pointer-coarse:text-[13px]`}
        >
          <Glyph name="chevron" className={`size-4 transition-transform duration-200 motion-reduce:transition-none ${open ? '' : '-rotate-90'}`} />
          {isWorking ? t.earlierSteps(folded) : t.allSteps(folded)}
        </button>
      )}
      {shown.length > 0 && (
        <ol className="flex w-full flex-col gap-1.5">
          {shown.map((step) => {
            // Who stops it leaves a step in the middle.
            const now = step.state === 'running' && !isWorking ? { ...step, state: 'failed' as const } : step;
            return (
              <li key={step.id} data-step={now.state} className={`flex items-start gap-1.5 text-xs leading-4 pointer-coarse:text-[13px] ${now.state === 'running' ? 'text-ink' : 'text-muted'}`}>
                <span className="mt-px flex-none">{MARKS[now.state]}</span>
                <span className="line-clamp-3 min-w-0 break-words">{stepText(now)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
