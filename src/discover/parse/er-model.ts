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

export type RawRelationKind = 'many-to-one' | 'one-to-one' | 'many-to-many' | 'use';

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
}

export type ModelReader = (files: SourceFile[]) => Promise<RawModel | undefined>;

/** Adds `columns` (by name) to `entity` when it does not have them yet. */
export function ensureColumns(entity: RawEntity, columns: RawColumn[]): void {
  for (const c of columns) if (!entity.columns.some((x) => x.name === c.name)) entity.columns.push(c);
}

/** The index after the bracket that closes the one at `open`, or the text length. */
export function closingIndex(text: string, open: number, pair: '()' | '{}' = '()'): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === pair[0]) depth++;
    else if (text[i] === pair[1] && --depth === 0) return i + 1;
  }
  return text.length;
}

/** Splits on `separator` outside brackets. */
export function splitTop(text: string, separator: string | RegExp): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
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
