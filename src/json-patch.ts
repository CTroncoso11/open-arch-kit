import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';

/* Writes changed data over the JSON text it came from: what did not change keeps its text letter by letter. */

export interface PatchOptions {
  /**
   * The order of the keys of the data counts: a command that moves or renames one is written that way. Without it the text
   * keeps its own order, for data whose order means nothing (a shared document gives its keys in any).
   */
  keyOrder?: boolean;
}

/** How this file writes what the text does not show beside it. */
interface Style {
  eol: string;
  unit: string;
  colon: string;
  /** Inside the braces of an object on one line. */
  pad: string;
  /** After a comma on one line. */
  gap: string;
  isOneLine: boolean;
  keyOrder: boolean;
}

/** One member of an object or item of an array, by its offsets in the text. */
interface Slot {
  /** After the bracket or the comma before it. */
  lead: number;
  /** Where its key starts, or its value when it has none. */
  from: number;
  key?: string;
  value: number;
  to: number;
  /** The comma or the bracket after it. */
  end: number;
}

/** What goes in a container: the slot it comes from, if any, and its text. */
interface Entry {
  from?: number;
  /** Its text, once the indentation of its line is known. */
  write: (base: string) => string;
}

const QUOTE = 34;
const BACKSLASH = 92;
const COMMA = 44;
const isSpace = (code: number): boolean => code === 32 || code === 10 || code === 13 || code === 9;
const isOpen = (code: number): boolean => code === 123 || code === 91;
const isClose = (code: number): boolean => code === 125 || code === 93;
const isContainer = (value: Json | undefined): value is JsonObject | Json[] => typeof value === 'object' && value !== null;

/** `JSON.stringify` leaves out what is undefined, and so does this. */
const keysOf = (value: JsonObject): string[] => Object.keys(value).filter((key) => value[key] !== undefined);
const own = (value: JsonObject, key: string): Json | undefined => (Object.hasOwn(value, key) ? value[key] : undefined);

function equal(a: Json | undefined, b: Json | undefined, keyOrder: boolean): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => equal(item, b[i], keyOrder));
  if (!isObject(a) || !isObject(b)) return false;
  const keys = keysOf(a);
  const others = keysOf(b);
  return keys.length === others.length && keys.every((key, i) => (!keyOrder || key === others[i]) && Object.hasOwn(b, key) && equal(a[key], b[key], keyOrder));
}

/* ---------- reading: only of texts that JSON.parse took ---------- */

function skipSpace(text: string, at: number): number {
  let i = at;
  while (isSpace(text.charCodeAt(i))) i++;
  return i;
}

function skipString(text: string, at: number): number {
  for (let i = at + 1; ; i++) {
    const code = text.charCodeAt(i);
    if (code === QUOTE) return i + 1;
    if (code === BACKSLASH) i++;
  }
}

function skipValue(text: string, at: number): number {
  const first = text.charCodeAt(at);
  if (first === QUOTE) return skipString(text, at);
  let i = at;
  if (isOpen(first)) {
    let depth = 0;
    do {
      const code = text.charCodeAt(i);
      if (code === QUOTE) {
        i = skipString(text, i);
        continue;
      }
      if (isOpen(code)) depth++;
      else if (isClose(code)) depth--;
      i++;
    } while (depth > 0);
    return i;
  }
  while (i < text.length && !isSpace(text.charCodeAt(i)) && text.charCodeAt(i) !== COMMA && !isClose(text.charCodeAt(i))) i++;
  return i;
}

/** What the container that opens at `at` holds. */
function slotsAt(text: string, at: number): Slot[] {
  const hasKeys = text[at] === '{';
  const slots: Slot[] = [];
  let lead = at + 1;
  for (let from = skipSpace(text, lead); !isClose(text.charCodeAt(from)); from = skipSpace(text, lead)) {
    let value = from;
    let key: string | undefined;
    if (hasKeys) {
      const keyEnd = skipString(text, from);
      key = String(JSON.parse(text.slice(from, keyEnd)));
      value = skipSpace(text, skipSpace(text, keyEnd) + 1);
    }
    const to = skipValue(text, value);
    const end = skipSpace(text, to);
    slots.push({ lead, from, ...(key === undefined ? {} : { key }), value, to, end });
    if (text.charCodeAt(end) !== COMMA) break;
    lead = end + 1;
  }
  return slots;
}

function styleOf(text: string, root: number, keyOrder: boolean): Style {
  const [first, second] = slotsAt(text, root);
  const colon = first?.key === undefined ? '' : text.slice(skipString(text, first.from), first.value);
  const isOneLine = !text.trim().includes('\n');
  return {
    eol: /\r?\n/.exec(text)?.[0] ?? '\n',
    unit: /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ',
    colon: colon === '' || colon.includes('\n') ? ': ' : colon,
    // They can go through the whole text, and most edits do not need them.
    get pad() {
      return /\{([ \t]*)"/.exec(text)?.[1] ?? ' ';
    },
    get gap() {
      return (isOneLine && second ? text.slice(second.lead, second.from) : /,([ \t]*)["{[\d]/.exec(text)?.[1]) ?? ' ';
    },
    isOneLine,
    keyOrder,
  };
}

/* ---------- writing ---------- */

class Patcher {
  constructor(
    private readonly text: string,
    private readonly style: Style,
  ) {}

  /** `at`: where the value of `before` starts. `base`: the indentation of its line. */
  value(before: Json | undefined, next: Json, at: number, to: number, base: string, isInline: boolean): string {
    if (equal(before, next, this.style.keyOrder)) return this.text.slice(at, to);
    const isSameKind = (isObject(before) && isObject(next)) || (Array.isArray(before) && Array.isArray(next));
    const slots = isSameKind ? slotsAt(this.text, at) : [];
    if (slots.length === 0) return this.fresh(next, base, isInline);
    const isFlat = !this.text.slice(at, to).includes('\n');
    if (isObject(before) && isObject(next)) return this.sequence(at, slots, this.members(before, next, slots, isFlat), base);
    if (Array.isArray(before) && Array.isArray(next)) return this.sequence(at, slots, this.items(before, next, slots, isFlat), base);
    return this.fresh(next, base, isInline);
  }

  private members(before: JsonObject, next: JsonObject, slots: readonly Slot[], isFlat: boolean): Entry[] {
    // Of a key written twice, the last one is what the file says.
    const said = new Map(slots.map(({ key = '' }, i) => [key, i]));
    const nextKeys = keysOf(next);
    const isKept = new Set(nextKeys);
    const change = (index: number): Entry[] => {
      const slot = slots[index];
      if (!slot) return [];
      const { key = '', from, value, to } = slot;
      if (said.get(key) !== index) return [{ from: index, write: () => this.text.slice(from, to) }];
      return [{ from: index, write: (base) => this.text.slice(from, value) + this.value(own(before, key), next[key] ?? null, value, to, base, isFlat) }];
    };
    const add = (key: string, beside: number | undefined): Entry => {
      const value = next[key] ?? null;
      const like = this.likeOf(value, slots, beside);
      return { write: (base) => `${JSON.stringify(key)}${this.style.colon}${this.fresh(value, base, isFlat, like)}` };
    };
    const kept = slots.flatMap(({ key = '' }, i) => (isKept.has(key) ? [i] : []));
    const added = nextKeys.filter((key) => !said.has(key));
    if (!this.style.keyOrder) return [...kept.flatMap(change), ...added.map((key) => add(key, kept.at(-1)))];

    const common = nextKeys.filter((key) => said.has(key));
    const old = keysOf(before).filter((key) => isKept.has(key));
    if (common.some((key, i) => key !== old[i])) return nextKeys.flatMap((key) => change(said.get(key) ?? -1).concat(said.has(key) ? [] : [add(key, kept.at(-1))]));
    // A new key goes after the one that it follows in the data; the others stay in the order of the text.
    const after = new Map<number, Entry[]>();
    let last = -1;
    for (const key of nextKeys) {
      const index = said.get(key);
      if (index !== undefined) last = index;
      else after.set(last, [...(after.get(last) ?? []), add(key, last < 0 ? kept[0] : last)]);
    }
    return [...(after.get(-1) ?? []), ...kept.flatMap((index) => [...change(index), ...(after.get(index) ?? [])])];
  }

  private items(before: readonly Json[], next: readonly Json[], slots: readonly Slot[], isFlat: boolean): Entry[] {
    let last: number | undefined;
    return sourcesOf(before, next, this.style.keyOrder).map((index, i): Entry => {
      const value = next[i] ?? null;
      const slot = index === undefined ? undefined : slots[index];
      if (index !== undefined && slot) {
        last = index;
        return { from: index, write: (base) => this.value(before[index], value, slot.value, slot.to, base, isFlat) };
      }
      const like = this.likeOf(value, slots, last ?? 0);
      return { write: (base) => this.fresh(value, base, isFlat, like) };
    });
  }

  /** Where a value of the same kind is written near a new one, to write it the same way. */
  private likeOf(value: Json, slots: readonly Slot[], beside = 0): number | undefined {
    if (!isContainer(value)) return undefined;
    const open = Array.isArray(value) ? '[' : '{';
    const isLike = (slot: Slot | undefined): boolean => slot !== undefined && this.text[slot.value] === open;
    return (isLike(slots[beside]) ? slots[beside] : slots.find(isLike))?.value;
  }

  /** The container that opens at `at` with these entries. Each one keeps the space that it had around. */
  private sequence(at: number, slots: readonly Slot[], entries: readonly Entry[], base: string): string {
    const { text, style } = this;
    const lastSlot = slots.at(-1);
    const open = text.charAt(at);
    if (entries.length === 0 || !lastSlot) return open === '{' ? '{}' : '[]';
    const leadOf = (slot: Slot | undefined): string | undefined => slot && text.slice(slot.lead, slot.from);
    const first = leadOf(slots[0]) ?? '';
    // The blank lines around the one beside it are not for a new one.
    const lone = (lead: string): string => (lead.includes('\n') ? style.eol + lead.slice(lead.lastIndexOf('\n') + 1) : lead);
    const usual = lone(leadOf(slots[1]) ?? (first.includes('\n') ? first : entries.length > 1 ? style.gap : ''));
    let beside = usual;
    let out = open;
    for (const [i, { from, write }] of entries.entries()) {
      const slot = from === undefined ? undefined : slots[from];
      const own = from === undefined || from === 0 ? undefined : leadOf(slot);
      if (own !== undefined) beside = lone(own);
      const lead = i === 0 ? first : (own ?? (from === 0 ? usual : beside));
      out += lead + write(lead.includes('\n') ? lead.slice(lead.lastIndexOf('\n') + 1) : base);
      if (i < entries.length - 1) out += `${slot && slot !== lastSlot ? text.slice(slot.to, slot.end) : ''},`;
    }
    return `${out}${text.slice(lastSlot.to, lastSlot.end + 1)}`;
  }

  /** A new value: like the one that starts at `like`, else on one line inside a container of one line, else indented. */
  fresh(value: Json, base: string, isInline: boolean, like?: number): string {
    if (!isContainer(value)) return JSON.stringify(value);
    const { style, text } = this;
    const isList = Array.isArray(value);
    const slots = like === undefined ? [] : slotsAt(text, like);
    const isFlat = style.isOneLine || isInline || (like !== undefined && slots.length > 0 && !text.slice(like, skipValue(text, like)).includes('\n'));
    const inner = isFlat ? base : base + style.unit;
    const parts = isList
      ? value.map((item) => this.fresh(item, inner, isFlat, this.likeOf(item, slots)))
      : keysOf(value).map((key) => {
          const item = value[key] ?? null;
          const twin = slots.findIndex((slot) => slot.key === key);
          return `${JSON.stringify(key)}${style.colon}${this.fresh(item, inner, isFlat, twin < 0 ? undefined : this.likeOf(item, slots.slice(twin, twin + 1)))}`;
        });
    if (parts.length === 0) return isList ? '[]' : '{}';
    const [open, close] = isList ? ['[', ']'] : ['{', '}'];
    if (!isFlat) return `${open}${style.eol}${inner}${parts.join(`,${style.eol}${inner}`)}${style.eol}${base}${close}`;
    // Only what is on one line says how to write a line.
    const spaceOf = (slot: Slot | undefined): string | undefined => {
      const lead = slot && text.slice(slot.lead, slot.from);
      return lead?.includes('\n') ? undefined : lead;
    };
    const pad = spaceOf(slots[0]) ?? (isList ? '' : style.pad);
    return `${open}${pad}${parts.join(`,${spaceOf(slots[1]) ?? style.gap}`)}${pad}${close}`;
  }
}

const idOf = (value: Json | undefined): string | undefined => (isObject(value) && typeof value.id === 'string' ? value.id : undefined);

/** For each item of `next`, the one of `before` that it is: the same, the one with its id, or the one in its place. */
function sourcesOf(before: readonly Json[], next: readonly Json[], keyOrder: boolean): (number | undefined)[] {
  const shortest = Math.min(before.length, next.length);
  let head = 0;
  while (head < shortest && equal(before[head], next[head], keyOrder)) head++;
  let tail = 0;
  while (tail < shortest - head && equal(before[before.length - 1 - tail], next[next.length - 1 - tail], keyOrder)) tail++;
  const shift = before.length - next.length;
  const isMiddle = (i: number): boolean => i >= head && i < next.length - tail;
  const sources = next.map((_, i): number | undefined => (i < head ? i : isMiddle(i) ? undefined : i + shift));

  const nameOf = (value: Json | undefined): string => {
    const id = idOf(value);
    return id === undefined ? `=${JSON.stringify(value)}` : `#${id}`;
  };
  const free = new Set(before.map((_, i) => i).slice(head, before.length - tail));
  const byName = new Map<string, number[]>();
  for (const i of [...free].reverse()) {
    const name = nameOf(before[i]);
    const same = byName.get(name);
    if (same) same.push(i);
    else byName.set(name, [i]);
  }
  for (let i = head; i < next.length - tail; i++) {
    const found = byName.get(nameOf(next[i]))?.pop();
    if (found === undefined) continue;
    sources[i] = found;
    free.delete(found);
  }
  for (let i = head; i < next.length - tail; i++) {
    if (sources[i] !== undefined) continue;
    const place = shift === 0 ? i : (sources[i - 1] ?? -1) + 1;
    // With an id of its own in a list that grew or shrank it is another one.
    if (!free.has(place) || (shift !== 0 && idOf(next[i]) !== undefined)) continue;
    sources[i] = place;
    free.delete(place);
  }
  return sources;
}

const BOM = '\uFEFF';

/**
 * JSON text that holds `next`, written over `text`: only what changed is written, with the indentation, the line breaks
 * and the spaces of the file. A text that is not JSON is written whole.
 */
export function patchJson(text: string, next: Json, { keyOrder = false }: PatchOptions = {}): string {
  const whole = (): string => `${JSON.stringify(next, null, 2)}\n`;
  if (text.startsWith(BOM)) return BOM + patchJson(text.slice(1), next, { keyOrder });
  let before: Json;
  try {
    before = JSON.parse(text);
  } catch {
    return whole();
  }
  if (!isContainer(before) || !isContainer(next) || Array.isArray(before) !== Array.isArray(next)) return whole();
  const from = skipSpace(text, 0);
  const to = text.trimEnd().length;
  return text.slice(0, from) + new Patcher(text, styleOf(text, from, keyOrder)).value(before, next, from, to, '', false) + text.slice(to);
}
