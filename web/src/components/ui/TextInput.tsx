import { useEffect, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';

export const INPUT =
  'w-full min-w-0 rounded-xl border border-transparent bg-ink/6 px-2.5 py-1.5 text-[13px] text-ink placeholder:text-muted focus:border-brand focus:shadow-[0_0_0_2px_rgba(237,81,25,.18)] focus:outline-none disabled:text-muted disabled:opacity-60 pointer-coarse:min-h-11';

export type CommitMode = 'live' | 'blur';

/**
 * Keeps the user's text while the control has focus so store-driven re-renders never reset the caret. A change made
 * elsewhere (another person, the canvas, undo) while the field is focused replaces the draft when the user has no
 * pending typing, so the next keystroke builds on it instead of writing the stale text back.
 */
export function useDraft(value: string, onCommit: (next: string, typing?: boolean) => void, mode: CommitMode, isWhole?: (text: string) => boolean) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  const [focused, setFocused] = useState(false);
  /** Esc reverts and leaves the field in one go: the leave must not write the draft the revert has not replaced yet. */
  const reverted = useRef(false);
  /** In blur mode: what the field had when the person came in, and the last text that was already saved while typing. */
  const visit = useRef<{ start: string; saved?: string }>({ start: value });
  if (value !== seen) {
    setSeen(value);
    if (draft === seen) setDraft(value);
  }

  const save = (next: string): void => {
    if (visit.current.saved === undefined) onCommit(next);
    else onCommit(next, true);
  };
  const change = (next: string): void => {
    setDraft(next);
    if (mode === 'live') onCommit(next);
    else if (isWhole?.(next)) {
      if (next !== value) save(next);
      visit.current.saved = next;
    }
  };
  const finish = (): void => {
    if (mode === 'blur' && !reverted.current && draft !== value) save(draft);
    reverted.current = false;
  };

  return {
    text: focused ? draft : value,
    change,
    focus: (): void => {
      visit.current = { start: value };
      setDraft(value);
      setSeen(value);
      setFocused(true);
    },
    blur: (): void => {
      finish();
      setFocused(false);
    },
    revert: (): void => {
      reverted.current = true;
      const { start, saved } = visit.current;
      const isMine = saved !== undefined && saved === value;
      if (isMine && start !== value) save(start);
      setDraft(isMine ? start : value);
    },
    /** Commits what is typed when the field goes off the screen, which does not blur it. */
    keep: (): void => {
      if (focused) finish();
    },
  };
}

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onFocus' | 'onBlur'>;

interface TextInputProps extends NativeInput {
  value: string;
  /** `typing` is true when it goes on with what this visit to the field already saved, so that all of it is one undo step. */
  onCommit: (value: string, typing?: boolean) => void;
  mode?: CommitMode;
  /** In blur mode, a text that can be shown at once, like a number in its range. The rest waits until the field is left. */
  isWhole?: (text: string) => boolean;
  mono?: boolean;
  onFocusChange?: (focused: boolean) => void;
  /** Another person can take the field to another place while it is written: what was typed is saved. */
  keepDraft?: boolean;
  /** Every keystroke's text, also in blur mode where nothing is committed until the field is left. */
  onDraft?: (text: string) => void;
}

/** In a panel the keyboard stays in it, not on the page; and Escape was for the field, not for the panel too. */
export function blurOnKeys(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, revert?: () => void): void {
  const isEscape = e.key === 'Escape';
  const field = e.currentTarget;
  if (!isEscape && !(e.key === 'Enter' && field instanceof HTMLInputElement)) return;
  const panel = field.closest<HTMLElement>('[data-panel]');
  if (isEscape) {
    revert?.();
    if (panel) e.preventDefault();
  }
  if (panel) panel.focus({ preventScroll: true });
  else field.blur();
}

export function TextInput({ value, onCommit, mode = 'live', isWhole, mono = false, className = '', onKeyDown, onFocusChange, onDraft, keepDraft = false, ...rest }: TextInputProps) {
  const d = useDraft(value, onCommit, mode, isWhole);
  const latest = useRef(d);
  latest.current = d;
  useEffect(
    () => () => {
      if (keepDraft) latest.current.keep();
    },
    [keepDraft],
  );
  return (
    <input
      type="text"
      autoComplete="off"
      spellCheck={false}
      {...rest}
      value={d.text}
      onChange={(e) => {
        d.change(e.target.value);
        onDraft?.(e.target.value);
      }}
      onFocus={() => {
        d.focus();
        onFocusChange?.(true);
      }}
      onBlur={() => {
        d.blur();
        onFocusChange?.(false);
      }}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (!e.defaultPrevented) blurOnKeys(e, mode === 'blur' ? d.revert : undefined);
      }}
      className={`${INPUT} ${mono ? 'font-mono text-xs' : ''} ${className}`}
    />
  );
}

interface TextAreaProps {
  id?: string;
  value: string;
  onCommit: (value: string) => void;
  rows?: number;
  placeholder?: string;
}

export function TextArea({ id, value, onCommit, rows = 3, placeholder }: TextAreaProps) {
  const d = useDraft(value, onCommit, 'live');
  return (
    <textarea
      id={id}
      rows={rows}
      placeholder={placeholder}
      spellCheck={false}
      value={d.text}
      onChange={(e) => d.change(e.target.value)}
      onFocus={d.focus}
      onBlur={d.blur}
      onKeyDown={(e) => blurOnKeys(e)}
      className={`${INPUT} min-h-[58px] resize-y leading-[1.45]`}
    />
  );
}
