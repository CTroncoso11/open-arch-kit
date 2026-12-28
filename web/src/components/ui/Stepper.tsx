import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Glyph, type GlyphName } from './Glyph';

/** How long a press waits before it repeats, and how fast it goes then. */
const WAIT_MS = 380;
const EVERY_MS = 70;
/** What ends a press, also when it happens away from its button. */
const ENDS = ['pointerup', 'pointercancel', 'blur'] as const;

interface StepperProps {
  /** What it changes, for the names of its buttons. */
  label: string;
  less: string;
  more: string;
  /** The value as it is read, with its unit. */
  shown: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  /** `isRepeat` is true for the changes of one long press after its first one, which are one undo step with it. */
  onChange: (value: number, isRepeat: boolean) => void;
  children?: ReactNode;
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
/** The next line of the grid on that side: 0.63 goes to 0.7 or to 0.6. */
const nextOf = (value: number, step: number, side: 1 | -1): number => (side > 0 ? Math.floor(value / step + 1e-6) + 1 : Math.ceil(value / step - 1e-6) - 1) * step;

/** A number that goes up and down with two buttons; a long press keeps changing it. A touch that only scrolls changes nothing. With the keyboard, the arrows on the value. */
export function Stepper({ label, less, more, shown, value, min, max, step, disabled = false, onChange, children }: StepperProps) {
  const latest = useRef({ value, min, max, disabled, onChange });
  useEffect(() => {
    latest.current = { value, min, max, disabled, onChange };
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** A long press has made its changes, so the click that ends it makes none. */
  const held = useRef(false);
  const [stop] = useState(
    () =>
      function end(): void {
        clearTimeout(timer.current);
        for (const type of ENDS) window.removeEventListener(type, end, true);
      },
  );
  useEffect(() => stop, [stop]);

  const change = (side: 1 | -1, isRepeat: boolean): boolean => {
    const { value: now, min: low, max: high, disabled: isOff, onChange: say } = latest.current;
    const next = clamp(nextOf(now, step, side), low, high);
    if (isOff || next === now) return false;
    latest.current.value = next;
    say(next, isRepeat);
    return true;
  };
  const press = (side: 1 | -1) => (e: PointerEvent<HTMLButtonElement>): void => {
    if (e.button !== 0 || disabled) return;
    stop();
    held.current = false;
    for (const type of ENDS) window.addEventListener(type, stop, true);
    const again = (): void => {
      if (!change(side, held.current)) return stop();
      held.current = true;
      timer.current = setTimeout(again, EVERY_MS);
    };
    timer.current = setTimeout(again, WAIT_MS);
  };
  /** The keyboard and the screen readers send a click without a count, and no press before it. */
  const click = (side: 1 | -1) => (e: MouseEvent): void => {
    stop();
    if (e.detail === 0 || !held.current) change(side, false);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const side = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : undefined;
    if (side === undefined || disabled) return;
    e.preventDefault();
    e.stopPropagation();
    change(side, e.repeat);
  };
  const button = (side: 1 | -1, name: string, glyph: GlyphName, isEnd: boolean): ReactNode => (
    <button
      type="button"
      aria-label={name}
      disabled={disabled || isEnd}
      onPointerDown={press(side)}
      onPointerLeave={stop}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={click(side)}
      className="grid size-9 flex-none cursor-pointer touch-manipulation place-items-center rounded-xl bg-ink/6 text-ink transition-[background-color,scale] duration-200 ease-grow select-none hover:enabled:bg-ink/10 active:enabled:scale-94 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-35 pointer-coarse:size-11"
    >
      <Glyph name={glyph} className="size-[18px]" />
    </button>
  );
  return (
    <div className="flex min-h-11 min-w-0 items-center gap-1">
      <div className="min-w-0 flex-1 text-[13px] leading-tight text-ink">{children ?? label}</div>
      {button(-1, less, 'minus', value <= min)}
      <span
        role="spinbutton"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuetext={shown}
        aria-disabled={disabled || undefined}
        onKeyDown={onKeyDown}
        className="min-w-[62px] rounded-lg text-center font-mono text-[14px] font-bold text-ink tabular-nums focus-visible:outline-2 focus-visible:outline-brand"
      >
        {shown}
      </span>
      {button(1, more, 'add', value >= max)}
    </div>
  );
}
