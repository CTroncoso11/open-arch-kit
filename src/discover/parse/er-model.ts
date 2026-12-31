import type { SourceFile } from '../model.js';

import type { ErObjectKind, ErStereotype } from 'oak-format/engine/model/kinds.js';

/** Where a data model was read from; one family is used per repository. */
export type DataModelSource = 'prisma' | 'typeorm' | 'mikro-orm' | 'sequelize' | 'django' | 'sql' | 'database';

export interface RawColumn {
  name: string;
  type?: string;
  pk?: boolean;
  unique?: boolean;
  nullable?: boolean;
  note?: string;
}

export interface RawEntity {
  name: string;
  file: string;
  columns: RawColumn[];
  /** Absent for tables. */
  kind?: ErObjectKind;
  stereotype?: ErStereotype;
}

type RawRelationKind = 'many-to-one' | 'one-to-one' | 'many-to-many' | 'use';

/**
 * A link between two entities by name. For many-to-one and one-to-one, `from` holds the foreign key `columns` and `to`
 * is the referenced entity; for many-to-many the side does not matter. For a use, the view or routine `from` works with
 * `to`, and `label` says how.
 */
export interface RawRelation {
  from: string;
  to: string;
  kind: RawRelationKind;
  columns: string[];
  /** Columns of `to` that `columns` reference, when the source states them. */
  refColumns?: string[];
  /** `from` may exist without a `to`. */
  optional: boolean;
  label?: string;
  /** Join table folded into a many-to-many: tells apart several between the same pair. */
  via?: string;
  /** Always written in the label, such as the actions of a foreign key. */
  note?: string;
}

export interface RawModel {
  source: DataModelSource;
  entities: RawEntity[];
  relations: RawRelation[];
  /** Names defined more than once in one place, of which only one can be drawn. */
  repeated?: string[];
  /** Foreign keys that may point to several tables, so they are not among the relations. */
  unclear?: string[];
}

export type ModelReader = (files: SourceFile[]) => Promise<RawModel | undefined>;

/** Adds `columns` (by name) to `entity` when it does not have them yet. */
export function ensureColumns(entity: RawEntity, columns: RawColumn[]): void {
  for (const c of columns) if (!entity.columns.some((x) => x.name === c.name)) entity.columns.push(c);
}

/** Says the index after the text that opens at `i` with a quote, or `i` when nothing closes it. */
function textSkipper(text: string, quotes: string): (i: number) => number {
  /** Up to where each quote is known to have no other that closes it. */
  const openUntil = new Map<string, number>();
  return (i) => {
    const quote = text[i] ?? '';
    if (quote === '' || !quotes.includes(quote) || i < (openUntil.get(quote) ?? 0)) return i;
    let at = i + 1;
    // An apostrophe in a comment opens nothing: no text goes past its line.
    for (; at < text.length && text[at] !== '\n'; at++) {
      if (text[at] === '\\') at++;
      else if (text[at] === quote) return at + 1;
    }
    openUntil.set(quote, at);
    return i;
  };
}

const QUOTES = '"\'`';

/** The index after the bracket that closes the one at `open`, or the text length. */
export function closingIndex(text: string, open: number, quotes = QUOTES): number {
  const pastText = textSkipper(text, quotes);
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const past = pastText(i);
    if (past > i) {
      i = past - 1;
      continue;
    }
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i + 1;
  }
  return text.length;
}

/** Splits on `separator` outside brackets and texts. */
export function splitTop(text: string, separator: string | RegExp, quotes = QUOTES): string[] {
  const pastText = textSkipper(text, quotes);
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const past = pastText(i);
    if (past > i) {
      i = past - 1;
      continue;
    }
    const ch = text[i] ?? '';
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (depth === 0 && (typeof separator === 'string' ? ch === separator : separator.test(ch))) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out.map((s) => s.trim()).filter((s) => s !== '');
}

const foldersOf = (path: string): string[] => path.split('/').slice(0, -1);

/** How many folders two files share, from the root down. */
export function sharedFolders(a: string, b: string): number {
  const [left, right] = [foldersOf(a), foldersOf(b)];
  const at = left.findIndex((folder, i) => folder !== right[i]);
  return at < 0 ? left.length : at;
}

/** A name of its own for each item: those with the same one get in front the nearest folder that tells them apart. */
export function distinctNames(items: readonly { name: string; file: string }[]): string[] {
  const groups = new Map<string, { name: string; file: string }[]>();
  for (const item of items) groups.set(item.name, [...(groups.get(item.name) ?? []), item]);
  return items.map((item) => {
    const same = groups.get(item.name) ?? [];
    if (same.length < 2) return item.name;
    const folders = same.map((other) => foldersOf(other.file).reverse());
    const own = foldersOf(item.file).reverse();
    const at = own.findIndex((_folder, i) => new Set(folders.map((list) => list[i])).size === same.length);
    if (at >= 0) return `${own[at] ?? ''}.${item.name}`;
    const whole = own.reverse().join('/');
    return whole === '' ? item.name : `${whole}.${item.name}`;
  });
}
