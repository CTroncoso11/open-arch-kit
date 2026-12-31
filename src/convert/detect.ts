import { isExcalidrawDocument } from './excalidraw/schema.js';
import type { ImportFormat } from './index.js';
import { MERMAID_HEADER } from './mermaid/index.js';
import { replaceClosed } from './mermaid/text.js';

const BY_EXTENSION: [RegExp, ImportFormat][] = [
  [/\.excalidraw(\.json)?$/i, 'excalidraw'],
  [/\.(mmd|mermaid)$/i, 'mermaid'],
  [/\.d2$/i, 'd2'],
  [/\.dsl$/i, 'structurizr'],
];

/** First meaningful line, skipping blank lines, comments, front-matter and Mermaid directives. */
function firstLine(text: string): string {
  const plain = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/^\s*---\n[\s\S]*?\n---[ \t]*\n/, '');
  const body = replaceClosed(plain, '}%%', /%%\{[\s\S]*?\}%%/g, () => '');
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('%%') || line.startsWith('#') || line.startsWith('//') || line.startsWith('/*') || line.startsWith('*')) continue;
    return line;
  }
  return '';
}

const D2_KEY = /^\s*[\w"'][\w\s.'"/()-]*$/;
/** `a -> b: label {`: names joined by arrows, and at most one colon after them. */
function isD2Line(line: string): boolean {
  if (line === '}') return true;
  const [names = '', , ...more] = line.split(':', 3);
  return more.length === 0 && (line.includes(':') ? names : names.replace(/\{$/, '')).split(/<->|->|<-/).every((name) => D2_KEY.test(name));
}
const D2_STRONG = /(<->|->|<-|\s--\s)|[{}]\s*$|^(direction|vars|classes|shape|style|label|icon)\s*:|\.(shape|style|label|icon|class)\b/;

/** Parses only text that starts like a JSON object and names Excalidraw, so plain text stays cheap. */
function looksLikeExcalidraw(text: string): boolean {
  const t = text.trim().replace(/^\uFEFF/, '');
  if (!t.startsWith('{') || !t.includes('"excalidraw')) return false;
  try {
    return isExcalidrawDocument(JSON.parse(t));
  } catch {
    return false;
  }
}

/** Whether what follows the first word of a line makes it the name of a D2 shape, and not a word of another language. */
export const isD2Name = (rest: string): boolean => /^\s*(?:<->|->|<-|--|:|\.)/.test(rest);

function looksLikeMermaidHeader(line: string): boolean {
  const m = MERMAID_HEADER.exec(line);
  if (!m) return false;
  const rest = line.slice(m[0].length);
  if (isD2Name(rest)) return false;
  return /^gitGraph/i.test(line) || !(/:/.test(rest.split(';')[0] ?? '') || /\{\s*$/.test(rest));
}

/** `|md … |` and |` … `| as an empty text. After the last line that closes one there is nothing to look for. */
function withoutBlocks(text: string): string {
  const without = (from: string, closing: RegExp, block: RegExp): string => {
    const last = [...from.matchAll(closing)].at(-1);
    const end = last ? last.index + last[0].length : 0;
    return from.slice(0, end).replace(block, '""') + from.slice(end);
  };
  const plain = without(text, /\n[^\S\n]*`\|/g, /\|`[a-z]*[ \t]*\n[^]*?\n[^\S\n]*`\|/g);
  return without(plain, /\n[^\S\n]*\|+/g, /(?<!\|)\|+[a-z]*[ \t]*\n[\s\S]*?\n[^\S\n]*\|+/g);
}

function looksLikeD2(text: string): boolean {
  const lines = withoutBlocks(text)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  if (lines.length === 0 || !lines.some((l) => D2_STRONG.test(l))) return false;
  return lines.filter((l) => isD2Line(l)).length / lines.length >= 0.6;
}

export function detect(raw: string, filename?: string): ImportFormat | undefined {
  const text = raw.replace(/\r\n?/g, '\n');
  const byExt = filename ? BY_EXTENSION.find(([re]) => re.test(filename))?.[1] : undefined;
  if (byExt) return byExt;
  if (looksLikeExcalidraw(text)) return 'excalidraw';
  const first = firstLine(text);
  if (!first) return undefined;
  if (/^```\s*mermaid/i.test(first) || looksLikeMermaidHeader(first)) return 'mermaid';
  if (/^workspace\b/i.test(first) || /^(model|views)\s*\{/.test(first) || /^!(identifiers|include|constant|const|impliedRelationships)\b/.test(first)) return 'structurizr';
  if (/\b(person|softwareSystem|softwaresystem|container|component)\s+"/.test(text) && /\bmodel\s*\{/.test(text)) return 'structurizr';
  return looksLikeD2(text) ? 'd2' : undefined;
}
