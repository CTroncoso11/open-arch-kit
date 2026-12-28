import { textEdits, type TextEdit } from 'oak-sync';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { tonesOf } from 'oak-format/engine/analysis/tones.js';
import { isHexColor, longHex } from 'oak-format/engine/specs/color.js';
import type { HistoryMode } from '../../store/doc';
import { isCoarse } from '../../store/ui';
import { mapOffset } from '../../sync/text-edit';
import { useDismissOnPress } from '../ui/usePopover';
import { caretPoint, type TextMetrics } from './caret';
import { colorAt, colorText, namedColor, type ColorAt, type TextRange } from './color-at';
import { mended } from './mend';
import { lineStarts } from './text-lines';
import type { CodeText } from './useCodeText';

/** The pointer rests on a colour this long before its card opens. */
export const HOVER_MS = 260;
/** The way from the word to its card goes over other letters. */
const LEAVE_MS = 320;
/** A finger is less exact than the letters. */
const FINGER_ROOM = 8;

interface Options {
  area: RefObject<HTMLTextAreaElement | null>;
  mirror: RefObject<HTMLDivElement | null>;
  metrics: TextMetrics;
  text: string;
  /** The text is `.oak` and this person can change it. */
  isEnabled: boolean;
  put: CodeText['put'];
}

/** A colour of the text with its card open. */
export interface OpenColor {
  id: number;
  /** The text that `at` and `named` are places of. */
  text: string;
  at: ColorAt;
  /** As it was written when the card opened. */
  before: string;
  beforeHex: string;
  /** The line of the file that gives this colour to a name, while the name was what the card opened. */
  named?: { name: string; uses: number; at: ColorAt; before: string };
  /** With `named`: the change is for all that use the name. */
  isAll: boolean;
  isTouched: boolean;
  /** Someone pressed it: it does not go away with the pointer. */
  isPinned: boolean;
}

export interface ColorAtCaret {
  open: OpenColor | undefined;
  card: RefObject<HTMLDivElement | null>;
  /** Opens the card of the colour at an offset. False when there is none. */
  openAt: (offset: number) => boolean;
  change: (id: number, value: string) => void;
  setAll: (isAll: boolean) => void;
  /** The colour from before, and away with the card. */
  back: () => void;
  save: (hex: string) => void;
  close: () => void;
  onCardEnter: () => void;
  onCardLeave: () => void;
  onCardPress: () => void;
}

const slice = (text: string, { from, to }: TextRange): string => text.slice(from, to);

/** The same colour in another text, or undefined when somebody changed it. */
function moved(at: ColorAt, before: string, after: string, edits: readonly TextEdit[]): ColorAt | undefined {
  const from = mapOffset(at.from, edits);
  const found = colorAt(after, from);
  return found?.from === from && slice(after, found) === slice(before, at) ? found : undefined;
}

function follow(open: OpenColor, text: string, edits: readonly TextEdit[]): OpenColor | undefined {
  const { named } = open;
  const at = moved(open.at, open.text, text, edits);
  const definition = named && moved(named.at, open.text, text, edits);
  if (!at || (named && !definition)) return undefined;
  return { ...open, text, at, ...(named && definition ? { named: { ...named, at: definition } } : {}) };
}

/** The colour of the code under the pointer, or the one that was pressed, and what changes it. All its changes are one step to undo. */
export function useColorAt({ area, mirror, metrics, text, isEnabled, put }: Options): ColorAtCaret {
  const [open, setOpen] = useState<OpenColor>();
  const card = useRef<HTMLDivElement>(null);
  /** It stays after the card closes, for the last colour of a wheel that was still moving. */
  const latest = useRef<OpenColor>(undefined);
  const isShown = useRef(false);
  const isPutting = useRef(false);
  const ids = useRef(0);
  const timer = useRef<{ run: ReturnType<typeof setTimeout>; at?: number }>(undefined);
  /** The place whose card was sent away: it waits for the pointer to go and come back. */
  const quiet = useRef<number>(undefined);
  const isSamePress = useRef(false);

  const keep = useCallback((next: OpenColor | undefined): void => {
    latest.current = next;
    if (isShown.current) setOpen(next);
  }, []);
  const wait = useCallback((ms?: number, run?: () => void, at?: number): void => {
    clearTimeout(timer.current?.run);
    timer.current = ms === undefined || !run ? undefined : { run: setTimeout(run, ms), ...(at === undefined ? {} : { at }) };
  }, []);

  const hide = useCallback((): void => {
    wait();
    if (!isShown.current) return;
    const hadFocus = card.current?.contains(document.activeElement);
    quiet.current = latest.current?.at.from;
    isShown.current = false;
    setOpen(undefined);
    if (hadFocus && !isCoarse()) area.current?.focus({ preventScroll: true });
  }, [area, wait]);
  /** The place is not the one that opened any more: nothing else is written in it. */
  const drop = useCallback((): void => {
    hide();
    latest.current = undefined;
  }, [hide]);

  const show = useCallback(
    (offset: number, isPinned: boolean): boolean => {
      const now = area.current?.value ?? '';
      const at = colorAt(now, offset);
      if (!at) return false;
      wait();
      const definition = at.definition && colorAt(now, at.definition.from);
      const named = at.name !== undefined && definition ? { name: at.name, uses: at.uses, at: definition, before: slice(now, definition) } : undefined;
      isShown.current = true;
      keep({ id: ++ids.current, text: now, at, before: slice(now, at), beforeHex: at.hex, isAll: named !== undefined, isTouched: false, isPinned, ...(named ? { named } : {}) });
      return true;
    },
    [area, keep, wait],
  );

  /** Writes and leaves the caret on its word. */
  const write = useCallback(
    (from: number, to: number, insert: string, mode: HistoryMode): string | undefined => {
      const ta = area.current;
      if (!ta) return undefined;
      const { selectionStart, selectionEnd, selectionDirection, scrollTop, scrollLeft } = ta;
      const edits = [{ index: from, remove: to - from, insert }];
      isPutting.current = true;
      try {
        put(from, to, insert, mode);
      } finally {
        isPutting.current = false;
      }
      ta.setSelectionRange(mapOffset(selectionStart, edits), mapOffset(selectionEnd, edits), selectionDirection);
      ta.scrollTop = scrollTop;
      ta.scrollLeft = scrollLeft;
      return ta.value;
    },
    [area, put],
  );

  /** One of the two places of the colour with another value. Undefined when it is not there now. */
  const written = useCallback(
    (now: OpenColor, place: 'at' | 'named', value: string): OpenColor | undefined => {
      const target = place === 'at' ? now.at : now.named?.at;
      if (!target || slice(now.text, target) === value) return now;
      if (area.current?.value !== now.text) return undefined;
      const insert = colorText(target, value);
      const next = write(target.from, target.to, insert, now.isTouched ? 'skip' : 'push');
      if (next === undefined) return undefined;
      const edits = [{ index: target.from, remove: target.to - target.from, insert }];
      const inside = insert === value ? 0 : 1;
      const at = colorAt(next, mapOffset(now.at.from, edits) + (place === 'at' ? inside : 0));
      const definition = now.named && colorAt(next, mapOffset(now.named.at.from, edits) + (place === 'named' ? inside : 0));
      if (!at || (now.named && !definition)) return undefined;
      return { ...now, text: next, at, isTouched: true, ...(now.named && definition ? { named: { ...now.named, at: definition } } : {}) };
    },
    [area, write],
  );

  /** The definition has the colour when the change is for all, and the place when it is only for it. */
  const apply = useCallback(
    (now: OpenColor, value: string): void => {
      const own = now.isAll && now.named ? now.before : value;
      const given = now.named && (now.isAll ? value : now.named.before);
      // The definition goes first: with the name back in its place, the colour is already the new one.
      const first = given === undefined ? now : written(now, 'named', given);
      const next = first && written(first, 'at', own);
      if (next) keep(next);
      else drop();
    },
    [written, keep, drop],
  );

  const change = useCallback(
    (id: number, value: string): void => {
      const now = latest.current;
      if (now?.id !== id) return;
      // The line that names a colour only takes a hex: a name can still be on its way when the change becomes for all.
      const isForLine = now.at.defines !== undefined || (now.named !== undefined && now.isAll);
      if (!isForLine || isHexColor(value)) apply(now, value);
    },
    [apply],
  );
  const setAll = (isAll: boolean): void => {
    const now = latest.current;
    if (!now?.named || now.isAll === isAll) return;
    const next = { ...now, isAll, isPinned: true };
    if (!now.isTouched) keep(next);
    else apply(next, now.isAll ? slice(now.text, now.named.at) : longHex(now.at.hex));
  };
  const back = (): void => {
    const now = latest.current;
    if (now?.isTouched) {
      const first = now.named ? written(now, 'named', now.named.before) : now;
      if (first) written(first, 'at', now.before);
    }
    drop();
  };
  const save = (hex: string): void => {
    const now = latest.current;
    const fix = now && isHexColor(hex) ? namedColor(now.text, now.at, hex) : undefined;
    if (!now || !fix || area.current?.value !== now.text) return;
    const all = mended(now.text, fix, area.current.selectionStart);
    if (!all || write(all.from, all.to, all.insert, now.isTouched ? 'skip' : 'push') === undefined) return;
    show(mapOffset(now.at.from, fix.edits.slice(0, 1).map(({ from, to, insert }) => ({ index: from, remove: to - from, insert }))), true);
  };

  useLayoutEffect(() => {
    const now = latest.current;
    // The text of its own writes can be shown before they are over.
    if (isPutting.current || !now || now.text === text) return;
    const next = follow(now, text, textEdits(now.text, text));
    if (next) keep(next);
    else drop();
  }, [text, keep, drop]);
  useEffect(() => {
    if (!isEnabled) drop();
  }, [isEnabled, drop]);
  useEffect(() => () => clearTimeout(timer.current?.run), []);

  const isOpen = open !== undefined;
  const dismiss = useCallback((): void => {
    if (!isSamePress.current) hide();
    isSamePress.current = false;
  }, [hide]);
  useDismissOnPress(isOpen, card, dismiss);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // In the box of the hex, Escape is for what is being written there.
      if (e.target instanceof HTMLInputElement && e.target.type === 'text' && card.current?.contains(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      hide();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [isOpen, hide]);

  useEffect(() => {
    const ta = area.current;
    if (!ta || !isEnabled) return;

    const under = ({ clientX, clientY }: MouseEvent): number | undefined => {
      if (!mirror.current) return undefined;
      const { left, top } = ta.getBoundingClientRect();
      const line = Math.floor((clientY - top + ta.scrollTop - metrics.y) / metrics.line);
      const start = lineStarts(ta.value)[line];
      const colors = (tonesOf(ta.value)[line] ?? []).filter(({ color }) => color !== undefined);
      if (start === undefined || colors.length === 0) return undefined;
      const x = clientX - left;
      const room = isCoarse() ? FINGER_ROOM : 0;
      const xOf = (offset: number): number => (mirror.current ? caretPoint(mirror.current, ta, offset, metrics).x : 0);
      const found = colors.find(({ from, to }) => xOf(start + from) - room <= x && x <= xOf(start + to) + room);
      return found && colorAt(ta.value, start + found.from)?.from;
    };
    const isLoose = (): boolean => isShown.current && latest.current?.isPinned === false && !latest.current.isTouched;
    const leaveSoon = (): void => {
      if (isLoose() && (!timer.current || timer.current.at !== undefined)) wait(LEAVE_MS, hide);
    };

    const onMove = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return;
      const at = e.buttons === 0 ? under(e) : undefined;
      ta.style.cursor = at === undefined ? '' : 'pointer';
      if (at !== quiet.current) quiet.current = undefined;
      if (isShown.current && !isLoose()) return;
      if (at === undefined) {
        if (isShown.current) leaveSoon();
        else wait();
      } else if (isShown.current && latest.current?.at.from === at) wait();
      else if (at !== quiet.current && timer.current?.at !== at) wait(HOVER_MS, () => show(at, false), at);
    };
    const onLeave = (): void => {
      quiet.current = undefined;
      if (isShown.current) leaveSoon();
      else wait();
    };
    const onDown = (e: PointerEvent): void => {
      const at = under(e);
      isSamePress.current = isShown.current && at !== undefined && latest.current?.at.from === at;
    };
    const onMouseDown = (e: MouseEvent): void => {
      // On a phone a colour opens its card, and not the keyboard.
      if (isCoarse() && document.activeElement !== ta && under(e) !== undefined) e.preventDefault();
    };
    const onClick = (e: MouseEvent): void => {
      const at = ta.selectionStart === ta.selectionEnd || isCoarse() ? under(e) : undefined;
      if (at === undefined) return;
      if (isShown.current && latest.current?.at.from === at) keep({ ...latest.current, isPinned: true });
      else show(at, true);
      if (isCoarse()) ta.blur();
    };
    const onInput = (): void => {
      if (isPutting.current) return;
      wait();
      drop();
    };
    ta.addEventListener('pointermove', onMove);
    ta.addEventListener('pointerleave', onLeave);
    ta.addEventListener('pointerdown', onDown);
    ta.addEventListener('mousedown', onMouseDown);
    ta.addEventListener('click', onClick);
    ta.addEventListener('input', onInput);
    return () => {
      ta.style.cursor = '';
      ta.removeEventListener('pointermove', onMove);
      ta.removeEventListener('pointerleave', onLeave);
      ta.removeEventListener('pointerdown', onDown);
      ta.removeEventListener('mousedown', onMouseDown);
      ta.removeEventListener('click', onClick);
      ta.removeEventListener('input', onInput);
    };
  }, [area, mirror, metrics, isEnabled, show, hide, drop, keep, wait]);

  return {
    open,
    card,
    openAt: (offset) => show(offset, true),
    change,
    setAll,
    back,
    save,
    close: hide,
    onCardEnter: () => wait(),
    onCardLeave: () => {
      const now = latest.current;
      if (now && !now.isPinned && !now.isTouched) wait(LEAVE_MS, hide);
    },
    onCardPress: () => {
      const now = latest.current;
      if (now && !now.isPinned) keep({ ...now, isPinned: true });
    },
  };
}
