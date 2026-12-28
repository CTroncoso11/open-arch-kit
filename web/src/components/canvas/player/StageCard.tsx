import { useEffect, useId, useRef, useState } from 'react';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { DiagramScenario } from 'oak-format/engine/scene/index.js';
import type { Stage, StageState } from 'oak-format/engine/player/stage.js';
import { islePlayerTexts } from '../../../../../src/i18n/isle-player.ts';
import { CaseExport } from '../../../export/CaseExport';
import type { HeatTimes } from '../../../export/variant';
import { MIN_HEIGHT, useUi } from '../../../store/ui';
import { CaseTable } from '../../cases/CaseTable';
import { Glyph } from '../../ui/Glyph';
import { controlClass } from '../../ui/Isle';
import { CaseBar } from './CaseBar';
import { MomentSlider } from './MomentSlider';
import { OverDock } from './PlayerNotes';
import { StageStatus } from './StageStatus';

interface StageCardProps {
  stage: Stage | undefined;
  state: StageState | undefined;
  cases: readonly DiagramScenario[];
  heat: HeatTimes | undefined;
  moment: number;
  onMoment: (index: number) => void;
  /** Its height, for the drawing to leave it its place. */
  onHeight: (height: number) => void;
}

/** What a person can choose of a drawing that is touched: the instant, the cases, how they went and their files. */
export function StageCard({ stage, state, cases, heat, moment, onMoment, onHeight }: StageCardProps) {
  // A phone on its side has no height for it: only the line that says what goes on.
  const [isOpen, setOpen] = useState(() => useUi.getState().viewportHeight >= MIN_HEIGHT);
  const card = useRef<HTMLDivElement>(null);
  const bodyId = useId();
  const t = playTexts().stage;
  const texts = islePlayerTexts();
  const isReady = stage !== undefined && state !== undefined;
  const hasOptions = heat !== undefined || cases.length > 0;
  const isShown = isReady || hasOptions;

  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const measure = (): void => onHeight(el.offsetHeight);
    measure();
    if (typeof ResizeObserver !== 'function') return () => onHeight(0);
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => {
      sizes.disconnect();
      onHeight(0);
    };
  }, [isShown, onHeight]);

  if (!isShown) return null;
  const chosen = state?.showing.kind === 'case' ? state.showing.id : undefined;
  const canReset = state?.showing.kind === 'tap' || state?.showing.kind === 'case';
  return (
    <OverDock>
      <div ref={card} className={`flex max-h-[min(38vh,340px)] w-full animate-grow flex-col rounded-[18px] bg-white text-ink shadow-isle ${hasOptions ? 'max-w-[640px]' : 'max-w-max'}`}>
        <div className="flex min-h-12 flex-none items-center gap-2 py-1 pr-1.5 pl-4">
          {isReady && <StageStatus stage={stage} state={state} />}
          {isReady && canReset && (
            <button type="button" onClick={() => stage.reset()} className={controlClass('isle', false, 'text-xs')}>
              {t.reset}
            </button>
          )}
          {hasOptions && (
            <button type="button" aria-expanded={isOpen} aria-controls={bodyId} aria-label={isOpen ? texts.less : texts.more} data-tip={isOpen ? texts.less : texts.more} onClick={() => setOpen(!isOpen)} className={controlClass('isle', false, 'ml-auto')}>
              <Glyph name="chevron" className={`size-5 transition-[rotate] duration-[260ms] ease-grow ${isOpen ? '' : 'rotate-180'}`} />
            </button>
          )}
        </div>
        {hasOptions && (
          <div id={bodyId} hidden={!isOpen} className="flex min-h-0 [&[hidden]]:hidden flex-col gap-2 overflow-y-auto overscroll-contain px-4 pb-3 [scrollbar-width:thin] [&_button]:rounded-xl [&_select]:rounded-xl">
            {heat && <MomentSlider heat={heat} value={moment} onChange={onMoment} />}
            {isReady && cases.length > 0 && <CaseBar stage={stage} state={state} />}
            {isReady && stage.cases.length > 1 && (state.isAll || stage.cases.every(({ id }) => state.results.has(id))) && <CaseTable cases={stage.cases} results={state.results} chosen={chosen} />}
            {cases.length > 0 && <CaseExport cases={cases} chosen={chosen} />}
          </div>
        )}
      </div>
    </OverDock>
  );
}
