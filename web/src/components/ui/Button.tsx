import type { ComponentProps } from 'react';

export type ButtonVariant = 'default' | 'primary' | 'danger' | 'ghost';

/** On touch screens every button is at least 44 × 44 px (WCAG 2.5.5). */
export const TOUCH_TARGET = 'pointer-coarse:min-h-11 pointer-coarse:min-w-11';

const BASE = `inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border text-xs leading-4 transition-colors select-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-default ${TOUCH_TARGET}`;

const EMBER = 'border-transparent bg-ember font-bold text-on-ember hover:enabled:bg-[#ff9a5a]';

const VARIANTS: Record<ButtonVariant, string> = {
  default: 'border-transparent bg-ink/6 font-bold text-ink hover:enabled:bg-ink/10 disabled:text-[#bdb3a8]',
  primary: `${EMBER} disabled:opacity-50`,
  danger: 'border-transparent bg-ink/6 font-bold text-risk hover:enabled:bg-risk-soft disabled:text-[#bdb3a8]',
  ghost: 'border-transparent bg-transparent text-blue hover:enabled:bg-soft disabled:text-[#bdb3a8]',
};

export function buttonClass(variant: ButtonVariant = 'default', active = false, extra = ''): string {
  return [BASE, active ? EMBER : VARIANTS[variant], extra].filter(Boolean).join(' ');
}

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  active?: boolean;
}

export function Button({ variant, active = false, className = '', type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={buttonClass(variant, active, `h-7 px-2.5 ${className}`)} {...rest} />;
}
