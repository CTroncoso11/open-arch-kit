import { useMemo, useState, type RefObject } from 'react';
import { numberAt, writeNumber, type NumberAtCaret, type PlayTarget } from './play';
import type { CodeText } from './useCodeText';

interface Options {
  area: RefObject<HTMLTextAreaElement | null>;
  text: string;
  /** Undefined where a number cannot be moved. */
  at: number | undefined;
  /** Something else has the place of the bar; it waits for a number that is moving. */
  isTaken: boolean;
  page: string | undefined;
  put: CodeText['put'];
  play: (line: number, target: PlayTarget) => void;
}

export interface MovedNumber {
  number: NumberAtCaret;
  /** As it is read: `500 ms`. */
  said: string;
  change: (value: number) => void;
  end: () => void;
}

const sayNumber = (word: string): string => word.replace(/(\d)(ms|s|%)$/, '$1 $2');

/** The number at the caret and what moves it. While it moves, its limits stay: the thumb does not jump under the finger. */
export function useNumberAtCaret({ area, text, at, isTaken, page, put, play }: Options): MovedNumber | undefined {
  const [moved, setMoving] = useState<{ number: NumberAtCaret; word: string }>();
  // A slider that comes back to where it was does not tell that it was let go: the caret does, when it leaves.
  const moving = moved && at !== undefined && at >= moved.number.from && at <= moved.number.to ? moved : undefined;
  const found = useMemo(() => (at === undefined || isTaken || moving ? undefined : numberAt(text, at, page)), [text, at, isTaken, page, moving]);
  const number = moving?.number ?? found;
  if (!number) return undefined;
  const word = moving?.word ?? text.slice(number.from, number.to);

  const change = (value: number): void => {
    // Someone else wrote before it in a shared text: its place is not this one now.
    if (area.current?.value.slice(number.from, number.to) !== word) return setMoving(undefined);
    const next = writeNumber(number, value);
    put(number.from, number.to, next, moving ? 'skip' : 'push');
    setMoving({ number: { ...number, value, to: number.from + next.length }, word: next });
  };
  const end = (): void => {
    setMoving(undefined);
    if (number.play) play(number.line, number.play);
  };
  return { number, said: sayNumber(word), change, end };
}
