import type { DrawLang } from 'oak-format/engine/model/kinds.js';

export type NumberReading =
  | { kind: 'number'; value: number }
  | { kind: 'empty' }
  /** It is not a number, or not yet. */
  | { kind: 'unreadable' }
  /** It fits two numbers; both are written without doubt. */
  | { kind: 'ambiguous'; whole: string; decimal: string };

interface Marks {
  plain: RegExp;
  grouped: RegExp;
  thousands: RegExp;
  point: string;
}

const MARKS: Readonly<Record<DrawLang, Marks>> = {
  es: { plain: /^[+-]?(?:\d+,?\d*|,\d+)(?:e[+-]?\d+)?$/i, grouped: /^[+-]?[1-9]\d{0,2}(?:\.\d{3})+(?:,\d*)?$/, thousands: /\./g, point: ',' },
  en: { plain: /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i, grouped: /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d*)?$/, thousands: /,/g, point: '.' },
};

/** In Spanish the dot marks thousands, but many people and every program write decimals with it. */
const ONE_DOT_GROUP = /^[+-]?[1-9]\d{0,2}\.\d{3}$/;

/** Without thousands, and exact: it is read back as the same number. */
export const writeNumber = (value: number, lang: DrawLang): string => String(value).replace('.', MARKS[lang].point);

/** A number typed in a table. `1,234` is 1234 in English and 1.234 in Spanish; what can be two numbers is not guessed. */
export function readNumber(typed: string, lang: DrawLang): NumberReading {
  const text = typed.replace(/\s/g, '').replace('−', '-');
  if (text === '') return { kind: 'empty' };
  const { plain, grouped, thousands, point } = MARKS[lang];
  const number = (plainText: string): NumberReading => {
    const value = Number(plainText);
    return Number.isFinite(value) ? { kind: 'number', value } : { kind: 'unreadable' };
  };
  if (plain.test(text)) return number(text.replace(point, '.'));
  if (lang === 'es' && ONE_DOT_GROUP.test(text)) return { kind: 'ambiguous', whole: text.replace('.', ''), decimal: text.replace('.', ',') };
  if (grouped.test(text)) return number(text.replace(thousands, '').replace(point, '.'));
  // A dot that cannot be thousands: a decimal, also in Spanish.
  return MARKS.en.plain.test(text) ? number(text) : { kind: 'unreadable' };
}
