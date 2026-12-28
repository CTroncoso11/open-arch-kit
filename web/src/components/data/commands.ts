import type { Cell, ColumnType } from 'oak-format/engine/model/data/types.js';
import type { JsonObject } from 'oak-format/engine/model/model.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import type { PieceIndex, PieceTarget } from 'oak-format/engine/model/scene/targets.js';
import { runCommands } from '../../../../src/commands/index.ts';
import { runUi, runUiAll, withoutName, type UiRun } from '../../commands/run';
import { currentFileDoc, useDoc } from '../../store/doc';
import { freeId } from '../cases/case-edit';
import type { StyleLevel } from '../styles/look';

/* What the editors of the data write, each change through the commands and as one undo step. */

export type CellValues = Cell[];

/** Where the file has each kind of datum that has a name in all of it. */
export const DEFINED_LISTS = { packet: 'packets', body: 'bodies', table: 'datasets' } as const;

/** What the panel asks of `dataset_edit`; the name of the table and its level are added when it runs. */
export type DatasetOp =
  | { action: 'create'; text: string }
  | { action: 'create'; columns: { name: string; type: ColumnType }[]; rows: CellValues[] }
  | { action: 'import'; text: string }
  | { action: 'rename'; to: string }
  | { action: 'set_cell'; row: number; column: string; value: Cell }
  | { action: 'set_cells'; row: number; column: string; cells: CellValues[] }
  | { action: 'row_add'; values: CellValues }
  | { action: 'row_delete'; row: number }
  | { action: 'column_add'; column: string }
  | { action: 'column_rename'; column: string; to: string }
  | { action: 'column_retype'; column: string; type: ColumnType }
  | { action: 'column_delete'; column: string };

const COMMAND = 'dataset_edit';

/** A table without anything written: a key and a column for its texts. */
export const blankTable = (column: string): DatasetOp => ({ action: 'create', columns: [{ name: 'id', type: 'number' }, { name: column, type: 'text' }], rows: [[1, null]] });

/** Runs the changes as one undo step; returns why nothing changed, when the command refused. */
export function runDataset(name: string, level: StyleLevel | undefined, ops: readonly DatasetOp[]): string | undefined {
  if (ops.length === 0) return undefined;
  const calls = ops.map((op) => ({ name: COMMAND, args: { ...op, name, ...(level ? { level } : {}) } }));
  const { refused } = runUiAll(calls, { keepSelection: true });
  return refused === undefined ? undefined : withoutName(refused, calls);
}

type DefinedCommand = 'body_edit' | typeof COMMAND;

/** Why the command does not delete a body or a table, not even with all its uses; undefined when it does. */
export function whyDefinedStays(command: DefinedCommand, name: string, level: StyleLevel): string | undefined {
  const file = currentFileDoc();
  const { page } = useDoc.getState();
  const call = { name: command, args: { action: 'delete', name, level, force: true }, ...(page === undefined ? {} : { page }) };
  const refused = file && runCommands(file, [call], { boxes: {}, now: '', author: { name: '', agent: false } }).refused;
  return refused === undefined ? undefined : withoutName(refused, [call]);
}

/** Deletes a body or a table, with all its uses when `force`; true when it did. */
export const removeDefined = (command: DefinedCommand, name: string, level: StyleLevel, force: boolean): boolean =>
  runUi(command, { action: 'delete', name, level, ...(force ? { force } : {}) }, { keepSelection: true }).changed;

/** Whether a piece of the drawing can show a table or have endpoints; the row of an endpoint is a piece too, and it cannot. */
export const canHold = (doc: JsonObject, piece: PieceTarget | undefined, kind: 'table' | 'endpoint'): boolean =>
  piece?.role === 'node' ? doc.type === 'architecture' && !piece.path.includes('endpoints') : kind === 'table' && piece?.role === 'shape' && piece.element.kind === 'table';

export const holdersOf = (doc: JsonObject, index: PieceIndex, kind: 'table' | 'endpoint'): string[] => index.ids.filter((id) => canHold(doc, index.piece(id), kind));

/** What makes a box show a table, for a command of the whole step. */
export const showTableCall = (box: string, table: string) => ({ name: 'set_fields', args: { ids: [box], fields: { table, show: null } } });

/** Shows a table in a box; `from` stops to show it, and without `box` nobody else does. */
export function showTable(index: PieceIndex, table: string, box: string | undefined, from?: string): boolean {
  const rows = from !== undefined && index.piece(from)?.role === 'shape' ? 'tableRows' : 'rows';
  return runUiAll(
    [
      ...(from === undefined ? [] : [{ name: 'set_fields', args: { ids: [from], fields: { table: null, show: null, [rows]: null } } }]),
      ...(box === undefined ? [] : [showTableCall(box, table)]),
    ],
    { keepSelection: true },
  ).changed;
}

export const endpointsOf = (index: PieceIndex, box: string): JsonObject[] => objects(index.piece(box)?.element.endpoints).filter((row) => typeof row.id === 'string');
export const freeEndpointId = (index: PieceIndex, box: string, base: string): string => freeId(base, endpointsOf(index, box).map((row) => String(row.id)));

export const runEndpoint = (box: string, id: string, args: JsonObject): UiRun => runUi('endpoint_edit', { ...args, box, id }, { keepSelection: true });
