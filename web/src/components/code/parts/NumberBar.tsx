import { useEffect, useRef } from 'react';
import { codePartsTexts } from '../../../../../src/i18n/code-parts.ts';
import { Glyph } from '../../ui/Glyph';
import { typedNumber } from '../../ui/NumberSlider';
import { KEEPS_FOCUS } from './keep-focus';

const STEP_BUTTON =
  'grid size-11 flex-none cursor-pointer place-items-center rounded-[14px] border border-line bg-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand active:enabled:bg-ember active:enabled:text-on-ember disabled:cursor-default disabled:opacity-35';

const SLIDER =
  'h-11 min-w-0 flex-1 cursor-pointer touch-none appearance-none rounded-lg bg-transparent focus-visible:outline-2 focus-visible:outline-brand [&::-moz-range-thumb]:size-[26px] [&::-moz-range-thumb]:rounded-[10px_10px_10px_4px] [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-ember [&::-moz-range-track]:h-2 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-line [&::-webkit-slider-runnable-track]:h-2 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-line [&::-webkit-slider-thumb]:-mt-2.5 [&::-webkit-slider-thumb]:size-7 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-[10px_10px_10px_4px] [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-ember [&::-webkit-slider-thumb]:shadow-isle';

interface NumberBarProps {
  /** What the number is, as `Duración`. */
  label: string;
  /** The value as it is read, with its unit. */
  text: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** While it moves. */
  onChange: (value: number) => void;
  /** When it is let go, and after each press of a button or a key. */
  onEnd: (value: number) => void;
}

/** The number at the caret, to try it without writing. */
export function NumberBar({ label, text, value, min, max, step, onChange, onEnd }: NumberBarProps) {
  const texts = codePartsTexts();
  const slider = useRef<HTMLInputElement>(null);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    const el = slider.current;
    if (!el) return;
    // React reports each move as a change; only the event of the browser tells that the slider was let go.
    const done = (): void => end.current(el.valueAsNumber);
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  const press = (by: number): void => {
    const next = typedNumber((value + by).toFixed(3), min, max);
    if (next === undefined) return;
    onChange(next);
    onEnd(next);
  };
  return (
    <div role="group" aria-label={label} className="flex flex-none items-center gap-2 bg-soft px-2.5 py-[7px] text-ink">
      <p className="w-[92px] flex-none text-[13.5px] leading-tight text-muted">
        {label}
        <b className="block font-mono text-base text-ink tabular-nums">{text}</b>
      </p>
      <button type="button" aria-label={texts.less} disabled={value <= min} {...KEEPS_FOCUS} onClick={() => press(-step)} className={STEP_BUTTON}>
        <Glyph name="minus" />
      </button>
      <input ref={slider} type="range" aria-label={label} aria-valuetext={text} min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.currentTarget.valueAsNumber)} className={SLIDER} />
      <button type="button" aria-label={texts.more} disabled={value >= max} {...KEEPS_FOCUS} onClick={() => press(step)} className={STEP_BUTTON}>
        <Glyph name="add" />
      </button>
    </div>
  );
}
