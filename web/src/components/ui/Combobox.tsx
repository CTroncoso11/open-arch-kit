import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { watchPlace } from '../../store/doc';
import { INPUT, blurOnKeys, useDraft } from './TextInput';

export interface ComboItem {
  value: string;
  hint?: string;
  /** A small drawing of it, before its name. */
  icon?: ReactNode;
}

export type Suggest = (query: string) => ComboItem[] | Promise<ComboItem[]>;

const LIMIT = 12;

export function rankItems(items: readonly ComboItem[], query: string, limit = LIMIT): ComboItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, limit);
  const starts = items.filter((it) => it.value.toLowerCase().startsWith(q));
  const rest = items.filter((it) => !starts.includes(it) && `${it.value} ${it.hint ?? ''}`.toLowerCase().includes(q));
  return [...starts, ...rest].slice(0, limit);
}

interface ComboboxProps {
  id: string;
  value: string;
  onCommit: (value: string) => void;
  suggest: Suggest;
  /** What is wrong with a text that was typed and not taken from the list: it is said, and not written. */
  check: (value: string) => string | undefined | Promise<string | undefined>;
  placeholder?: string;
  mono?: boolean;
}

/** A half-written name is not a value yet: it is written when it is taken from the list, with Enter or when the field is left. */
export function Combobox({ id, value, onCommit, suggest, check, placeholder, mono = false }: ComboboxProps) {
  const [problem, setProblem] = useState<string>();
  const settle = (next: string, wrong: string | undefined): void => {
    setProblem(wrong);
    if (wrong === undefined) onCommit(next);
  };
  const d = useDraft(
    value,
    (next) => {
      const wrong = check(next);
      if (!(wrong instanceof Promise)) return settle(next, wrong);
      const isStillHere = watchPlace();
      void wrong.then((found) => {
        if (isStillHere()) settle(next, found);
      });
    },
    'blur',
  );
  const listId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const [items, setItems] = useState<ComboItem[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const close = (): void => {
    seq.current++;
    setOpen(false);
  };

  const refresh = async (query: string): Promise<void> => {
    const ticket = ++seq.current;
    const found = await suggest(query);
    if (ticket !== seq.current) return;
    setItems(found);
    setActive(0);
    setOpen(found.length > 0 && !(found.length === 1 && found[0]?.value === query));
  };

  const accept = (item: ComboItem | undefined): void => {
    if (!item) return;
    if (item.value.endsWith(':')) {
      d.change(item.value);
      void refresh(item.value);
      return;
    }
    d.change(item.value);
    settle(item.value, undefined);
    close();
  };

  useEffect(() => {
    if (open) listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.nativeEvent.isComposing) return;
    if (!open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        void refresh(d.text);
        return;
      }
      blurOnKeys(e, d.revert);
      return;
    }
    const n = items.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      if (e.key === 'Enter') e.preventDefault();
      accept(items[active]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        placeholder={placeholder}
        value={d.text}
        onChange={(e) => {
          d.change(e.target.value);
          setProblem(undefined);
          void refresh(e.target.value);
        }}
        onFocus={() => {
          d.focus();
          void refresh(value);
        }}
        onBlur={() => {
          d.blur();
          close();
        }}
        onKeyDown={onKeyDown}
        className={`${INPUT} ${mono ? 'font-mono text-xs' : ''}`}
      />
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        hidden={!open}
        onPointerDown={(e) => e.preventDefault()}
        className="absolute top-full right-0 left-0 z-30 mt-1 animate-drop max-h-64 overflow-auto rounded-md border border-line bg-white p-[3px] shadow-[0_8px_24px_rgba(30,26,22,.16)]"
      >
        {items.map((it, i) => (
          <div
            key={it.value}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            onPointerEnter={() => setActive(i)}
            onClick={() => accept(it)}
            className="flex cursor-pointer items-baseline gap-2.5 rounded px-2 py-[3px] whitespace-nowrap aria-selected:bg-[#fbeadc]"
          >
            {it.icon}
            <span className="font-mono text-xs text-ink">{it.value}</span>
            {it.hint && <span className="ml-auto truncate text-[11px] text-muted">{it.hint}</span>}
          </div>
        ))}
      </div>
      {problem !== undefined && (
        <p role="alert" className="m-0 pt-1 text-xs leading-[1.5] break-words text-risk">
          {problem}
        </p>
      )}
    </div>
  );
}
