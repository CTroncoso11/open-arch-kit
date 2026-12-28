import type { ComponentProps, ReactNode } from 'react';
import { Glyph, type GlyphName } from './Glyph';

interface ChipProps extends ComponentProps<'button'> {
  glyph?: GlyphName;
  /** It is chosen, or what it opens is open. */
  on?: boolean;
  /** What it holds now, beside its name. */
  held?: ReactNode;
}

/** A small choice, or the door to a short editor. Says how it is with `aria-pressed` or `aria-expanded`, which who uses it gives. */
export function Chip({ glyph, on = false, held, className = '', type = 'button', children, ...rest }: ChipProps) {
  return (
    <button
      type={type}
      className={`group/chip inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-[13px] font-bold whitespace-nowrap transition-[background-color,color,scale] duration-200 ease-grow select-none active:enabled:scale-96 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default disabled:opacity-40 pointer-coarse:min-h-11 ${on ? 'bg-ember text-on-ember' : 'bg-ink/6 text-ink hover:enabled:bg-ink/10'} ${className}`}
      {...rest}
    >
      {glyph && <Glyph name={glyph} className="size-[18px]" />}
      {children}
      {/* A flex box draws no space between its two parts, but a screen reader reads the name with it. */}
      {held !== undefined && ' '}
      {held !== undefined && <span className={`font-mono text-[13px] ${on ? '' : 'text-brand-dark group-hover/chip:text-ink'}`}>{held}</span>}
    </button>
  );
}
