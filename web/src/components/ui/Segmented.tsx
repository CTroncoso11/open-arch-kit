import type { KeyboardEvent, ReactNode } from 'react';
import { TOUCH_TARGET } from './Button';

export interface SegmentOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

/* The look of the tabs that are pills: a filled track, and the chosen one is an island on it. */
export const PILL_TRACK = 'rounded-[17px] bg-ink/6 p-1';
export const PILL = 'cursor-pointer rounded-[13px] font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';
export const PILL_ON = 'bg-white text-ink shadow-isle dark:bg-ink/18';
export const PILL_OFF = 'text-muted hover:text-ink';

interface SegmentedProps {
  id?: string;
  label: string;
  options: readonly SegmentOption[];
  value: string;
  /** True when `value` is the implied one (the key is missing): drawn lighter. */
  implied?: boolean;
  onChange: (value: string) => void;
}

const STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** One pick among a few options shown side by side, each with an optional small preview. One Tab stop; the arrows move the pick. */
export function Segmented({ id, label, options, value, implied = false, onChange }: SegmentedProps) {
  const chosen = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const move = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = STEPS[e.key];
    if (step === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const at = (chosen + step + options.length) % options.length;
    const next = options[at];
    if (!next) return;
    onChange(next.value);
    e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[at]?.focus();
  };
  return (
    <div id={id} role="radiogroup" aria-label={label} onKeyDown={move} className={`flex min-w-0 ${PILL_TRACK}`}>
      {options.map((o, i) => {
        const on = o.value === value;
        const tone = on ? (implied ? 'bg-ink/6 text-ink' : PILL_ON) : PILL_OFF;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === chosen ? 0 : -1}
            title={o.label}
            onClick={() => onChange(o.value)}
            className={`flex min-h-8 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1 text-[11px] leading-3 ${PILL} ${TOUCH_TARGET} ${tone}`}
          >
            {o.icon}
            <span className="truncate">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}
