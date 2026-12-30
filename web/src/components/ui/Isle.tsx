import type { ComponentProps, ReactNode } from 'react';
import type { Action } from '../shell/actions/types';
import { Glyph } from './Glyph';

/** What a control floats on: an island (paper), or the dock (ink, in both themes). */
export type Surface = 'isle' | 'dock';

const SURFACES: Record<Surface, string> = {
  isle: 'rounded-[18px] bg-white text-ink shadow-isle',
  dock: 'rounded-leaf bg-bar text-on-bar shadow-isle',
};

interface IsleProps extends ComponentProps<'div'> {
  surface?: Surface;
  label: string;
  vertical?: boolean;
}

/** A group of controls that floats over the canvas. */
export function Isle({ surface = 'isle', label, vertical = false, className = '', role = 'toolbar', ...rest }: IsleProps) {
  return (
    <div
      data-isle
      role={role}
      aria-label={label}
      aria-orientation={role === 'toolbar' ? (vertical ? 'vertical' : 'horizontal') : undefined}
      className={`pointer-events-auto flex items-center gap-0.5 p-1.5 ${vertical ? 'flex-col' : ''} ${SURFACES[surface]} ${className}`}
      {...rest}
    />
  );
}

const HOVER: Record<Surface, string> = { isle: 'hover:enabled:bg-ink/6', dock: 'hover:enabled:bg-on-bar/12' };

const CONTROL =
  'relative inline-flex h-10 min-w-10 flex-none cursor-pointer items-center justify-center gap-2 rounded-xl px-2.5 text-[13px] font-bold whitespace-nowrap transition-[background-color,color,border-radius,scale] duration-[260ms] ease-grow select-none active:enabled:scale-94 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-lime disabled:cursor-default disabled:opacity-35 pointer-coarse:h-11 pointer-coarse:min-w-11';

/** The look of a control that floats; `on` paints it, unless its highlight is drawn apart (`highlighted`). */
export const controlClass = (surface: Surface = 'isle', on = false, extra = ''): string =>
  `${CONTROL} ${on ? (surface === 'dock' ? 'bg-ember text-on-ember' : 'bg-ink/10') : HOVER[surface]} ${extra}`;

/** The main thing to press: orange, with the leaf corners of the landing, which turn under the pointer. */
export const emberClass = (extra = ''): string =>
  `${CONTROL} rounded-[14px_14px_14px_5px] bg-ember px-3.5 text-on-ember hover:enabled:rounded-[14px_14px_5px_14px] hover:enabled:bg-[#ff9a5a] ${extra}`;

const BADGES = { bad: 'bg-risk text-white', warn: 'bg-[#8a6d00] text-[#fff]', calm: 'bg-muted text-white', wait: 'bg-ember text-on-ember' };
export type BadgeTone = keyof typeof BADGES;

/** How many things wait behind a button, on its corner. */
export const Badge = ({ count = 0, tone = 'wait' }: { count?: number; tone?: BadgeTone }): ReactNode =>
  count > 0 && (
    <span aria-hidden data-tone={tone} className={`absolute top-0.5 right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] leading-none ${BADGES[tone]}`}>
      {count}
    </span>
  );

interface ActionButtonProps extends Omit<ComponentProps<'button'>, 'onClick'> {
  action: Action;
  surface?: Surface;
  /** Shows the name beside the icon. */
  named?: boolean;
  ember?: boolean;
  /** Its highlight is drawn by who holds it, such as the one that slides between the tools. */
  highlighted?: boolean;
}

/** One action of the catalogue as a button; its name and shortcut are in the hint. */
export function ActionButton({ action, surface = 'isle', named = false, ember = false, highlighted = false, className = '', children, ...rest }: ActionButtonProps) {
  const { id, name, keys, glyph, on, badge, run, disabled } = action;
  if (action.hidden) return null;
  return (
    <button
      type="button"
      data-action={id}
      aria-label={name}
      aria-pressed={on}
      data-tip={named && !keys ? undefined : name}
      data-tip-keys={keys}
      disabled={disabled}
      onClick={run}
      className={ember ? emberClass(className) : controlClass(surface, on && !highlighted, className)}
      {...rest}
    >
      <Glyph name={glyph} />
      {named && <span>{name}</span>}
      <Badge count={badge} tone={action.tone} />
      {children}
    </button>
  );
}

export const IsleLine = ({ vertical = false }: { vertical?: boolean }): ReactNode => <span aria-hidden className={`flex-none bg-current opacity-20 ${vertical ? 'my-1 h-px w-6' : 'mx-1 h-6 w-px'}`} />;
