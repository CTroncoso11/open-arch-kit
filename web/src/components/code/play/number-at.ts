import { codePlayTexts } from '../../../../../src/i18n/code-play.ts';
import { lineAt, lineStarts, lineTextAt } from '../text-lines';
import { playLinesOf } from './play-lines';
import { RANGES, type Limits, type NumberRange, type NumberUnit } from './number-kinds';
import { lineIn, readText } from './read-text';
import type { PlayTarget } from './target';
import { numbersIn, type TextNumber } from './text-numbers';

/** A number of the text that can be moved to see what it does. `from` and `to` are the offsets of all its word, with its unit. */
export interface NumberAtCaret {
  from: number;
  to: number;
  value: number;
  unit: NumberUnit;
  min: number;
  max: number;
  step: number;
  /** What it is, in words. */
  label: string;
  line: number;
  /** What shows the change. */
  play?: PlayTarget;
}

const WORD = /(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(ms|s|%)?$/;

/** The word of a number, when it is the one of the text: what is written with `set` has no word of its own. */
function wordOf(raw: string, { col, endCol }: { col: number; endCol: number }, value: number): { from: number; to: number } | undefined {
  const [word, amount, unit] = WORD.exec(raw.slice(col - 1, endCol - 1)) ?? [];
  if (word === undefined || Math.abs(Number(amount) * (unit === 's' ? 1000 : 1) - value) > 0.5) return undefined;
  return { from: endCol - 1 - word.length, to: endCol - 1 };
}

const isOnGrid = (value: number, step: number): boolean => Math.abs(value / step - Math.round(value / step)) < 1e-6;

/** The step of the kind, or a finer one for a value that is between two of its places. */
function stepFor({ step, isWhole }: NumberRange, value: number): number {
  let fine = step;
  const least = isWhole ? 1 : 0.01;
  while (fine > least && !isOnGrid(value, fine)) fine = Math.max(least, Number((10 ** (Math.ceil(Math.log10(fine) - 1e-9) - 1)).toFixed(2)));
  return fine;
}

/** The easy part of what the engine takes, and as far as the value that is written. */
function rangeFor({ kind, value, limits: own }: TextNumber): { min: number; max: number; step: number } {
  const range = RANGES[kind];
  const [least, most]: Limits = own ?? range.limits;
  const [low, high] = range.easy;
  const step = stepFor(range, value);
  // Limits that come from another number of the text can fall between two places of the slider.
  const min = Math.min(most, value < low ? Math.max(least, value) : Math.max(low, Math.min(Math.ceil(least / step) * step, Math.max(least, value))));
  const max = Math.max(min, value > high ? Math.min(most, value) : Math.min(high, Math.max(Math.floor(most / step) * step, Math.min(most, value))));
  return { min, max, step };
}

/** The word that the caret touches has a digit: without one there is no need to read all the text. */
const touchesDigit = (raw: string, at: number): boolean => /\d/.test(`${/[\w.%-]*$/.exec(raw.slice(0, at))?.[0] ?? ''}${/^[\w.%-]*/.exec(raw.slice(at))?.[0] ?? ''}`);

/** The number under the caret. `page` is the one that is shown, for what plays with it. */
export function numberAt(text: string, offset: number, page?: string): NumberAtCaret | undefined {
  const { start, line: raw } = lineTextAt(text, offset);
  const at = offset - start;
  const read = touchesDigit(raw, at) ? readText(text) : undefined;
  if (!read) return undefined;
  const line = lineAt(lineStarts(text), offset);
  for (const found of numbersIn(text)) {
    const span = read.locate(found.path);
    const word = span?.line === line ? wordOf(raw, span, found.value) : undefined;
    if (!word || at < word.from || at > word.to) continue;
    const { kind, value, owner } = found;
    const owned = owner && lineIn(text, owner);
    const play = owned === undefined ? undefined : playLinesOf(text, page).get(owned);
    return { from: start + word.from, to: start + word.to, value, unit: RANGES[kind].unit, ...rangeFor(found), label: codePlayTexts().numbers[kind], line, ...(play ? { play } : {}) };
  }
  return undefined;
}

const decimalsOf = (step: number): number => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);

/** A time from one second on is said in seconds when it is short that way: `1.5s`. */
const timeText = (ms: number): string => (ms >= 1000 && ms % 10 === 0 ? `${ms / 1000}s` : `${ms}ms`);

/** What to write in the text for a value, always inside of its limits. */
export function writeNumber({ value: old, unit, min, max, step }: Pick<NumberAtCaret, 'value' | 'unit' | 'min' | 'max' | 'step'>, value: number): string {
  const inside = (n: number): number => Math.min(max, Math.max(min, n));
  const asked = Number.isNaN(value) ? old : value;
  // Without the sign of a zero that comes from a negative number.
  const next = inside(Number(inside(asked).toFixed(decimalsOf(step)))) + 0;
  return unit === 'ms' ? timeText(Math.round(next)) : `${next}${unit}`;
}
