import type { ComponentProps } from 'react';

/** A button that reads as a link, for going to another place of the editor. */
export function LinkButton({ className = '', type = 'button', ...rest }: ComponentProps<'button'>) {
  return (
    <button
      type={type}
      className={`cursor-pointer self-start rounded-sm text-xs font-semibold text-brand-dark underline focus-visible:outline-2 focus-visible:outline-brand disabled:cursor-default disabled:text-muted pointer-coarse:min-h-11 ${className}`}
      {...rest}
    />
  );
}
