import { sameJson } from '../model/list-pairs.js';
import { isObject, type Json, type JsonObject } from 'oak-format/engine/model/model.js';
import { own } from './places.js';

/*
 * In a file a row is a list of cells. Merged as a list, two people who write the same cell at once leave one cell more,
 * and the next ones change column. So a shared document keeps each row by its key, and each cell by the name of its column.
 */

/** No file has these keys, so a row that is wrong in the file is never taken for one of these. */
export const ROW_KEY = '\u0000row';
const CELLS = '\u0000cells';
const cellKey = (column: string): string => `=${column}`;

interface ColumnRename {
  to: string;
  from?: JsonObject;
}
export type RowRenames = ReadonlyMap<string, ReadonlyMap<string, ColumnRename>>;

export const textOfKey = (cell: Json | undefined): string | undefined => (cell === null || cell === undefined ? undefined : String(cell));

const isPacked = (row: Json): row is { [ROW_KEY]: string; [CELLS]: JsonObject } => isObject(row) && typeof row[ROW_KEY] === 'string' && isObject(row[CELLS]);
const nameOf = (column: Json): string | undefined => (isObject(column) && typeof column.name === 'string' ? column.name : undefined);

/** The names of the columns, or undefined when one has none or two have the same. */
function columnNames({ columns }: JsonObject): string[] | undefined {
  if (!Array.isArray(columns) || columns.length === 0) return undefined;
  const names = columns.flatMap((column) => nameOf(column) ?? []);
  return new Set(names).size === columns.length ? names : undefined;
}

function oldRowsByKey(set: JsonObject): Map<string, Json[]> {
  const rows = new Map<string, Json[]>();
  if (!Array.isArray(set.rows)) return rows;
  for (const row of set.rows) if (Array.isArray(row)) rows.set(textOfKey(row[0]) ?? '', row);
  return rows;
}

/** A table that is wrong stays as it is written. Old column names that were renamed keep their cell as it was. */
function packed(set: JsonObject, before?: JsonObject): JsonObject {
  const { rows } = set;
  const names = columnNames(set);
  if (!names || !Array.isArray(rows) || rows.length === 0 || !rows.every((row) => Array.isArray(row) && row.length === names.length)) return set;
  const renames = before ? findRenames(before, set) : [];
  const oldRows = before && renames.length > 0 ? oldRowsByKey(before) : undefined;
  return {
    ...set,
    rows: rows.map((row) => {
      if (!Array.isArray(row)) return row;
      const key = textOfKey(row[0]) ?? '';
      const cells: [string, Json][] = names.map((name, i) => [cellKey(name), row[i] ?? null]);
      const old = oldRows?.get(key);
      if (old) for (const rename of renames) cells.push([cellKey(rename.old), old[rename.at] ?? null]);
      return { [ROW_KEY]: key, [CELLS]: Object.fromEntries(cells) };
    }),
  };
}

type SetChange = (set: JsonObject, scope: string, name: string) => JsonObject;

function inDatasets(owner: JsonObject, scope: string, change: SetChange): JsonObject {
  const datasets = own(owner, 'datasets');
  if (!isObject(datasets)) return owner;
  const entries = Object.entries(datasets).map(([name, set]): [string, Json] => [name, isObject(set) ? change(set, scope, name) : set]);
  return entries.every(([name, set]) => set === own(datasets, name)) ? owner : { ...owner, datasets: Object.fromEntries(entries) };
}

function inPage(page: JsonObject, scope: string, change: SetChange): JsonObject {
  const diagram = own(page, 'diagram');
  const next = isObject(diagram) ? inDatasets(diagram, scope, change) : diagram;
  return next === undefined || next === diagram ? page : { ...page, diagram: next };
}

function inDoc(doc: JsonObject, change: SetChange): JsonObject {
  const root = inDatasets(doc, 'root', change);
  const pages = own(root, 'pages');
  if (Array.isArray(pages)) {
    const next = pages.map((page, i) => (isObject(page) ? inPage(page, typeof page.id === 'string' ? `page:${page.id}` : `#${i}`, change) : page));
    return next.every((page, i) => page === pages[i]) ? root : { ...root, pages: next };
  }
  return inPage(root, 'self', change);
}

function eachDataset(doc: JsonObject, visit: (set: JsonObject, scope: string, name: string) => void): void {
  inDoc(doc, (set, scope, name) => {
    visit(set, scope, name);
    return set;
  });
}

const scopeKey = (scope: string, name: string): string => JSON.stringify([scope, name]);

function resolveColumn(renames: ReadonlyMap<string, ColumnRename>, old: string): string {
  let name = old;
  const seen = new Set<string>();
  while (!seen.has(name)) {
    seen.add(name);
    const rename = renames.get(name);
    if (!rename) break;
    name = rename.to;
  }
  return name;
}

function cellOf(cells: JsonObject, name: string, rowKey: string, renames: ReadonlyMap<string, ColumnRename> | undefined, current: ReadonlySet<string>): Json {
  const canonicalKey = cellKey(name);
  const hasCanonical = Object.hasOwn(cells, canonicalKey);
  const canonical = hasCanonical ? (cells[canonicalKey] ?? null) : null;
  if (!renames) return canonical;
  for (const [old, rename] of renames) {
    if (old === name || current.has(old) || resolveColumn(renames, old) !== name) continue;
    const aliasKey = cellKey(old);
    if (!Object.hasOwn(cells, aliasKey)) continue;
    const value = cells[aliasKey] ?? null;
    if (!hasCanonical) return value;
    if (rename.from === undefined || !Object.hasOwn(rename.from, rowKey)) return value;
    const from = rename.from[rowKey] ?? null;
    if (!sameJson(value, from) && sameJson(canonical, from)) return value;
  }
  return canonical;
}

function unpacked(set: JsonObject, scope: string, name: string, renames?: RowRenames): JsonObject {
  const { columns, rows } = set;
  if (!Array.isArray(rows) || !rows.some(isPacked)) return set;
  const names = Array.isArray(columns) ? columns.map((column) => nameOf(column) ?? '') : [];
  const current = new Set(names);
  const aliases = renames?.get(scopeKey(scope, name));
  return { ...set, rows: rows.map((row) => (isPacked(row) ? names.map((column) => cellOf(row[CELLS], column, row[ROW_KEY], aliases, current)) : row)) };
}

function lcsPairs(a: readonly string[], b: readonly string[]): [number, number][] {
  const width = b.length + 1;
  const lengths = Array.from({ length: a.length + 1 }, () => new Array<number>(width).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    const row = lengths[i];
    const below = lengths[i + 1];
    if (!row || !below) continue;
    for (let j = b.length - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? (below[j + 1] ?? 0) + 1 : Math.max(below[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if ((lengths[i + 1]?.[j] ?? 0) >= (lengths[i]?.[j + 1] ?? 0)) i++;
    else j++;
  }
  return pairs;
}

interface Rename {
  old: string;
  at: number;
  to: string;
}

function findRenames(before: JsonObject, after: JsonObject): Rename[] {
  const oldNames = columnNames(before);
  const newNames = columnNames(after);
  if (!oldNames || !newNames) return [];
  const pairs = lcsPairs(oldNames, newNames);
  const oldMatched = new Set(pairs.map(([oldAt]) => oldAt));
  const newMatched = new Set(pairs.map(([, newAt]) => newAt));
  const oldFree = oldNames.flatMap((_name, at) => (oldMatched.has(at) ? [] : [at]));
  const newFree = newNames.flatMap((_name, at) => (newMatched.has(at) ? [] : [at]));
  const renames: Rename[] = [];
  for (let k = 0; k < Math.min(oldFree.length, newFree.length); k++) {
    const at = oldFree[k];
    const nextAt = newFree[k];
    if (at === undefined || nextAt === undefined) continue;
    const old = oldNames[at];
    const to = newNames[nextAt];
    if (old !== undefined && to !== undefined && old !== to) renames.push({ old, at, to });
  }
  return renames;
}

function oldCells(before: JsonObject, after: JsonObject, rename: Rename): JsonObject | undefined {
  if (!Array.isArray(before.rows) || !Array.isArray(after.rows)) return undefined;
  const rowsByKey = oldRowsByKey(before);
  const entries: [string, Json][] = [];
  for (const row of after.rows) {
    if (!Array.isArray(row)) continue;
    const key = textOfKey(row[0]) ?? '';
    const old = rowsByKey.get(key);
    if (old) entries.push([key, old[rename.at] ?? null]);
  }
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** The old names of the columns that each dataset renamed, for the shared document's metadata. */
export function renameEntries(base: JsonObject, next: JsonObject): [string, Json][] {
  const before = datasetMap(base);
  const entries: [string, Json][] = [];
  eachDataset(next, (set, scope, name) => {
    const old = before.get(scopeKey(scope, name));
    if (!old) return;
    for (const rename of findRenames(old, set)) {
      const from = oldCells(old, set, rename);
      entries.push([JSON.stringify([scope, name, rename.old]), from ? { to: rename.to, from } : { to: rename.to }]);
    }
  });
  return entries;
}

/** The names in the key of a note, or undefined when it is not one of those. */
export function keyParts(key: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(key);
    return Array.isArray(parsed) && parsed.every((part): part is string => typeof part === 'string') ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function parseRenames(meta: JsonObject): RowRenames {
  const out = new Map<string, Map<string, ColumnRename>>();
  for (const [key, value] of Object.entries(meta)) {
    const [scope, name, old, ...more] = keyParts(key) ?? [];
    if (scope === undefined || name === undefined || old === undefined || more.length > 0 || !isObject(value)) continue;
    const to = own(value, 'to');
    if (typeof to !== 'string') continue;
    const path = scopeKey(scope, name);
    let renames = out.get(path);
    if (!renames) {
      renames = new Map();
      out.set(path, renames);
    }
    const from = own(value, 'from');
    renames.set(old, { to, ...(isObject(from) ? { from } : {}) });
  }
  return out;
}

/** `doc`, as a shared document keeps it, without the cells of the columns that are not there: neither one of `renames` nor a column has their name. */
export function dropOrphanCells(doc: JsonObject, renames: RowRenames): JsonObject {
  return inDoc(doc, (set, scope, name) => {
    const names = columnNames(set);
    if (!names || !Array.isArray(set.rows) || !set.rows.some(isPacked)) return set;
    const known = new Set([...names, ...(renames.get(scopeKey(scope, name))?.keys() ?? [])].map(cellKey));
    let isDropped = false;
    const rows = set.rows.map((row) => {
      if (!isPacked(row) || Object.keys(row[CELLS]).every((key) => known.has(key))) return row;
      isDropped = true;
      return { ...row, [CELLS]: Object.fromEntries(Object.entries(row[CELLS]).filter(([key]) => known.has(key))) };
    });
    return isDropped ? { ...set, rows } : set;
  });
}

function packedRows(set: JsonObject): Map<string, JsonObject> {
  const rows = new Map<string, JsonObject>();
  if (!Array.isArray(set.rows)) return rows;
  for (const row of set.rows) if (isPacked(row)) rows.set(row[ROW_KEY], row[CELLS]);
  return rows;
}

function changedColumns(fromSet: JsonObject, toSet: JsonObject, names: readonly string[]): Map<string, Set<string>> {
  const before = packedRows(fromSet);
  const after = packedRows(toSet);
  const changed = new Map<string, Set<string>>();
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const oldRow = before.get(key);
    const newRow = after.get(key);
    for (const name of names) {
      const cell = cellKey(name);
      const hasOld = oldRow !== undefined && Object.hasOwn(oldRow, cell);
      const hasNew = newRow !== undefined && Object.hasOwn(newRow, cell);
      if (hasOld === hasNew && sameJson(hasOld ? oldRow?.[cell] : null, hasNew ? newRow?.[cell] : null)) continue;
      let columns = changed.get(key);
      if (!columns) {
        columns = new Set();
        changed.set(key, columns);
      }
      columns.add(name);
    }
  }
  return changed;
}

/** The cells written under old column names that the new name has already replaced. */
export function dropRowAliases(live: JsonObject, from: JsonObject, to: JsonObject, renames: RowRenames): JsonObject {
  if (renames.size === 0) return live;
  const fromSets = datasetMap(from);
  const toSets = datasetMap(to);
  return inDoc(live, (set, scope, name) => {
    const path = scopeKey(scope, name);
    const aliases = renames.get(path);
    const fromSet = fromSets.get(path);
    const toSet = toSets.get(path);
    if (!aliases || !fromSet || !toSet) return set;
    const names = columnNames(set);
    if (!names || !Array.isArray(set.rows)) return set;
    const current = new Set(names);
    const targets = new Map<string, { target: string; rename: ColumnRename }>();
    for (const [old, rename] of aliases) {
      if (current.has(old)) continue;
      const target = resolveColumn(aliases, old);
      if (current.has(target)) targets.set(old, { target, rename });
    }
    if (targets.size === 0) return set;
    const changed = changedColumns(fromSet, toSet, names);
    if (changed.size === 0) return set;
    let dropped = false;
    const rows = set.rows.map((row) => {
      if (!isPacked(row)) return row;
      const columns = changed.get(row[ROW_KEY]);
      if (!columns || columns.size === 0) return row;
      const cells = row[CELLS];
      const rowKey = row[ROW_KEY];
      const drop = new Set<string>();
      for (const [old, { target, rename }] of targets) {
        const aliasKey = cellKey(old);
        if (!columns.has(target) || !Object.hasOwn(cells, aliasKey)) continue;
        const alias = cells[aliasKey] ?? null;
        const canonical = cells[cellKey(target)] ?? null;
        const hasFrom = rename.from !== undefined && Object.hasOwn(rename.from, rowKey);
        const from = hasFrom ? (rename.from?.[rowKey] ?? null) : undefined;
        if (hasFrom && sameJson(canonical, from) && !sameJson(alias, from)) continue;
        drop.add(aliasKey);
      }
      if (drop.size === 0) return row;
      dropped = true;
      return { ...row, [CELLS]: Object.fromEntries(Object.entries(cells).filter(([key]) => !drop.has(key))) };
    });
    return dropped ? { ...set, rows } : set;
  });
}

function datasetMap(doc: JsonObject): Map<string, JsonObject> {
  const sets = new Map<string, JsonObject>();
  eachDataset(doc, (set, scope, name) => void sets.set(scopeKey(scope, name), set));
  return sets;
}

/** A file, a diagram or a page as a shared document keeps it, and back. What has no rows comes back as the same object. */
export function packRows(doc: JsonObject, before?: JsonObject): JsonObject {
  const previous = before ? datasetMap(before) : undefined;
  return inDoc(doc, (set, scope, name) => packed(set, previous?.get(scopeKey(scope, name))));
}
export const unpackRows = (doc: JsonObject, renames?: RowRenames): JsonObject => inDoc(doc, (set, scope, name) => unpacked(set, scope, name, renames));
