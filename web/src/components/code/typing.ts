/** What a key writes when it is more than its letter: the text, and how many letters before its end the caret stays. */
export interface Typed {
  text: string;
  back: number;
}

const CLOSERS: Readonly<Record<string, string>> = { '[': ']', '"': '"' };
/** Right before a word, a bracket or some quotes are for that word. */
const FREE = /^(?:[\s,\]:]|$)/;

const quotesBefore = (text: string, at: number): number => text.slice(text.lastIndexOf('\n', at - 1) + 1, at).split('"').length - 1;

/** What opens closes by itself in .oak, and what is closed already is only passed over. Undefined for a letter that is only itself. */
export function typedPair(text: string, at: number, letter: string): Typed | 'over' | undefined {
  const next = text[at] ?? '';
  const isOpen = quotesBefore(text, at) % 2 === 1;
  if (letter === ']') return next === ']' && !isOpen ? 'over' : undefined;
  const closer = CLOSERS[letter];
  if (closer === undefined) return undefined;
  if (letter === '"' && isOpen) return next === '"' ? 'over' : undefined;
  // The third quotes in a row are those of a body.
  if (isOpen || (letter === '"' && text.slice(0, at).endsWith('""')) || !FREE.test(text.slice(at, at + 1))) return undefined;
  return { text: letter + closer, back: 1 };
}

/** The caret is between a bracket or some quotes with nothing inside, which go together. */
export const isEmptyPair = (text: string, at: number): boolean => at > 0 && ['[]', '""'].includes(text.slice(at - 1, at + 1));

/** An arrow does not touch the word before it. */
export const spaced = (text: string, at: number, insert: string): string => (insert.startsWith('->') && at > 0 && !/\s/.test(text[at - 1] ?? '') ? ` ${insert}` : insert);
