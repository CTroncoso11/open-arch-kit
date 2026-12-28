import type { Picture, Suggestion, Suggestions } from 'oak-format/engine/analysis/types.js';
import { BRAND_PREFIX } from 'oak-format/engine/model/icons/names.js';
import type { Vocab } from '../../api/schemas';
import { completionContext, completionItems, type CompletionContext, type CompletionItem } from './autocomplete';
import { lookCompletion } from './look-complete';

const MAX_ITEMS = 60;
const HEX = /#[0-9a-f]{3,8}\b/i;

function pictureOf(field: string, { value, hint }: CompletionItem): Picture {
  const color = field === 'paint' ? HEX.exec(hint)?.[0] : undefined;
  if (color) return { kind: 'color', value: color };
  if ((field === 'icon' && value !== BRAND_PREFIX) || field === 'tech') return { kind: 'icon', name: value };
  return { kind: 'glyph', name: field === 'datasets' ? 'table' : field === 'columns' ? 'column' : 'word' };
}

/** The value with its closing quote; the start of a brand leaves the caret before it, to go on. */
function suggestionOf(item: CompletionItem, { field }: CompletionContext): Suggestion {
  const isStart = item.value === BRAND_PREFIX;
  return { label: item.value, insert: `${item.value}"`, help: item.hint, picture: pictureOf(field, item), ...(isStart ? { back: 1, more: true } : {}) };
}

/** What can go in the value of a JSON file where the caret is, as the engine tells it for .oak. */
export function jsonSuggestions(text: string, at: number, vocab: Vocab | undefined): Suggestions | undefined {
  const look = lookCompletion(text, at);
  const ctx = look?.ctx ?? (vocab && completionContext(text, at, at));
  if (!ctx) return undefined;
  const { prefix } = ctx;
  const brands = ctx.field === 'icon' && prefix.startsWith(BRAND_PREFIX) ? prefix.slice(BRAND_PREFIX.length) : undefined;
  const found = look?.items ?? (vocab && brands === undefined ? completionItems(ctx, vocab) : []);
  if (brands === undefined && (found.length === 0 || (found.length === 1 && found[0]?.value === prefix))) return undefined;
  const items = found.slice(0, MAX_ITEMS).map((item) => suggestionOf(item, ctx));
  return { from: ctx.start, to: ctx.end + (ctx.closed ? 1 : 0), prefix, items, ...(brands === undefined ? {} : { brands }) };
}
