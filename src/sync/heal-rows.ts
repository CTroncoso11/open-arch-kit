import { cellFor, fitsColumn, isCell } from 'oak-format/engine/model/data/cells.js';
import { datasetIn } from 'oak-format/engine/model/data/fit.js';
import type { Column, Dataset } from 'oak-format/engine/model/data/types.js';
import { definitionsIn, joinDefinitions } from 'oak-format/engine/model/look/definitions.js';
import { levelsOf } from '../model/look/levels.js';
import { sameJson } from '../model/list-pairs.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { produce } from 'oak-format/engine/model/path.js';
import { stepsWithActions } from 'oak-format/engine/model/scene/groups.js';
import { walkJsonActions } from 'oak-format/engine/model/scene/walk.js';

/** Two people moved the same action that adds or deletes a row: a second time it has no row to work with. */
export function oncePerRow(actions: Json[]): Json[] {
  const kept = actions.filter((action, i) => !isObject(action) || (action.do !== 'insert' && action.do !== 'delete') || !actions.slice(0, i).some((other) => sameJson(other, action)));
  return kept.length === actions.length ? actions : kept;
}

type Datasets = Readonly<Record<string, Dataset>> | undefined;

const fits = (cell: Json, { type }: Column): boolean => isCell(cell) && fitsColumn(cellFor(cell, type), type);

/** The row with a cell for each column: where one does not fit there is a column more, which is empty, or a cell too many. */
function rowFor(row: readonly Json[], columns: readonly Column[]): Json[] {
  let spare = row.length - columns.length;
  const cells = [...row];
  return columns.map((column) => {
    while (spare > 0 && cells.length > 0 && !fits(cells[0] ?? null, column)) {
      cells.shift();
      spare--;
    }
    if (spare < 0 && (cells.length === 0 || !fits(cells[0] ?? null, column))) {
      spare++;
      return null;
    }
    return cells.shift() ?? null;
  });
}

/** The actions that add a row with more or less cells than its table has columns. */
const wrongInserts = (diagram: JsonObject, datasets: Datasets): { action: JsonObject; row: Json[] }[] =>
  stepsWithActions(diagram).flatMap(({ step }) =>
    walkJsonActions(step).flatMap(({ action }) => {
      const { row } = action;
      const set = action.do === 'insert' ? datasetIn(datasets, action.data) : undefined;
      return set && Array.isArray(row) && row.length !== set.columns.length ? [{ action, row: rowFor(row, set.columns) }] : [];
    }),
  );

/** One person added or took out a column of a table while another one made an action that adds a row to it. */
export function healInserts(file: JsonObject): JsonObject {
  const shared = definitionsIn(file);
  const find = (doc: JsonObject): { action: JsonObject; row: Json[] }[] =>
    levelsOf(doc).flatMap(({ owner }) => {
      const { datasets } = joinDefinitions(shared, definitionsIn(owner));
      return datasets === undefined ? [] : wrongInserts(owner, datasets);
    });
  if (find(file).length === 0) return file;
  return produce(file, (draft) => {
    for (const { action, row } of find(draft)) action.row = row;
  });
}
