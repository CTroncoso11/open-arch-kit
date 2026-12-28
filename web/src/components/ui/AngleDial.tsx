import type { KeyboardEvent, PointerEvent } from 'react';
import { GRADIENT_ANGLE_MAX } from 'oak-format/engine/model/limits.js';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';
import { TextInput } from './TextInput';
import { isInRange, typedNumber } from './NumberSlider';

const texts = inspectorTexts().slider;

const FULL = 360;
const BIG_STEP = 15;
const around = (degrees: number): number => ((degrees % FULL) + FULL) % FULL;

export interface AngleDialProps {
  /** Of the number box, for its caption. */
  id: string;
  label: string;
  value: number | undefined;
  /** What stands for a missing value. */
  usual?: number;
  min?: number;
  max?: number;
  /** Where 0 points: `right` for the way of a gradient, `up` for a turn. Angles grow clockwise. */
  zero?: 'right' | 'up';
  /** The value comes from another place: drawn lighter. */
  implied?: boolean;
  disabled?: boolean;
  /** `typing` is true while the needle moves, so the edits coalesce into one undo step. */
  onChange: (value: number | undefined, typing: boolean) => void;
}

/** An angle: a dial to turn (with Shift, in steps of 15°) and a box to be exact. An empty box removes the key. */
export function AngleDial({ id, label, value, usual = 0, min = 0, max = GRADIENT_ANGLE_MAX, zero = 'right', implied = false, disabled = false, onChange }: AngleDialProps) {
  const shown = value ?? usual;
  const lift = zero === 'up' ? 90 : 0;
  const light = value === undefined || implied;
  const inRange = (degrees: number): number => Math.min(max, Math.max(min, degrees));

  const turn = (e: PointerEvent<HTMLElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    const pointed = (Math.atan2(e.clientY - box.top - box.height / 2, e.clientX - box.left - box.width / 2) * 180) / Math.PI + lift;
    const step = e.shiftKey ? BIG_STEP : 1;
    const to = Math.round(pointed / step) * step;
    /** The turn goes the short way from where the needle is, so an angle of several turns keeps them. */
    const next = shown + around(to - shown + FULL / 2) - FULL / 2;
    onChange(next >= min && next <= max ? next : inRange(around(to)), true);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>): void => {
    const step = e.shiftKey ? BIG_STEP : 1;
    const moves: Readonly<Record<string, number>> = {
      ArrowRight: shown + step,
      ArrowUp: shown + step,
      ArrowLeft: shown - step,
      ArrowDown: shown - step,
      PageUp: shown + BIG_STEP,
      PageDown: shown - BIG_STEP,
      Home: min,
      End: max,
    };
    const to = moves[e.key];
    if (to === undefined || disabled) return;
    e.preventDefault();
    onChange(inRange(to), true);
  };
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={texts.dial(label)}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={`${shown}°`}
        aria-disabled={disabled || undefined}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0 || e.currentTarget.closest('fieldset:disabled')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          turn(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) turn(e);
        }}
        className={`grid size-9 flex-none touch-none place-items-center rounded-full border border-line bg-white focus-visible:outline-2 focus-visible:outline-brand pointer-coarse:size-11 ${disabled ? 'opacity-50' : 'cursor-grab active:cursor-grabbing'} ${light ? 'text-steel' : 'text-action'}`}
      >
        <svg viewBox="0 0 32 32" className="size-8" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <g transform={`rotate(${shown - lift} 16 16)`}>
            <path d="M16 16H27" />
            <circle cx="27" cy="16" r="2" fill="currentColor" stroke="none" />
          </g>
          <circle cx="16" cy="16" r="1.5" fill="currentColor" stroke="none" />
        </svg>
      </span>
      <TextInput
        id={id}
        type="number"
        mode="blur"
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        placeholder={String(usual)}
        value={value === undefined ? '' : String(value)}
        isWhole={(text) => isInRange(text, min, max)}
        onCommit={(text, typing = false) => onChange(typedNumber(text, min, max), typing)}
        className="w-16! flex-none"
      />
      <span aria-hidden className="-ml-1 text-[11px] text-muted">
        °
      </span>
    </div>
  );
}
