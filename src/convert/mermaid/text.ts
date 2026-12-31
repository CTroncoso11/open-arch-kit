import type { Direction } from 'oak-format/engine/types.js';
import { type Losses, unquote } from '../shared.js';

import { convertTexts } from '../../i18n/convert.js';

export { oneLine } from '../shared.js';

interface SourceLine {
  text: string;
  /** 1-based line number in the original text. */
  n: number;
}

export interface MermaidSource {
  /** Diagram keyword as written ("flowchart", "sequenceDiagram", …). */
  header: string;
  /** Rest of the header line ("LR", "title Pets", "TB:"). */
  headerArgs: string;
  /** Body lines after the header, comments removed, indentation kept. */
  lines: SourceLine[];
  title?: string;
  lead?: string;
  mainBranchName?: string;
}

const MAIN_BRANCH = /['"]?mainBranchName['"]?\s*:\s*['"]?([\w./-]+)['"]?/;
const ONLY_MAIN_BRANCH = /^\s*init\s*:\s*\{\s*['"]?gitGraph['"]?\s*:\s*\{\s*['"]?mainBranchName['"]?\s*:\s*['"][^'"]+['"]\s*(?:,\s*)?\}\s*(?:,\s*)?\}\s*$/;
/** A name of the text: longer ones are junk, and would be compared with themselves letter by letter. */
export const NAME_MAX = 500;

/** Replaces only up to the last `closer`: past it, each opening would look for its end through the rest of the text. */
export function replaceClosed(text: string, closer: string, pattern: RegExp, by: (...found: string[]) => string): string {
  const last = text.lastIndexOf(closer);
  if (last === -1) return text;
  const end = last + closer.length;
  return text.slice(0, end).replace(pattern, by) + text.slice(end);
}

/** Mermaid draws a row of blanks as one; the indentation stays. */
const withSingleBlanks = (line: string): string => line.replace(/(?<=\S)\s{2,}/g, ' ');

/** Cuts a trailing `%% comment` that is outside quotes and preceded by whitespace. */
function stripTrailingComment(line: string): string {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === '%' && line[i + 1] === '%' && (i === 0 || /\s/.test(line[i - 1] ?? ''))) return line.slice(0, i).trimEnd();
  }
  return line;
}

export function readSource(text: string, losses: Losses): MermaidSource {
  let body = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let title: string | undefined;
  let lead: string | undefined;
  let mainBranchName: string | undefined;

  const front = /^\s*---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(body);
  if (front) {
    const yaml = front[1] ?? '';
    const t = /^title\s*:\s*(.+)$/m.exec(yaml);
    if (t?.[1]) title = unquote(t[1]);
    mainBranchName = MAIN_BRANCH.exec(yaml)?.[1];
    const other = yaml.split('\n').filter((l) => l.trim() && !/^\s*(title|config|gitGraph|mainBranchName)\s*:/.test(l));
    if (other.length > 0) losses.add(convertTexts().mermaid.frontMatterConfig);
    body = '\n'.repeat((front[0].match(/\n/g) ?? []).length) + body.slice(front[0].length);
  }

  body = replaceClosed(body, '}%%', /%%\{([\s\S]*?)\}%%/g, (whole, inner) => {
    mainBranchName ??= MAIN_BRANCH.exec(inner)?.[1];
    if (!ONLY_MAIN_BRANCH.test(inner)) losses.add(convertTexts().mermaid.initDirective);
    return whole.replace(/[^\n]/g, '');
  });

  const all = body.split('\n').map((raw, i): SourceLine => ({ text: raw.trimStart().startsWith('%%') ? '' : withSingleBlanks(stripTrailingComment(raw)), n: i + 1 }));
  const lines: SourceLine[] = [];
  let header: SourceLine | undefined;
  for (let i = 0; i < all.length; i++) {
    const line = all[i];
    if (!line) continue;
    const t = line.text.trim();
    if (!header) {
      if (t) header = line;
      continue;
    }
    const acc = /^acc(Title|Descr)\s*(:|\{)\s*(.*)$/.exec(t);
    if (acc) {
      let value = acc[3] ?? '';
      if (acc[2] === '{') {
        const parts: string[] = [value.replace(/\}\s*$/, '')];
        while (!value.includes('}') && i + 1 < all.length) {
          i++;
          value = all[i]?.text ?? '';
          parts.push(value.replace(/\}\s*$/, ''));
        }
        value = parts.map((p) => p.trim()).filter(Boolean).join(' ');
      }
      if (acc[1] === 'Title') title ??= value.trim();
      else lead = value.trim();
      continue;
    }
    lines.push(line);
  }
  if (!header) throw new Error(convertTexts().mermaid.empty);
  const h = /^([A-Za-z][\w-]*)(.*)$/.exec(header.text.trim());
  return {
    header: h?.[1] ?? '',
    headerArgs: (h?.[2] ?? '').trim(),
    lines,
    ...(title !== undefined ? { title } : {}),
    ...(lead !== undefined ? { lead } : {}),
    ...(mainBranchName !== undefined ? { mainBranchName } : {}),
  };
}

/** The statements of a line, which may have several. A `;` that closes a code such as `#59;`, or in quotes, ends nothing. */
export function statementsOf(line: string, isStatement: (text: string) => boolean): string[] {
  if (!line.includes(';')) return [line];
  const pieces: string[] = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (line[i] !== ';' || quoted || /[#&]#?\w{1,31}$/.test(line.slice(Math.max(0, i - 32), i))) continue;
    pieces.push(line.slice(start, i));
    start = i + 1;
  }
  pieces.push(line.slice(start));
  const out: string[] = [];
  for (const piece of pieces) {
    const before = out.at(-1);
    // What does not start a statement was only text with a `;` in it.
    if (before === undefined || piece.trim() === '' || isStatement(piece.trim())) out.push(piece);
    else out[out.length - 1] = `${before};${piece}`;
  }
  return out;
}

const NAMED: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'", num: '#', semi: ';' };

const LAST_CODE_POINT = 0x10ffff;

function decodeEntities(s: string): string {
  return s
    .replace(/[#&]#?(\d+);/g, (whole, d: string) => (Number(d) <= LAST_CODE_POINT ? String.fromCodePoint(Number(d)) : whole))
    .replace(/[#&](quot|amp|lt|gt|nbsp|apos|num|semi);/g, (_m, k: string) => NAMED[k] ?? '');
}

/** `_text_` in a line: past the last closing mark there is nothing to look for. */
function withoutItalics(line: string): string {
  const closed = /^.*_(?=\s|$)/.exec(line)?.[0] ?? '';
  return closed.replace(/(^|\s)_(.+?)_(?=\s|$)/g, '$1$2') + line.slice(closed.length);
}

/**
 * Plain text of a Mermaid label: quotes, markdown strings, entity codes, Font Awesome prefixes and inline HTML removed.
 * Line breaks (`<br>`, newlines) come back as "\n".
 */
export function decodeText(raw: string): string {
  let s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1);
  if (s.length >= 2 && s.startsWith('`') && s.endsWith('`')) {
    s = s
      .slice(1, -1)
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/__(.+?)__/g, '$1')
      .replace(/\*(.+?)\*/g, '$1')
      .split('\n')
      .map(withoutItalics)
      .join('\n');
  }
  s = replaceClosed(s.replace(/<br\s*\/?>/gi, '\n'), '>', /<\/?(?:b|i|u|em|strong|small|sub|sup|span|code|big|p)(?:\s[^>]*)?>/gi, () => '')
    .replace(/\bfa[bsrl]?:fa-[\w-]+\s*/g, '');
  s = decodeEntities(s);
  return s
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l, i, all) => l !== '' || (i > 0 && i < all.length - 1))
    .join('\n')
    .trim();
}

export function directionOf(token: string | undefined, losses: Losses): Direction | undefined {
  switch (token?.toUpperCase()) {
    case 'LR':
      return 'right';
    case 'TB':
    case 'TD':
      return 'down';
    case 'RL':
      losses.add(convertTexts().mermaid.rightToLeft);
      return 'right';
    case 'BT':
      losses.add(convertTexts().mermaid.bottomToTop);
      return 'down';
    default:
      return undefined;
  }
}

/** Base fields every importer carries over from front-matter and accessibility lines. */
export function baseFields(src: MermaidSource): { title?: string; lead?: string } {
  return { ...(src.title ? { title: src.title } : {}), ...(src.lead ? { lead: src.lead } : {}) };
}
