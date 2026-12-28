import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { fourPanelTexts } from '../../../../src/i18n/four-panel.ts';
import { useDefinitions } from '../styles/look';
import { offeredNames } from '../styles/seen';

/** The name that is being written after `{{`. */
const OPEN = /\{\{([\w.-]*)$/;
/** What is left of the name after the caret, with its end. */
const REST = /^[\w.-]*\}\}/;
const GAP = 4;
const MAX_HEIGHT = 224;

interface Written {
  text: string;
  caret: number;
}

export interface Constants {
  names: readonly string[];
  active: number;
  listId: string;
  valueOf: (name: string) => string;
  pick: (name: string) => void;
  /** Who writes moves the caret or changes the text. */
  follow: (at: number) => void;
  /** Whether the list took the key. */
  onKey: (e: KeyboardEvent) => boolean;
}

/** The constants of the file that fit where the caret is, while a `{{` is open. */
export function useConstants(text: string, onPick: (next: Written) => void): Constants {
  const { values = {} } = useDefinitions();
  const [at, setAt] = useState<number>();
  const [active, setActive] = useState(0);
  const [left, setLeft] = useState<string>();
  const listId = useId();
  const open = at === undefined ? null : OPEN.exec(text.slice(0, at));
  const typed = open?.[1]?.toLowerCase() ?? '';
  const names = open === null || left === text ? [] : offeredNames(values).filter((name) => name.toLowerCase().startsWith(typed)).sort();
  const shown = Math.min(active, names.length - 1);

  const pick = (name: string): void => {
    if (!open || at === undefined) return;
    const written = `${text.slice(0, open.index)}{{${name}}}`;
    setAt(undefined);
    onPick({ text: `${written}${text.slice(at).replace(REST, '')}`, caret: written.length });
  };
  const onKey = (e: KeyboardEvent): boolean => {
    const name = names[shown];
    if (name === undefined || e.nativeEvent.isComposing) return false;
    if (e.key === 'ArrowDown') setActive((shown + 1) % names.length);
    else if (e.key === 'ArrowUp') setActive((shown - 1 + names.length) % names.length);
    else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') pick(name);
    else if (e.key === 'Escape') setLeft(text);
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  return {
    names,
    active: shown,
    listId,
    valueOf: (name) => values[name] ?? '',
    pick,
    follow: (caret) => {
      if (caret === at) return;
      setAt(caret);
      setActive(0);
    },
    onKey,
  };
}

export const constantOption = (listId: string, i: number): string => `${listId}-${i}`;

/** The list under the field, or over it when there is no room. The field keeps the keyboard. */
export function ConstantList({ constants: { names, active, listId, valueOf, pick }, field }: { constants: Constants; field: RefObject<HTMLElement | null> }) {
  const list = useRef<HTMLUListElement>(null);
  const [place, setPlace] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const around = field.current?.getBoundingClientRect();
    const own = list.current?.getBoundingClientRect();
    if (!around || !own) return;
    const below = around.bottom + GAP;
    const top = below + own.height > window.innerHeight ? Math.max(GAP, around.top - GAP - own.height) : below;
    const left = Math.max(GAP, Math.min(around.left, window.innerWidth - own.width - GAP));
    setPlace((now) => (now.left === left && now.top === top ? now : { left, top }));
  });
  useLayoutEffect(() => {
    list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  return createPortal(
    <ul
      ref={list}
      id={listId}
      role="listbox"
      aria-label={fourPanelTexts().values.title}
      onMouseDown={(e) => e.preventDefault()}
      style={{ ...place, maxHeight: MAX_HEIGHT }}
      className="fixed z-[60] m-0 flex max-w-72 min-w-36 list-none flex-col overflow-auto rounded-[13px] bg-white p-1 text-xs text-ink shadow-isle"
    >
      {names.map((name, i) => (
        <li
          key={name}
          id={constantOption(listId, i)}
          role="option"
          aria-selected={i === active}
          onClick={() => pick(name)}
          className={`flex cursor-pointer items-center justify-between gap-3 rounded-[9px] px-2 py-1 pointer-coarse:min-h-11 ${i === active ? 'bg-ink/6 text-navy' : 'hover:bg-ink/6'}`}
        >
          <span className="font-mono">{name}</span>
          <span className="max-w-32 truncate text-[11px] text-muted">{valueOf(name)}</span>
        </li>
      ))}
    </ul>,
    document.body,
  );
}
