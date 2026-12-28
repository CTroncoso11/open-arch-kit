import { useId } from 'react';
import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { HeatTimes } from '../../../export/variant';

/** The instant of a heat map. */
export function MomentSlider({ heat: { column, moments }, value, onChange }: { heat: HeatTimes; value: number; onChange: (index: number) => void }) {
  const id = useId();
  const shown = String(moments[value] ?? '');
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-navy">
      <label htmlFor={id}>{playTexts().stage.moment(column)}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={moments.length - 1}
        step={1}
        value={value}
        aria-valuetext={shown}
        onChange={(e) => onChange(e.currentTarget.valueAsNumber)}
        className="h-7 min-w-[120px] flex-1 cursor-pointer accent-action focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:h-11"
      />
      <output htmlFor={id} className="min-w-10 font-bold tabular-nums">
        {shown}
      </output>
    </div>
  );
}
