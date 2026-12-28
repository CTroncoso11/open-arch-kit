import type { Vocab } from '../../api/schemas';
import { collabTexts } from '../../../../src/i18n/collab.ts';
import {
  BODY_FORMATS,
  COLUMN_TYPES,
  COUNT_WITHS,
  HTTP_METHODS,
  METER_KINDS,
  PACKET_OPENS,
  TAP_HINTS,
  WRITE_PARTS,
  WRITE_WITHS,
} from 'oak-format/engine/model/data/types.js';
import { QUERY_SORTS } from 'oak-format/engine/model/data/query-rules.js';
import { CHART_KINDS } from 'oak-format/engine/dsl/vocab.js';
import { SHOW_WITHS } from 'oak-format/engine/model/kinds.js';
import { BRAND_PREFIX } from 'oak-format/engine/model/icons/names.js';

const KEYS = new Set([
  'tech',
  'icon',
  'kind',
  'variant',
  'status',
  'type',
  'layout',
  'iconColor',
  'direction',
  'format',
  'scale',
  'hint',
  'meterAs',
  'open',
  'sort',
  'part',
  'chart',
  'method',
  'with',
]);
const FIELD_ENUMS: Readonly<Record<string, readonly string[]>> = {
  hint: TAP_HINTS,
  meterAs: METER_KINDS,
  open: PACKET_OPENS,
  sort: QUERY_SORTS,
  part: WRITE_PARTS,
  chart: CHART_KINDS,
  method: HTTP_METHODS,
  columnType: COLUMN_TYPES,
  format: BODY_FORMATS,
  with: [...new Set([...SHOW_WITHS, ...WRITE_WITHS, ...COUNT_WITHS])],
};
const BEFORE_CARET = /"([A-Za-z]+)"\s*:\s*"([^"\\]*)$/;
const AFTER_CARET = /^([^"\\]*)"\s*([,}\]]|$)/;

export interface CompletionItem {
  value: string;
  hint: string;
}

export interface CompletionContext {
  field: string;
  prefix: string;
  start: number;
  end: number;
  /** The quotes of the value are closed already. */
  closed: boolean;
}

interface Frame {
  open: '{' | '[';
  key: string | undefined;
}

function containers(text: string, upto: number): Frame[] {
  const stack: Frame[] = [];
  let key: string | undefined;
  let inString = false;
  let start = 0;
  for (let i = 0; i < upto; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\n') inString = false;
      else if (c === '\\') i++;
      else if (c === '"') {
        inString = false;
        let j = i + 1;
        while (j < upto && /\s/.test(text[j] ?? '')) j++;
        if (text[j] === ':') key = text.slice(start + 1, i);
      }
      continue;
    }
    if (c === '"') {
      inString = true;
      start = i;
    } else if (c === '{' || c === '[') {
      stack.push({ open: c, key });
      key = undefined;
    } else if (c === '}' || c === ']') {
      stack.pop();
      key = undefined;
    } else if (c === ',') key = undefined;
  }
  return stack;
}

function fieldFor(key: string, text: string, at: number): string {
  if (key === 'type' && containers(text, at).some((f) => f.key === 'columns')) return 'columnType';
  if (key !== 'kind' && key !== 'status') return key;
  const near = containers(text, at)
    .filter((f) => f.open === '[')
    .at(-1)?.key;
  if (key === 'status') return near === 'tasks' ? 'taskStatus' : 'status';
  return near === 'edges' ? 'edgeKind' : near === 'zones' ? 'zoneKind' : 'kind';
}

export function completionContext(text: string, selStart: number, selEnd: number): CompletionContext | undefined {
  if (selStart !== selEnd) return undefined;
  const lineStart = text.lastIndexOf('\n', selStart - 1) + 1;
  const m = BEFORE_CARET.exec(text.slice(lineStart, selStart));
  const key = m?.[1];
  const prefix = m?.[2];
  if (key === undefined || prefix === undefined || !KEYS.has(key)) return undefined;
  const nl = text.indexOf('\n', selStart);
  const tail = AFTER_CARET.exec(text.slice(selStart, nl < 0 ? text.length : nl));
  return {
    field: fieldFor(key, text, lineStart),
    prefix,
    start: selStart - prefix.length,
    end: selStart + (tail?.[1]?.length ?? 0),
    closed: tail !== null,
  };
}

function baseItems(field: string, vocab: Vocab): CompletionItem[] {
  if (field === 'tech') return vocab.tech.map((t) => ({ value: t.key, hint: t.title }));
  if (field === 'icon') return [...vocab.icons.map((value) => ({ value, hint: '' })), { value: BRAND_PREFIX, hint: collabTexts().code.brandHint }];
  const known = vocab.enums[field] ?? [];
  if (known.length > 0) return known.map((value) => ({ value, hint: '' }));
  return (FIELD_ENUMS[field] ?? []).map((value) => ({ value, hint: '' }));
}

export function rank(items: CompletionItem[], prefix: string): CompletionItem[] {
  const p = prefix.toLowerCase();
  const starts = items.filter((it) => it.value.toLowerCase().startsWith(p));
  const rest = items.filter((it) => !starts.includes(it) && `${it.value} ${it.hint}`.toLowerCase().includes(p));
  return [...starts, ...rest];
}

export const completionItems = ({ field, prefix }: CompletionContext, vocab: Vocab): CompletionItem[] => rank(baseItems(field, vocab), prefix);
