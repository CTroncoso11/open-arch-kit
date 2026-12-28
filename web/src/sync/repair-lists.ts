import * as Y from 'yjs';
import { RESTORE_ORIGIN } from './yjs';

const mapsIn = (list: unknown): Y.Map<unknown>[] => (list instanceof Y.Array ? list.toArray().filter((item) => item instanceof Y.Map) : []);

/** The diagrams of a document: its own one, and those of its pages. */
const diagramsOf = (root: Y.Map<unknown>): Y.Map<unknown>[] => [root, ...mapsIn(root.get('pages')).map((page) => page.get('diagram')).filter((diagram) => diagram instanceof Y.Map)];

interface Table {
  rows: Y.Array<unknown>[];
  /** Cells that a row should have, undefined when nothing says it. */
  columns: number | undefined;
}

function tableOf(shape: Y.Map<unknown>): Table[] {
  const list = shape.get('rows');
  if (!(list instanceof Y.Array)) return [];
  const rows = list.toArray().filter((row) => row instanceof Y.Array);
  const widths = shape.get('colWidths');
  const alone = shape.get('kind') === 'list' ? 1 : widths instanceof Y.Array ? widths.length : undefined;
  return [{ rows, columns: rows.length > 1 ? Math.min(...rows.map((row) => row.length)) : alone }];
}

const tablesOf = (root: Y.Map<unknown>): Table[] => diagramsOf(root).flatMap((diagram) => mapsIn(diagram.get('shapes')).flatMap(tableOf));

/** Takes out of `row` the cells that `pick` chooses, `most` of them at the most. */
function removeCells(row: Y.Array<unknown>, most: number, pick: (cell: Y.Item) => boolean): void {
  const places: number[] = [];
  let index = 0;
  for (let item = row._start; item !== null; item = item.right) {
    if (item.deleted || !item.countable) continue;
    if (item.length === 1 && pick(item)) places.push(index);
    index += item.length;
  }
  for (const place of places.slice(0, most).reverse()) row.delete(place, 1);
}

/** Of the cells of `row` that several people wrote at once in the place of the same one, those to take out: the same ones in every tab. */
function outwritten(ydoc: Y.Doc, row: Y.Array<unknown>): ReadonlySet<Y.Item> {
  const together = new Map<string, Y.Item[]>();
  for (let item = row._start; item !== null; item = item.right) {
    const replaced = item.rightOrigin;
    if (item.deleted || replaced === null || !Y.getItem(ydoc.store, replaced).deleted) continue;
    const place = `${replaced.client}:${replaced.clock}`;
    together.set(place, [...(together.get(place) ?? []), item]);
  }
  const lost = [...together.values()].flatMap((cells) => {
    const last = Math.max(...cells.map(({ id }) => id.client));
    return cells.filter(({ id }) => id.client !== last);
  });
  return new Set(lost);
}

/**
 * Replacing a cell takes it out of its row and puts another one in, so two people who replace the same one at once
 * leave two, and the table gets a column more. One of them stays, as in any field that both write.
 */
function dropRepeatedCells(ydoc: Y.Doc, root: Y.Map<unknown>): void {
  for (const { rows, columns } of tablesOf(root)) {
    for (const row of rows) {
      if (columns === undefined || row.length <= columns) continue;
      const lost = outwritten(ydoc, row);
      removeCells(row, row.length - columns, (cell) => lost.has(cell));
    }
  }
}

const isEmptyList = (list: unknown): boolean => !(list instanceof Y.Array) || list.length === 0;

/** Two people who each take a different box out of a step leave it without any: it goes, unless it still has actions. */
function dropEmptySteps(root: Y.Map<unknown>): void {
  for (const diagram of diagramsOf(root)) {
    const animate = diagram.get('animate');
    const steps = animate instanceof Y.Map ? animate.get('steps') : undefined;
    if (!(steps instanceof Y.Array)) continue;
    for (let i = steps.length - 1; i >= 0; i--) {
      const step: unknown = steps.get(i);
      if (!(step instanceof Y.Map)) continue;
      const ids = step.get('ids');
      if (!(ids instanceof Y.Array) || ids.length > 0) continue;
      if (isEmptyList(step.get('actions'))) steps.delete(i, 1);
      else step.delete('ids');
    }
  }
}

/** Mends what a merge leaves in the lists without ids. Every tab does the same, so doing it twice changes nothing. */
export function repairLists(ydoc: Y.Doc, root: Y.Map<unknown>): void {
  ydoc.transact(() => {
    dropRepeatedCells(ydoc, root);
    dropEmptySteps(root);
  }, RESTORE_ORIGIN);
}

/** How many cells each row has, to compare after an undo. */
export const rowLengths = (root: Y.Map<unknown>): ReadonlyMap<Y.Array<unknown>, number> => new Map(tablesOf(root).flatMap(({ rows }) => rows.map((row) => [row, row.length] as const)));

/**
 * After this tab's undo or redo: a cell that comes back next to the one someone else wrote in its place leaves again.
 * `from` is the clock of this tab before the undo.
 */
export function dropReturnedCells(ydoc: Y.Doc, root: Y.Map<unknown>, before: ReadonlyMap<Y.Array<unknown>, number>, from: number): void {
  ydoc.transact(() => {
    for (const { rows, columns } of tablesOf(root)) {
      for (const row of rows) {
        const had = before.get(row);
        if (columns === undefined || had === undefined || row.length <= Math.max(had, columns)) continue;
        removeCells(row, row.length - Math.max(had, columns), ({ id }) => id.client === ydoc.clientID && id.clock >= from);
      }
    }
  }, RESTORE_ORIGIN);
}
