import { playTexts } from 'oak-format/engine/i18n/play.js';
import type { ActionKind } from 'oak-format/engine/model/kinds.js';
import type { CaseDatum } from 'oak-format/engine/model/data/case-data.js';
import type { Cell, Column, Dataset } from 'oak-format/engine/model/data/types.js';
import type { Action, ActionTarget } from 'oak-format/engine/model/scene/data.js';
import type { PieceIndex } from 'oak-format/engine/model/scene/targets.js';
import type { Definitions } from 'oak-format/engine/specs/look.js';
import { fits } from './targets';

/* What a new action of `format 3` says before the person changes it: always something that the file can play. */

type DataKind = Exclude<ActionKind, 'send' | 'play' | 'set' | 'show' | 'hide' | 'run'>;
const ROW_KINDS: readonly ActionKind[] = ['insert', 'update', 'delete', 'select'];

/** It is about the data, a packet or the whole view, so nothing has to be picked on the canvas. */
export const isWithoutPiece = (kind: ActionKind): boolean => kind === 'camera' || kind === 'data' || kind === 'value' || ROW_KINDS.includes(kind);

/** The rows need a dataset with something in it, `data` a packet and `value` a datum of the case. */
export function hasWhatItNeeds(kind: ActionKind, { datasets = {}, packets = {}, effects = {} }: Definitions, data: readonly CaseDatum[] = []): boolean {
  if (kind === 'run') return Object.keys(effects).length > 0;
  if (kind === 'value') return data.length > 0;
  if (kind === 'data') return Object.keys(packets).length > 0;
  if (!ROW_KINDS.includes(kind)) return true;
  return Object.values(datasets).some((set) => canChange(kind, set));
}

const canChange = (kind: ActionKind, { columns, rows }: Dataset): boolean => columns.length > 0 && (kind === 'insert' || (rows.length > 0 && (kind !== 'update' || columns.length > 1)));

const EMPTY: Readonly<Record<Column['type'], Cell>> = { text: '', number: 0, bool: false };
export const emptyCell = ({ type }: Column): Cell => EMPTY[type];

/** A key that no row has: the next number, or a word with a number. */
function freeKey({ columns: [first], rows }: Dataset): Cell {
  const keys = rows.map(([key]) => key);
  if (first?.type === 'number') return Math.max(0, ...keys.flatMap((key) => (typeof key === 'number' ? [Math.floor(key)] : []))) + 1;
  for (let n = rows.length + 1; ; n++) if (!keys.some((key) => String(key) === String(n))) return String(n);
}

/** A row like the last one with a key of its own, so the tables and the charts that show it have something to show. */
export const newRow = (set: Dataset): Cell[] => set.columns.map((column, i) => (i === 0 ? freeKey(set) : (set.rows.at(-1)?.[i] ?? emptyCell(column))));

/** What a datum is when a step ends. */
export const valueAt = ({ value, changes }: CaseDatum, step: number): Cell => {
  const last = changes.filter((change) => change.step <= step).at(-1);
  return last ? last.to : value;
};
/** What a datum changes to until the person says it: one less, or the other of two. */
export const nextValue = (cell: Cell): Cell => (typeof cell === 'number' ? cell - 1 : typeof cell === 'boolean' ? !cell : cell);

function rowAction(kind: DataKind, { datasets = {} }: Definitions): Action | undefined {
  const [data, set] = Object.entries(datasets).find(([, known]) => canChange(kind, known)) ?? [];
  if (data === undefined || !set) return undefined;
  const [first, second] = set.columns;
  const key = set.rows.at(-1)?.[0] ?? null;
  switch (kind) {
    case 'insert':
      return { do: 'insert', data, row: newRow(set) };
    case 'update':
      return second && key !== null ? { do: 'update', data, key, cells: { [second.name]: set.rows.at(-1)?.[1] ?? emptyCell(second) } } : undefined;
    case 'delete':
      return key === null ? undefined : { do: 'delete', data, key };
    default: {
      const column = second ?? first;
      return column && { do: 'select', data, where: { [column.name]: set.rows.at(-1)?.[set.columns.indexOf(column)] ?? null } };
    }
  }
}

const NUMBER = /-?\d[\d.,\s]*/;
/** The number that the title of a piece has now: a count goes to it. */
function numberIn(text: unknown): number | undefined {
  const digits = typeof text === 'string' ? NUMBER.exec(text)?.[0].replace(/[^\d-]/g, '') : undefined;
  const value = digits === undefined || digits === '' ? NaN : Number(digits);
  return Number.isSafeInteger(value) ? value : undefined;
}

/** `changing`: the data of the open case and the step where the action goes. */
export function firstDataAction(kind: DataKind, found: readonly ActionTarget[], index: PieceIndex, definitions: Definitions, changing: { data: readonly CaseDatum[]; step: number } = { data: [], step: 0 }): Action | undefined {
  const on = found.find((target): target is string => typeof target === 'string' && fits(kind === 'camera' ? 'box' : 'text', target, index));
  const element = on === undefined ? undefined : index.piece(on)?.element;
  switch (kind) {
    case 'count':
      return on === undefined ? undefined : { do: 'count', on, from: 0, to: numberIn(element?.title ?? element?.label ?? element?.text) ?? 100 };
    case 'write':
      return on === undefined ? undefined : { do: 'write', on, text: playTexts().fields.firstText };
    case 'camera':
      return { do: 'camera', ...(on === undefined ? {} : { to: on }) };
    case 'data': {
      const [packet] = Object.keys(definitions.packets ?? {});
      return packet === undefined ? undefined : { do: 'data', packet };
    }
    case 'value': {
      const [datum] = changing.data;
      return datum && { do: 'value', data: datum.name, to: nextValue(valueAt(datum, changing.step)) };
    }
    default:
      return rowAction(kind, definitions);
  }
}
