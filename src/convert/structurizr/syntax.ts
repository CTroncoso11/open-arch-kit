import { convertGrowthTexts } from '../../i18n/convert-growth.js';
import { oneLine } from '../shared.js';

/** The deepest models have about ten: a workspace, its model, groups, a system, a container and a component. */
const MAX_DEPTH = 50;

export interface StToken {
  kind: 'word' | 'string';
  value: string;
}

export interface StStatement {
  tokens: StToken[];
  children: StStatement[];
  /** A `{ … }` block followed the statement, even an empty one. */
  hasBlock: boolean;
  line: number;
}

/** What may stand between two tokens: blanks, comments, and a line end hidden by a backslash. */
const GAP = /(?:[^\S\n]+|\\\n|\/\/[^\n]*|\/\*[^]*?(?:\*\/|$))+/y;
/** From the opening quote up to the closing one, or up to the end of the line without it. */
const STRING = /"(?:[^"\\\n]+|\\[^\n])*/y;
/**
 * An arrow, or all that comes before the next blank, brace, quote or arrow.
 * An arrow with a name starts at the first dash of a row, so the other dashes do not look for one.
 */
const WORD = /->|--[\w.-]{1,200}->|(?:[^\s{}"\\-]+|\\(?!\n)|-(?!>|(?<!--)-[\w.-]{1,200}->))+/y;
/** The mark around a text of several lines. */
const BLOCK = '"""';
const LINE_REST = /[^\n]*/y;

/** Where the match of a sticky pattern that starts at `from` ends; `from` itself when there is none. */
function endOf(pattern: RegExp, text: string, from: number): number {
  pattern.lastIndex = from;
  return pattern.test(text) ? pattern.lastIndex : from;
}

const unescape = (raw: string): string => (raw.includes('\\') ? raw.replace(/\\([^])/g, (_pair, c: string) => (c === 'n' ? '\n' : c)) : raw);

/** Statements and their `{ }` blocks. */
export function readStatements(source: string): StStatement[] {
  const text = source.replace(/\r\n?/g, '\n');
  const root: StStatement[] = [];
  /** Past it, a text of several lines would look for its end in vain. */
  const lastBlock = text.lastIndexOf(BLOCK);
  /** The lists around the block that is read now. */
  const outer: StStatement[][] = [];
  let siblings = root;
  let current: StStatement | undefined;
  let line = 1;
  let lineEnd = text.indexOf('\n');
  let at = 0;
  for (;;) {
    at = endOf(GAP, text, at);
    const c = text[at];
    if (c === undefined) return root;
    if (c === '\n') {
      current = undefined;
      at++;
    } else if (c === '{') {
      const owner = current ?? siblings.at(-1);
      if (outer.push(siblings) > MAX_DEPTH) throw new Error(convertGrowthTexts().tooDeep(MAX_DEPTH));
      siblings = [];
      if (owner && !owner.hasBlock) {
        owner.hasBlock = true;
        siblings = owner.children;
      }
      current = undefined;
      at++;
    } else if (c === '}') {
      siblings = outer.pop() ?? siblings;
      current = undefined;
      at++;
    } else if (c === '#' && !current) {
      at = endOf(LINE_REST, text, at);
    } else {
      if (!current) {
        for (; lineEnd !== -1 && lineEnd < at; lineEnd = text.indexOf('\n', lineEnd + 1)) line++;
        current = { tokens: [], children: [], hasBlock: false, line };
        siblings.push(current);
      }
      if (at + BLOCK.length <= lastBlock && text.startsWith(BLOCK, at)) {
        const end = text.indexOf(BLOCK, at + BLOCK.length);
        current.tokens.push({ kind: 'string', value: oneLine(text.slice(at + BLOCK.length, end)) });
        at = end + BLOCK.length;
      } else if (c === '"') {
        const end = endOf(STRING, text, at);
        current.tokens.push({ kind: 'string', value: unescape(text.slice(at + 1, end)) });
        at = text[end] === '"' ? end + 1 : end;
      } else {
        const end = endOf(WORD, text, at);
        current.tokens.push({ kind: 'word', value: text.slice(at, end) });
        at = end;
      }
    }
  }
}
