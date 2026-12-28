import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Chip } from '../../ui/Chip';
import type { GlyphName } from '../../ui/Glyph';
import { TextInput } from '../../ui/TextInput';
import { PanelLead, PanelTitle } from '../../shell/panels/PanelHeader';

/* What the panel of the animation, its cases and its taps are made of. */

export const NOTE = 'm-0 text-[13px] leading-[1.45] text-muted';
/** A row of a list, filled. */
export const ROW = 'relative flex min-w-0 rounded-[17px] bg-ink/6';
/** The part of a row that opens it. */
export const ROW_MAIN = 'min-h-13 min-w-0 flex-1 cursor-pointer rounded-[17px] text-left text-ink transition-colors duration-150 hover:bg-ink/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';
/** The main thing to do in a panel. */
export const WIDE = 'w-full justify-center rounded-[17px]! min-h-11! text-[14px]! pointer-coarse:min-h-12!';
/** A button that is only an icon. */
export const SQUARE = 'w-9 flex-none justify-center px-0! pointer-coarse:w-11';
export const QUIET = 'bg-transparent! hover:enabled:bg-ink/10!';

interface IconChipProps {
  glyph: GlyphName;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** `ember` is for the main thing to do, `quiet` for a row that is filled already. */
  tone?: 'ember' | 'quiet';
  expanded?: boolean;
}

/** A button that is only an icon, with its name for who does not see it. */
export function IconChip({ glyph, label, onClick, disabled = false, tone, expanded }: IconChipProps) {
  return <Chip glyph={glyph} aria-label={label} title={label} disabled={disabled} on={tone === 'ember'} {...(expanded === undefined ? {} : { 'aria-expanded': expanded })} onClick={onClick} className={`${SQUARE} ${tone === 'quiet' ? QUIET : ''}`} />;
}

const WRITTEN = 'select, textarea, [type=text], [type=number]';

/** Escape goes back one level: out of the field that has the keyboard, else out of what is open. `door` is what opened it and takes the keyboard, so the next Escape goes on from there. */
export function backOnEscape(e: KeyboardEvent<HTMLElement>, door: HTMLElement | null | undefined, close: () => void): void {
  const isField = e.target instanceof Element && e.target.matches(WRITTEN);
  // A field that was left gives the keyboard to the whole panel: it goes on from what holds the field.
  const isLeft = isField && document.activeElement?.matches('[data-panel]');
  if (e.key !== 'Escape' || (e.defaultPrevented && !isLeft)) return;
  e.preventDefault();
  door?.focus({ preventScroll: true });
  if (!isField) close();
}

/** Goes back to the list, and has the keyboard when the thing opens. */
export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  return (
    <PanelLead>
      <Chip ref={back} glyph="left" aria-label={label} title={label} onClick={onClick} className={`${SQUARE} ${QUIET}`} />
    </PanelLead>
  );
}

/** The name of what is open, in the header, where it is also changed. */
export function TitleField({ label, value, locked, onCommit }: { label: string; value: string; locked: boolean; onCommit: (text: string) => void }) {
  // Without a header, what holds the field says where Escape goes.
  const toHeader = (e: KeyboardEvent<HTMLElement>): void => {
    const first = e.currentTarget.closest('[data-panel-header]')?.querySelector('button');
    if (first) backOnEscape(e, first, () => undefined);
  };
  return (
    <PanelTitle>
      <div onKeyDown={toHeader}>
        <TextInput
          aria-label={label}
          mode="blur"
          disabled={locked}
          value={value}
          onCommit={onCommit}
          className="h-9 truncate rounded-xl! border-transparent! bg-transparent! px-2! py-0! text-[15px]! font-black text-ink! hover:enabled:bg-ink/6! focus:bg-ink/6! pointer-coarse:h-11 pointer-coarse:text-[16px]!"
        />
      </div>
    </PanelTitle>
  );
}
