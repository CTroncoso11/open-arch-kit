import { alphaOf, opaqueHex, withAlpha } from 'oak-format/engine/specs/color.js';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const CHECKS = 'repeating-conic-gradient(#b9b1a8 0 25%, #fff 0 50%) 0 0 / 10px 10px';

/** The background of a sample: squares under a colour that lets see through it. */
export const sampleOf = (hex: string): string => `linear-gradient(${hex}, ${hex}), ${CHECKS}`;

const TRACK =
  '[&::-webkit-slider-runnable-track]:h-2.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:[background:var(--track)] [&::-moz-range-track]:h-2.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:[background:var(--track)]';
const THUMB =
  '[&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-[8px_8px_8px_3px] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-ember [&::-webkit-slider-thumb]:shadow-isle [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-[8px_8px_8px_3px] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-ember';

/** How much a colour covers, from nothing to all. */
export function AlphaBar({ label, hex, onChange }: { label: string; hex: string; onChange: (hex: string) => void }) {
  const solid = opaqueHex(hex);
  const percent = Math.round(alphaOf(hex) * 100);
  const track: Record<string, string> = { '--track': `linear-gradient(90deg, transparent, ${solid}), ${CHECKS}` };
  return (
    <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted">
      <span aria-hidden>{shellTexts().colors.opacity}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={percent}
        aria-label={shellTexts().colors.opacityOf(label)}
        aria-valuetext={`${percent}%`}
        onChange={(e) => onChange(withAlpha(solid, e.currentTarget.valueAsNumber / 100))}
        style={track}
        className={`h-7 min-w-0 flex-1 cursor-pointer touch-none appearance-none rounded-lg bg-transparent focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:h-11 ${TRACK} ${THUMB}`}
      />
      <span aria-hidden className="w-9 flex-none text-right tabular-nums text-ink">
        {percent}%
      </span>
    </div>
  );
}
