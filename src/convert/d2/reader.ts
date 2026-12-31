import { convertTexts } from '../../i18n/convert.js';

export type D2Op = '<->' | '->' | '<-' | '--';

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
  /** The mark around the value, which is text then and never a word of D2. */
  quote?: string;
  /** The value was a `|md … |` block string. */
  blockString?: boolean;
  block?: D2Statement[];
  /** The line speaks of a connection that exists, `(a -> b)[0]…`: its only name is the line as written. */
  reference?: boolean;
  /** `...${name}`, the fields of a variable put here. */
  spread?: boolean;
}

interface D2Source {
  statements: D2Statement[];
  problems: string[];
}

export const MAX_DEPTH = 200;

/* Every pattern accepts the empty text, so it never fails and never goes back. */

const BLANKS = /(?:[^\S\n]+|\\\n)*/y;
/** What may stand between two statements. A block comment that is not closed runs to the end. */
const GAP = /(?:[\s;]+|\\\n|#[^\n]*|"""[^]*?(?:"""|$))*/y;
/** A single `-` or `<` is part of a name; the pairs that make an arrow are not. */
const BARE_NAME = /[^\n;:.{}#<-]*(?:(?:-(?![->])|<(?!-)|(?<=\\)[\n#])[^\n;:.{}#<-]*)*/y;
/** In a value, `#` starts a comment only after a space, and `${name}` is part of the text. */
const BARE_VALUE = /[^\n;{}#]*(?:(?:(?<!\s)#|(?<=\\)\n|(?<=\$)\{[^{}\n]*\})[^\n;{}#]*)*/y;
const ARRAY = /\[?[^\]]*\]?/y;
const PIPES = /\|*/y;
/** What a block string adds to its pipes, so its text can have pipes too: |` … `|. */
const FENCE_MARKS = /[^\s|\p{L}\p{N}_]*/uy;
/** An arrow may have as many dashes as its writer wants. */
const ARROW = /(?:<?-+>?)?/y;
const SPREAD = /(?:\.\.\.\$\{[^{}\n]*\})?/y;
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
    const start = pos;
    const found = take(ARROW);
    if (found.length < 2) {
      pos = start;
      return undefined;
    }
    const left = found.startsWith('<');
    return found.endsWith('>') ? (left ? '<->' : '->') : left ? '<-' : '--';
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
      const rest = joinLines(take(BARE_NAME)).replaceAll('\\#', '#').trimEnd();
      names.push({ text: start === undefined ? rest : start + rest, quoted: start !== undefined });
      take(BLANKS);
    } while (accept('.'));
    const [first] = names;
    return names.length === 1 && first?.text === '' && !first.quoted ? [] : names;
  };

  /** Fences that are nowhere in the rest of the text. */
  const absent = new Set<string>();
  const isAhead = (fence: string): boolean => {
    if (!absent.has(fence) && !text.includes(fence, pos)) absent.add(fence);
    return !absent.has(fence);
  };

  const blockString = (): string => {
    const pipes = take(PIPES);
    const afterPipes = pos;
    const marks = take(FENCE_MARKS);
    let fence = marks + pipes;
    if (marks !== '' && !isAhead(fence)) {
      // Not a fence but the start of the text, as in `|# Title|`.
      fence = pipes;
      pos = afterPipes;
    }
    take(LANGUAGE);
    const end = text.indexOf(fence, pos);
    const body = text.slice(pos, end === -1 ? undefined : end);
    pos = end === -1 ? text.length : end + fence.length;
    return body;
  };

  const value = (): Pick<D2Statement, 'value' | 'quote' | 'blockString'> => {
    take(BLANKS);
    switch (text[pos]) {
      case '|':
        return { value: blockString(), blockString: true };
      case '[':
        return { value: take(ARRAY) };
      case '#':
        return { value: '' };
      case '"':
      case "'": {
        const quote = text[pos];
        return { value: quoted() ?? '', ...(quote !== undefined && { quote }) };
      }
      default:
        return { value: joinLines(take(BARE_VALUE)).trimEnd().replaceAll('\\n', '\n') };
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
    const spread = take(SPREAD);
    if (spread !== '') return { paths: [[{ text: spread, quoted: false }]], ops: [], spread: true };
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
