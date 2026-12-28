import { convertTexts } from '../../i18n/convert.js';

const OPS = ['<->', '->', '<-', '--'] as const;
export type D2Op = (typeof OPS)[number];

export interface D2Name {
  text: string;
  /** A quoted name is never a keyword, a wildcard or the `_` of the parent. */
  quoted: boolean;
}

export interface D2Statement {
  /** One path, or the N + 1 ends of a chain of N connections. An end that is not written is an empty path. */
  paths: D2Name[][];
  ops: D2Op[];
  value?: string;
  /** The value was a `|md … |` block string. */
  blockString?: boolean;
  block?: D2Statement[];
  /** The line speaks of a connection that exists, `(a -> b)[0]…`: its only name is the line as written. */
  reference?: boolean;
}

export interface D2Source {
  statements: D2Statement[];
  problems: string[];
}

export const MAX_DEPTH = 200;

/* Every pattern accepts the empty text, so it never fails and never goes back. */

const BLANKS = /(?:[^\S\n]+|\\\n)*/y;
/** What may stand between two statements. A block comment that is not closed runs to the end. */
const GAP = /(?:[\s;]+|\\\n|#[^\n]*|"""[^]*?(?:"""|$))*/y;
/** A single `-` or `<` is part of a name; the pairs that make an arrow are not. */
const BARE_NAME = /[^\n;:.{}#<-]*(?:(?:-(?![->])|<(?!-)|(?<=\\)\n)[^\n;:.{}#<-]*)*/y;
/** In a value, `#` starts a comment only after a space. */
const BARE_VALUE = /[^\n;{}#]*(?:(?:(?<!\s)#|(?<=\\)\n)[^\n;{}#]*)*/y;
const ARRAY = /\[?[^\]]*\]?/y;
const PIPES = /\|*/y;
const LANGUAGE = /[^\s|]*/y;
const REFERENCE = /[^\n;:{}]*/y;
const DOUBLE_QUOTED = /[^"\\\n]*(?:\\[^]?[^"\\\n]*)*/y;
const SINGLE_QUOTED = /[^'\\\n]*(?:\\[^]?[^'\\\n]*)*/y;

/** A backslash at the end of a line joins the next line. */
const joinLines = (text: string): string => (text.includes('\\\n') ? text.replace(/\\\n[^\S\n]*/g, '') : text);

const unescape = (text: string): string => (text.includes('\\') ? joinLines(text).replace(/\\([^])/g, (_, c: string) => (c === 'n' ? '\n' : c)) : text);

/**
 * Reads D2 text, with LF line ends, into its tree of statements. It does not know what the keys mean.
 * What cannot be read is skipped; a closing brace without its opening one ends the reading.
 */
export function readD2(text: string): D2Source {
  const problems: string[] = [];
  let pos = 0;
  let line = 1;
  let countedTo = 0;

  const take = (pattern: RegExp): string => {
    pattern.lastIndex = pos;
    const found = pattern.exec(text)?.[0] ?? '';
    pos += found.length;
    return found;
  };

  const accept = (char: string): boolean => {
    if (text[pos] !== char) return false;
    pos++;
    return true;
  };

  const arrow = (): D2Op | undefined => {
    const op = OPS.find((o) => text.startsWith(o, pos));
    if (op) pos += op.length;
    return op;
  };

  const lineHere = (): number => {
    for (let i = text.indexOf('\n', countedTo); i !== -1 && i < pos; i = text.indexOf('\n', i + 1)) {
      line++;
      countedTo = i + 1;
    }
    return line;
  };

  const quoted = (): string | undefined => {
    const mark = text[pos];
    if (mark !== '"' && mark !== "'") return undefined;
    pos++;
    const body = unescape(take(mark === '"' ? DOUBLE_QUOTED : SINGLE_QUOTED));
    if (accept(mark)) return body;
    if (pos < text.length) problems.push(convertTexts().d2.unclosedQuotes(lineHere()));
    return body.trimEnd();
  };

  const path = (): D2Name[] => {
    const names: D2Name[] = [];
    do {
      take(BLANKS);
      const start = quoted();
      const rest = joinLines(take(BARE_NAME)).trimEnd();
      names.push({ text: start === undefined ? rest : start + rest, quoted: start !== undefined });
      take(BLANKS);
    } while (accept('.'));
    const [first] = names;
    return names.length === 1 && first?.text === '' && !first.quoted ? [] : names;
  };

  const blockString = (): string => {
    const fence = take(PIPES);
    take(LANGUAGE);
    const end = text.indexOf(fence, pos);
    const body = text.slice(pos, end === -1 ? undefined : end);
    pos = end === -1 ? text.length : end + fence.length;
    return body;
  };

  const value = (): Pick<D2Statement, 'value' | 'blockString'> => {
    take(BLANKS);
    switch (text[pos]) {
      case '|':
        return { value: blockString(), blockString: true };
      case '[':
        return { value: take(ARRAY) };
      case '#':
        return { value: '' };
      default:
        return { value: quoted() ?? joinLines(take(BARE_VALUE)).trimEnd().replaceAll('\\n', '\n') };
    }
  };

  const statements = (depth: number): D2Statement[] => {
    if (depth > MAX_DEPTH) throw new Error(convertTexts().d2.tooDeep(MAX_DEPTH));
    const found: D2Statement[] = [];
    for (take(GAP); pos < text.length && !accept('}'); take(GAP)) {
      const s = text[pos] === '(' ? reference(depth) : statement(depth);
      if (s.paths[0]?.length || s.value !== undefined || s.block) found.push(s);
    }
    return found;
  };

  const block = (depth: number): D2Statement[] | undefined => {
    take(BLANKS);
    return accept('{') ? statements(depth + 1) : undefined;
  };

  const statement = (depth: number): D2Statement => {
    const paths = [path()];
    const ops: D2Op[] = [];
    for (let op = arrow(); op; op = arrow()) {
      ops.push(op);
      paths.push(path());
    }
    return { paths, ops, ...(accept(':') ? value() : {}), block: block(depth) };
  };

  const reference = (depth: number): D2Statement => {
    const start = pos;
    take(REFERENCE);
    if (accept(':')) value();
    const written = text.slice(start, pos).trimEnd();
    block(depth);
    return { paths: [[{ text: written, quoted: false }]], ops: [], reference: true };
  };

  return { statements: statements(0), problems };
}
