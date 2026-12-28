import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { TextInput } from './TextInput';

const texts = inspectorTexts().slider;

const clamp = (min: number, max: number, n: number): number => Math.min(max, Math.max(min, n));
/** Takes away the tail that adding steps leaves in a number. */
const tidy = (n: number): number => Number(n.toFixed(3));

/** The number a person wrote, inside the range; undefined for an empty box or something that is not a number. */
export function typedNumber(text: string, min: number, max: number): number | undefined {
  const n = Number(text);
  return text.trim() === '' || !Number.isFinite(n) ? undefined : clamp(min, max, n);
}

/** Whether what is written is already a number of the range: the 2 of a 24 is not when the least is 8. */
export const isInRange = (text: string, min: number, max: number): boolean => text.trim() !== '' && typedNumber(text, min, max) === Number(text);

export interface NumberSliderProps {
  /** Of the number box, for its caption. */
  id: string;
  label: string;
  /** Name of the number box when it is not the caption. */
  boxLabel?: string;
  /** Undefined means that the key is missing. */
  value: number | undefined;
  min: number;
  max: number;
  step?: number;
  /** What stands for a missing value. */
  usual?: number;
  /** Where the slider rests, and what it says, when no number stands for a missing value. */
  rest?: { at: number; text: string };
  unit?: string;
  /** Where the slider ends when the box takes more. */
  slideMin?: number;
  slideMax?: number;
  /** From 0 to 1 in the file and from 0 to 100 on screen; every other number of the control is as in the file. */
  percent?: boolean;
  /** The value comes from another place: drawn lighter. */
  implied?: boolean;
  disabled?: boolean;
  /** `typing` is true while the slider moves, and from the second change of a visit to the box, so the edits coalesce into one undo step. */
  onChange: (value: number | undefined, typing: boolean) => void;
}

/** A number of a range: a slider to try and a box to be exact. An empty box removes the key. */
export function NumberSlider({ id, label, boxLabel, value, min, max, step = 1, usual, rest, unit, slideMin = min, slideMax = max, percent = false, implied = false, disabled = false, onChange }: NumberSliderProps) {
  const times = percent ? 100 : 1;
  const seen = (n: number): number => tidy(n * times);
  const kept = (n: number): number => tidy(n / times);
  const shown = value ?? usual ?? rest?.at ?? clamp(slideMin, slideMax, 0);
  const light = value === undefined || implied;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <input
        type="range"
        aria-label={texts.slide(label)}
        aria-valuetext={rest && (value ?? usual) === undefined ? rest.text : `${seen(shown)}${unit ? ` ${unit}` : ''}`}
        min={seen(slideMin)}
        max={seen(slideMax)}
        step={seen(step)}
        disabled={disabled}
        value={seen(clamp(slideMin, slideMax, shown))}
        onChange={(e) => onChange(kept(Number(e.target.value)), true)}
        className={`h-7 min-w-0 flex-1 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default disabled:opacity-50 pointer-coarse:h-11 ${light ? 'accent-muted' : 'accent-action'}`}
      />
      <TextInput
        id={id}
        aria-label={boxLabel}
        title={boxLabel}
        type="number"
        mode="blur"
        min={seen(min)}
        max={seen(max)}
        step={seen(step)}
        disabled={disabled}
        placeholder={usual === undefined ? undefined : String(seen(usual))}
        value={value === undefined ? '' : String(seen(value))}
        isWhole={(text) => isInRange(text, seen(min), seen(max))}
        onCommit={(text, typing = false) => {
          const n = typedNumber(text, seen(min), seen(max));
          onChange(n === undefined ? undefined : kept(n), typing);
        }}
        className="w-16! flex-none"
      />
      {unit && (
        <span aria-hidden className="-ml-1 w-4 flex-none text-[11px] text-muted">
          {unit}
        </span>
      )}
    </div>
  );
}
