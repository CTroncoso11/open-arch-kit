import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { islesTexts } from '../../../../src/i18n/isles.ts';
import { openerNow, usePopup, usePopups } from '../../store/popup';
import { normalize } from '../canvas/find';
import { Glyph } from '../ui/Glyph';
import { Kbd } from '../ui/Kbd';
import { useActions } from './actions/catalog';
import type { Action, ActionGroup, Actions } from './actions/types';

const wordsOf = (text: string): string[] => normalize(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const isAbout = (words: readonly string[], query: readonly string[]): boolean => query.every((token) => words.some((word) => word.startsWith(token)));

/** The lower the better; undefined when it is not what was asked for. */
function rankOf({ name, value, group }: Action, query: readonly string[]): number | undefined {
  const own = wordsOf(name);
  if (own.join(' ').startsWith(query.join(' '))) return 0;
  if (isAbout(own, query)) return own[0]?.startsWith(query[0] ?? '') ? 1 : 2;
  return isAbout([...own, ...wordsOf(`${value ?? ''} ${islesTexts().groups[group]}`)], query) ? 3 : undefined;
}

/** A run of rows under one title; a search has a single run without it. */
interface Section {
  key: string;
  title?: string;
  rows: Action[];
}

/** What is shown for `typed`: by groups with nothing typed, else best first. What cannot be used now goes at the end. */
function sectionsOf(actions: Actions, typed: string): Section[] {
  const seen = Object.values(actions).filter((action) => !action.hidden);
  const query = wordsOf(typed);
  const found =
    query.length === 0
      ? seen
      : seen
          .flatMap((action) => {
            const rank = rankOf(action, query);
            return rank === undefined ? [] : [{ action, rank }];
          })
          .sort((a, b) => a.rank - b.rank)
          .map(({ action }) => action);
  const usable = found.filter((action) => !action.disabled);
  const groups = islesTexts().groups;
  const sections: Section[] =
    query.length > 0
      ? [{ key: 'found', rows: usable }]
      : (Object.keys(groups) as ActionGroup[]).map((group) => ({ key: group, title: groups[group], rows: usable.filter((action) => action.group === group) }));
  return [...sections, { key: 'off', rows: found.filter((action) => action.disabled) }].filter((section) => section.rows.length > 0);
}

const ROW = 'flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 text-[13px] pointer-coarse:min-h-11';

function SearchCard() {
  const actions = useActions();
  const { close, root } = usePopup('search');
  const texts = islesTexts().search;
  const id = useId();
  const [typed, setTyped] = useState('');
  const [chosen, setChosen] = useState(0);
  const [opener] = useState(openerNow);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const sections = sectionsOf(actions, typed);
  const usable = sections.flatMap((section) => section.rows).filter((action) => !action.disabled);
  const at = Math.min(chosen, Math.max(usable.length - 1, 0));
  const active = usable[at];
  const rowId = (action: Action): string => `${id}-${action.id}`;
  const activeId = active && rowId(active);

  useLayoutEffect(() => {
    const card = root.current;
    field.current?.focus({ preventScroll: true });
    return () => {
      if (card?.contains(document.activeElement)) opener?.focus({ preventScroll: true });
    };
  }, [root, opener]);

  useLayoutEffect(() => {
    if (at === 0) list.current?.scrollTo?.({ top: 0 });
    else if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [at, activeId]);

  const leave = (): void => {
    opener?.focus({ preventScroll: true });
    close();
  };
  const run = (action: Action): void => {
    leave();
    action.run();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return;
    const to = { ArrowDown: at + 1, ArrowUp: at - 1 }[e.key];
    if (to !== undefined) {
      if (usable.length > 0) setChosen((to + usable.length) % usable.length);
    } else if (e.key === 'Enter') {
      if (active) run(active);
    } else if (e.key === 'Escape') leave();
    else if (e.key !== 'Tab') return;
    e.preventDefault();
  };

  const row = (action: Action) => (
    <div
      key={action.id}
      id={rowId(action)}
      role="option"
      data-action={action.id}
      aria-selected={action === active}
      aria-disabled={action.disabled || undefined}
      onPointerMove={() => !action.disabled && setChosen(usable.indexOf(action))}
      onClick={() => !action.disabled && run(action)}
      className={`${ROW} ${action === active ? 'bg-ink/8' : ''} ${action.disabled ? 'cursor-default! opacity-45' : ''} ${action.id === 'remove' ? 'text-risk' : ''}`}
    >
      <Glyph name={action.glyph} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate ${action.on ? 'font-bold' : ''}`}>{action.name}</span>
        {action.disabled && action.why && <span className="block text-[11px] leading-tight">{action.why}</span>}
      </span>
      {action.on && action.value === undefined && <Glyph name="check" className="size-4" />}
      {action.badge !== undefined && action.badge > 0 && <span className="rounded-full bg-ember px-1.5 text-[11px] font-bold text-on-ember">{action.badge}</span>}
      {action.value !== undefined && <span className="font-mono text-[11px] text-muted">{action.value}</span>}
      {action.keys && <Kbd>{action.keys}</Kbd>}
    </div>
  );

  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-46 flex justify-center sm:top-[min(12%,96px)] [@media(max-height:480px)]:top-3">
      <div
        ref={root}
        role="dialog"
        aria-label={texts.label}
        onMouseDown={(e) => e.target !== field.current && e.preventDefault()}
        className="pointer-events-auto flex max-h-[min(70dvh,560px)] w-[min(560px,calc(100vw-24px))] origin-top animate-grow flex-col overflow-hidden rounded-[18px] bg-white text-ink shadow-isle [@media(max-height:480px)]:max-h-[calc(100dvh-24px)]"
      >
        <label className="flex flex-none items-center gap-3 border-b border-line px-4 has-focus-visible:border-brand">
          <Glyph name="find" className="size-5 text-muted" />
          <input
            ref={field}
            type="text"
            role="combobox"
            aria-label={texts.label}
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={activeId}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder={texts.placeholder}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setChosen(0);
            }}
            onKeyDown={onKeyDown}
            className="h-13 min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-muted"
          />
        </label>
        <div ref={list} id={`${id}-list`} role="listbox" aria-label={texts.label} className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
          {sections.map(({ key, title, rows }, i) =>
            title === undefined ? (
              <div key={key} role="presentation" className={key === 'off' && i > 0 ? 'mt-1.5 border-t border-line pt-1.5' : ''}>
                {rows.map(row)}
              </div>
            ) : (
              <div key={key} role="group" aria-label={title}>
                <div aria-hidden className="px-3 pt-2 pb-1 text-[10px] font-bold tracking-[.12em] text-muted uppercase">
                  {title}
                </div>
                {rows.map(row)}
              </div>
            ),
          )}
        </div>
        {sections.length === 0 && (
          <p role="status" className="px-4 pb-4 text-[13px] text-muted">
            {texts.none(typed.trim())}
          </p>
        )}
      </div>
    </div>
  );
}

/** Every action of the editor by its name, opened with Ctrl K or from the Oak menu. */
export function ActionSearch() {
  return usePopups((s) => s.open === 'search') ? <SearchCard /> : null;
}
