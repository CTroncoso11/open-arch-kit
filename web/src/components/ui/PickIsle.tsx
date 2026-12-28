import type { ComponentProps } from 'react';
import { useLayout } from '../../store/ui';

/** What asks for something to touch in the drawing. On a phone it is a low island in the place of the sheet, over the dock; else it goes under the canvas. */
export function PickIsle({ className = '', ...rest }: ComponentProps<'div'>) {
  const { mobile } = useLayout();
  const place = mobile
    ? 'absolute inset-x-2.5 bottom-[calc(82px+env(safe-area-inset-bottom))] z-40 min-h-[66px] animate-grow rounded-[24px_24px_24px_9px] py-2 pr-2.5 pl-4 shadow-isle dark:border dark:border-line'
    : 'border-t-2 border-brand px-3 py-2';
  return <div data-focus-popup role="region" tabIndex={-1} data-pick-isle className={`flex min-w-0 flex-wrap items-center gap-2 bg-white text-[13px] text-ink focus-visible:outline-none ${place} ${className}`} {...rest} />;
}
