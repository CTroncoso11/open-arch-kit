import type { Column, Dataset, Heat } from 'oak-format/engine/model/data/types.js';

/* A table is enough to paint the boxes: the columns are found by what is in them, and the person changes them later. */

const TIME = /^(?:t|hora|hour|time|tiempo|momento|moment|fecha|date|dia|day|semana|week|mes|month|minuto|minute|ano|year)s?$/;
const plain = (name: string): string => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The column that names the most boxes, by id or by title; else the first one with texts. */
function boxColumn({ columns, rows }: Dataset, names: ReadonlySet<string>): Column | undefined {
  const hits = columns.map((_, i) => rows.filter((row) => names.has(String(row[i]))).length);
  const most = Math.max(0, ...hits);
  return most > 0 ? columns[hits.indexOf(most)] : (columns.find(({ type }) => type === 'text') ?? columns[0]);
}

/** Undefined for a table without numbers to paint. */
export function guessHeat(data: string, set: Dataset, names: ReadonlySet<string>): Heat | undefined {
  const on = boxColumn(set, names);
  const time = set.columns.find((column) => column !== on && column.type !== 'bool' && TIME.test(plain(column.name)));
  const numbers = set.columns.filter((column) => column.type === 'number' && column !== on && column !== time);
  // The key only counts the rows.
  const metric = numbers.find((column) => column !== set.columns[0]) ?? numbers[0];
  return on && metric && { metric: metric.name, data, on: on.name, ...(time ? { time: time.name } : {}) };
}
