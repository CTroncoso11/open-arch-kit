import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { Action } from '../shell/actions/types';
import { langSwitch } from '../../i18n/lang-switch';
import { Glyph } from './Glyph';
import { Kbd } from './Kbd';

/** The corner next to the button that opened it: the menu grows from there. */
export type Origin = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'bottom' | 'left';

const PLACES: Record<Origin, string> = {
  'top-left': 'top-[calc(100%+10px)] left-0 origin-top-left',
  'top-right': 'top-[calc(100%+10px)] right-0 origin-top-right',
  'bottom-left': 'bottom-[calc(100%+12px)] left-0 origin-bottom-left',
  'bottom-right': 'right-0 bottom-[calc(100%+12px)] origin-bottom-right',
  bottom: 'bottom-[calc(100%+12px)] left-1/2 -translate-x-1/2 origin-bottom',
  left: 'top-0 left-[calc(100%+12px)] origin-top-left',
};

/** The frame of what opens from a button that floats. */
export const popupClass = (origin: Origin, extra = ''): string =>
  `absolute z-40 max-h-[min(70dvh,560px)] max-w-[calc(100vw-24px)] animate-grow overflow-y-auto rounded-[18px] bg-white p-1.5 text-ink shadow-isle ${PLACES[origin]} ${extra}`;

export const ROW =
  'flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-left text-[13px] whitespace-nowrap transition-colors duration-150 hover:enabled:bg-ink/6 focus-visible:bg-ink/6 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-default disabled:opacity-40 pointer-coarse:min-h-11';

export type MenuEntry = Action | '|';

interface ActionMenuProps {
  label: string;
  origin: Origin;
  entries: readonly MenuEntry[];
  onClose: () => void;
  header?: ReactNode;
  /** More rows, after the entries: `role="menuitem"` for those that can be chosen. */
  children?: ReactNode;
  className?: string;
}

/** The items of a menu that the keyboard walks. */
const itemsOf = (menu: HTMLElement | null): HTMLElement[] => [...(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])];

/** Actions of the catalogue as a menu that grows from its button. The one that holds the button closes it (`usePopup`). */
export function ActionMenu({ label, origin, entries, onClose, header, children, className = '' }: ActionMenuProps) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => itemsOf(root.current)[0]?.focus({ preventScroll: true }), []);
  const onKeyDown = (e: KeyboardEvent): void => {
    const all = itemsOf(root.current);
    const at = all.findIndex((el) => el === document.activeElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[e.key];
    if (next === undefined || all.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    all.at(next % all.length)?.focus();
  };
  const seen = entries.filter((entry) => entry === '|' || !entry.hidden);
  return (
    <div ref={root} role="menu" aria-label={label} onKeyDown={onKeyDown} className={popupClass(origin, `min-w-[220px] ${className}`)}>
      {header}
      {seen.map((entry, i) =>
        entry === '|' ? (
          i > 0 && i < seen.length - 1 && seen[i - 1] !== '|' && <span key={`line-${i}`} role="separator" className="mx-3 my-1.5 block h-px bg-line" />
        ) : (
          <button
            key={entry.id}
            type="button"
            role={entry.on === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={entry.on}
            data-action={entry.id}
            disabled={entry.disabled}
            title={entry.why}
            onClick={() => {
              onClose();
              entry.run();
            }}
            className={`${ROW} ${entry.on ? 'font-bold' : ''} ${entry.id === 'remove' ? 'text-risk' : ''}`}
          >
            <Glyph name={entry.glyph} />
            <span lang={entry.id === 'lang' ? langSwitch().other : undefined} className="flex-1">
              {entry.name}
            </span>
            {entry.badge !== undefined && entry.badge > 0 && <span className="rounded-full bg-ember px-1.5 text-[11px] font-bold text-on-ember">{entry.badge}</span>}
            {entry.value !== undefined && <span className="font-mono text-[11px] text-muted">{entry.value}</span>}
            {entry.keys && <Kbd>{entry.keys}</Kbd>}
          </button>
        ),
      )}
      {children}
    </div>
  );
}
