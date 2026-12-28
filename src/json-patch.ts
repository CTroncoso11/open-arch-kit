import { applyEdits, findNodeAtLocation, modify, parse, parseTree, type Edit, type FormattingOptions, type JSONPath, type Node } from 'jsonc-parser';
import { isJsonObject, toJson, type JsonValue } from './json-value.js';

function formatting(text: string): FormattingOptions {
  const indent = /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ';
  const tabs = indent.startsWith('\t');
  return { insertSpaces: !tabs, tabSize: tabs ? 1 : indent.length, eol: text.includes('\r\n') ? '\r\n' : '\n' };
}

const same = (a: JsonValue | undefined, b: JsonValue | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

interface Change {
  path: JSONPath;
  value: JsonValue | undefined;
  /** An array item to insert at the last index of path, or to remove when value is undefined. */
  item?: boolean;
}

/** Items equal at the start and at the end of two arrays (the suffix never overlaps the prefix). */
function common(before: readonly JsonValue[], after: readonly JsonValue[]): { head: number; tail: number } {
  const max = Math.min(before.length, after.length);
  let head = 0;
  while (head < max && same(before[head], after[head])) head++;
  let tail = 0;
  while (tail < max - head && same(before[before.length - 1 - tail], after[after.length - 1 - tail])) tail++;
  return { head, tail };
}

/** Pure insertions or removals in the middle of an array become element edits, so the other items keep their lines. */
function spliced(before: readonly JsonValue[], after: readonly JsonValue[], path: JSONPath, out: Change[]): boolean {
  const { head, tail } = common(before, after);
  if (head + tail === before.length) {
    after.slice(head, after.length - tail).forEach((value, i) => out.push({ path: [...path, head + i], value, item: true }));
    return true;
  }
  if (head + tail === after.length) {
    for (let i = before.length - tail - 1; i >= head; i--) out.push({ path: [...path, i], value: undefined, item: true });
    return true;
  }
  return false;
}

function diff(before: JsonValue | undefined, after: JsonValue, path: JSONPath, out: Change[]): void {
  if (same(before, after)) return;
  if (isJsonObject(before) && isJsonObject(after)) {
    for (const key of Object.keys(before)) if (!(key in after)) out.push({ path: [...path, key], value: undefined });
    for (const [key, value] of Object.entries(after)) diff(before[key], value, [...path, key], out);
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    if (before.length === after.length) {
      after.forEach((value, i) => diff(before[i], value, [...path, i], out));
      return;
    }
    if (spliced(before, after, path, out)) return;
  }
  out.push({ path, value: after });
}

const replace = (text: string, from: number, to: number, insert: string): string => `${text.slice(0, from)}${insert}${text.slice(to)}`;

/** The item written like its neighbour: on one line, or indented over several lines after `lead` (the line break and indent before it). */
function itemText(value: JsonValue, neighbour: string, lead: string, options: FormattingOptions): string {
  if (!neighbour.includes('\n')) return JSON.stringify(value);
  const indent = options.insertSpaces ? ' '.repeat(options.tabSize ?? 2) : '\t';
  const base = lead.slice(lead.lastIndexOf('\n') + 1);
  return JSON.stringify(value, null, indent).split('\n').join(`${options.eol ?? '\n'}${base}`);
}

/** Inserts or removes one array item by hand, so the other items keep their exact text. */
function editItem(text: string, path: JSONPath, value: JsonValue | undefined, options: FormattingOptions): string | undefined {
  const index = path.at(-1);
  const root = parseTree(text);
  const list: Node | undefined = root && typeof index === 'number' ? findNodeAtLocation(root, path.slice(0, -1)) : undefined;
  const items = list?.type === 'array' ? (list.children ?? []) : [];
  if (!list || typeof index !== 'number' || items.length === 0) return undefined;
  const end = (n: Node): number => n.offset + n.length;
  const at = items[index];
  const prev = items[index - 1];
  if (value === undefined) {
    if (!at) return undefined;
    const next = items[index + 1];
    if (next) return replace(text, at.offset, next.offset, '');
    return prev ? replace(text, end(prev), end(at), '') : replace(text, list.offset + 1, end(list) - 1, '');
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) return undefined;
  const gap = (a: Node | undefined, b: Node): string => (a ? text.slice(end(a), b.offset).replace(/^\s*,/, '') : text.slice(list.offset + 1, b.offset));
  if (at) {
    const lead = gap(prev, at);
    return replace(text, at.offset, at.offset, `${itemText(value, text.slice(at.offset, end(at)), lead, options)},${lead}`);
  }
  const lead = gap(items[items.length - 2], last);
  return replace(text, end(last), end(last), `,${lead}${itemText(value, text.slice(last.offset, end(last)), lead, options)}`);
}

/**
 * Rewrites JSON text so it holds `next`, touching only what changed: untouched lines keep their
 * layout, so an edit on a compact file stays a small diff.
 */
export function patchJson(text: string, next: JsonValue): string {
  const parsed: unknown = parse(text);
  if (!isJsonObject(parsed) && !Array.isArray(parsed)) return `${JSON.stringify(next, null, 2)}\n`;
  const changes: Change[] = [];
  diff(toJson(parsed), next, [], changes);
  const options = formatting(text);
  let out = text;
  for (const { path, value, item } of changes) {
    const manual = item ? editItem(out, path, value, options) : undefined;
    const edits: Edit[] = manual === undefined ? modify(out, path, value, { formattingOptions: options, isArrayInsertion: item === true && value !== undefined }) : [];
    out = manual ?? applyEdits(out, edits);
  }
  return out;
}
