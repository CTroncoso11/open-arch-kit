import { convertTexts } from '../../i18n/convert.js';
import { Steps } from '../growth.js';
import type { Losses } from '../shared.js';
import type { D2Name, D2Statement } from './reader.js';

/** `${name}` in a text, unless a backslash takes its meaning away. */
const USE = /(?<!\\)\$\{([^{}\n]*)\}/g;
/** What a value costs for each of these letters: short definitions that use each other grow very long. */
const LETTERS_A_STEP = 10;

const keyOf = (path: readonly D2Name[]): string => path.map(({ text }) => text.toLowerCase()).join('.');
const isWord = (name: D2Name | undefined, word: string): boolean => name !== undefined && !name.quoted && name.text.toLowerCase() === word;

/** The values that the `vars` of the drawing define, by their dotted name. */
function definitions(statements: readonly D2Statement[]): Map<string, D2Statement> {
  const found = new Map<string, D2Statement>();
  const add = (s: D2Statement, path: readonly D2Name[]): void => {
    if (s.value !== undefined && path.length > 0) found.set(keyOf(path), s);
    for (const inner of s.block ?? []) if (inner.ops.length === 0) add(inner, [...path, ...(inner.paths[0] ?? [])]);
  };
  for (const s of statements) {
    const [first, ...path] = s.paths[0] ?? [];
    if (s.ops.length === 0 && isWord(first, 'vars')) add(s, path);
  }
  return found;
}

/** The same statements with each `${name}` changed for its value. A name that nobody defined stays as it was written. */
export function withVars(statements: readonly D2Statement[], losses: Losses): readonly D2Statement[] {
  const defined = definitions(statements);
  const values = new Map<string, string>();
  const solving = new Set<string>();
  const steps = new Steps();

  const valueOf = (name: string): string | undefined => {
    const key = name.trim().toLowerCase();
    const known = values.get(key);
    if (known !== undefined) return known;
    const s = defined.get(key);
    if (s?.value === undefined || solving.has(key)) return undefined;
    solving.add(key);
    const value = solve(s) ?? '';
    solving.delete(key);
    values.set(key, value);
    return value;
  };

  const solve = ({ value, quote }: D2Statement): string | undefined => {
    if (value === undefined || quote === "'" || !value.includes('${')) return value;
    const solved = value.replace(USE, (whole, name: string) => {
      const text = valueOf(name);
      if (text === undefined) losses.add(convertTexts().d2.unknownVariable(name.trim()));
      else steps.spend(1 + Math.floor(text.length / LETTERS_A_STEP));
      return text ?? whole;
    });
    return solved;
  };

  const within = (list: readonly D2Statement[]): D2Statement[] =>
    list.map((s) => {
      if (isWord(s.paths[0]?.[0], 'vars')) return s;
      const value = solve(s);
      return { ...s, ...(value !== undefined && { value }), ...(s.block && { block: within(s.block) }) };
    });
  return within(statements);
}
