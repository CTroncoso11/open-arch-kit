import type { Cell, Column, ColumnType, Dataset } from 'oak-format/engine/model/data/types.js';

const PLAIN_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export type RawColumn = { name: string; values: readonly Cell[] };

/** More digits than a number holds: an id like that stays text. */
const MAX_DIGITS = 15;

export const isPlainNumber = (text: string): boolean => PLAIN_NUMBER.test(text) && text.replace(/\D/g, '').replace(/^0+/, '').length <= MAX_DIGITS;

export function uniqueNames(raw: readonly string[]): string[] {
  const used = new Set<string>();
  return raw.map((value, index) => {
    const base = value.trim() || `column${index + 1}`;
    let name = base;
    let n = 2;
    while (used.has(name)) name = `${base}_${n++}`;
    used.add(name);
    return name;
  });
}

function tidy(raw: Cell | undefined): Cell {
  if (typeof raw === 'string') return raw.trim() || null;
  if (typeof raw === 'number' && !Number.isFinite(raw)) return String(raw);
  return raw ?? null;
}

export function inferType(values: readonly Cell[]): ColumnType {
  const filled = values.map(tidy).filter((value) => value !== null);
  if (filled.length === 0) return 'text';
  if (filled.every((value) => typeof value === 'boolean' || value === 'true' || value === 'false')) return 'bool';
  if (filled.every((value) => typeof value === 'number' || (typeof value === 'string' && isPlainNumber(value)))) return 'number';
  return 'text';
}

export function toCell(raw: Cell | undefined, type: ColumnType): Cell {
  const value = tidy(raw);
  if (value === null) return null;
  if (type === 'text') return String(value);
  if (type === 'number') return typeof value === 'number' || (typeof value === 'string' && isPlainNumber(value)) ? Number(value) || 0 : null;
  if (typeof value === 'boolean') return value;
  return value === 'true' ? true : value === 'false' ? false : null;
}

/** `typeOf`: the type that a column already has, so its values are read as it wants them. */
export function inferDataset(rawColumns: readonly RawColumn[], title?: string, typeOf?: (name: string) => ColumnType | undefined): Dataset {
  const names = uniqueNames(rawColumns.map((column) => column.name));
  const columns: Column[] = rawColumns.map((column, index) => ({
    name: names[index] ?? `column${index + 1}`,
    type: typeOf?.(names[index] ?? '') ?? inferType(column.values),
  }));
  let count = 0;
  for (const column of rawColumns) count = Math.max(count, column.values.length);
  const rows: Cell[][] = Array.from({ length: count }, (_, row) =>
    rawColumns.map((column, index) => toCell(column.values[row], columns[index]?.type ?? 'text')),
  );
  return title === undefined ? { columns, rows } : { title, columns, rows };
}
