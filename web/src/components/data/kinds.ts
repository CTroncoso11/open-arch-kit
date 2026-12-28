import type { StyleLevel } from '../styles/look';

/* What the file has as data, and how each one is named. */

export const DATA_KINDS = ['value', 'packet', 'body', 'table', 'endpoint'] as const;
export type DataKind = (typeof DATA_KINDS)[number];

/** Where a datum is written. */
export type DatumKey =
  | { kind: 'packet' | 'body' | 'table'; name: string; level: StyleLevel }
  | { kind: 'endpoint'; box: string; id: string }
  | { kind: 'value'; caseId: string; name: string };

export interface DataRow {
  key: DatumKey;
  name: string;
  /** Where it is used, or what it has. */
  about: string;
  /** What a value is, at the end of the row. */
  held?: string;
  /** The boxes where it is seen. */
  boxes: readonly string[];
}

/** A name for a row that no other one has: for React, for `data-edit` and for the focus. */
export function rowId(key: DatumKey): string {
  if (key.kind === 'value') return `value ${key.caseId} ${key.name}`;
  if (key.kind === 'endpoint') return `endpoint ${key.box} ${key.id}`;
  return `${key.kind} ${key.level} ${key.name}`;
}

export const sameDatum = (a: DatumKey | undefined, b: DatumKey | undefined): boolean => a === b || (a !== undefined && b !== undefined && rowId(a) === rowId(b));
