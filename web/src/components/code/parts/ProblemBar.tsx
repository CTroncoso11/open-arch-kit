import type { Fix, Problem } from 'oak-format/engine/analysis/types.js';
import { codePartsTexts } from '../../../../../src/i18n/code-parts.ts';
import { Glyph } from '../../ui/Glyph';
import { fixLabel } from './fix-label';
import { KEEPS_FOCUS } from './keep-focus';

const BUTTON = 'min-h-10 cursor-pointer rounded-[14px] px-3.5 font-bold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand pointer-coarse:min-h-11';

interface ProblemBarProps {
  problem: Problem;
  /** Which one of them this is, from 0. */
  index: number;
  count: number;
  onFix: (fix: Fix) => void;
  onGo: () => void;
  onNext: () => void;
}

/** One problem at a time, with the tap that mends it. On a narrow screen the buttons go under the message, which is never cut. */
export function ProblemBar({ problem, index, count, onFix, onGo, onNext }: ProblemBarProps) {
  const texts = codePartsTexts();
  const fix = problem.fixes[0];
  const place = texts.count(index + 1, count);
  return (
    <div aria-live="polite" className={`flex flex-none flex-wrap items-center gap-x-2.5 gap-y-1.5 py-2 pr-2 pl-3.5 text-[15px] font-bold ${problem.isNotice ? 'bg-prop-soft text-prop' : 'bg-risk-soft text-risk'}`}>
      <span className="flex min-w-0 flex-[1_1_240px] items-center gap-2.5">
        <Glyph name="notice" className="size-[18px]" />
        <span className="min-w-0 leading-tight [overflow-wrap:anywhere]">{problem.message}</span>
      </span>
      <span className="ml-auto flex items-center gap-1.5">
        {fix ? (
          <button type="button" {...KEEPS_FOCUS} onClick={() => onFix(fix)} className={`${BUTTON} bg-ember text-on-ember`}>
            {fixLabel(fix)}
          </button>
        ) : (
          <button type="button" {...KEEPS_FOCUS} onClick={onGo} className={`${BUTTON} border-[1.5px] border-current`}>
            {texts.go}
          </button>
        )}
        {count > 1 && (
          <button type="button" aria-label={`${texts.next} (${place})`} {...KEEPS_FOCUS} onClick={onNext} className={`${BUTTON} flex items-center gap-1 px-2! text-[13px] whitespace-nowrap tabular-nums hover:bg-current/10`}>
            {place}
            <Glyph name="chevron" className="size-4 -rotate-90" />
          </button>
        )}
      </span>
    </div>
  );
}
