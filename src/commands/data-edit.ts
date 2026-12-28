import { z } from 'zod';
import { isObject, isPagesDoc, viewOf, type Json, type JsonObject } from '../model/index.js';
import { bodyProblems } from 'oak-format/engine/model/data/body-rules.js';
import { readBody, toFormat, type DataFormat } from '../model/data/body/index.js';
import { cellFor, fitsColumn, isCell } from 'oak-format/engine/model/data/cells.js';
import { datasetProblems } from 'oak-format/engine/model/data/dataset-rules.js';
import { readTable } from '../model/data/import.js';
import { QUERY_COLUMNS } from 'oak-format/engine/model/data/query-rules.js';
import { columnAt, writeBlock } from 'oak-format/engine/model/data/rows.js';
import { BODY_FORMATS, COLUMN_TYPES, type Body, type Cell, type Column, type Dataset } from 'oak-format/engine/model/data/types.js';
import { bodyUses, hasColumnSteps, tableUses, type NameUse } from 'oak-format/engine/model/data/uses.js';
import { lookElements } from 'oak-format/engine/model/look/elements.js';
import { definitionsIn, joinDefinitions } from 'oak-format/engine/model/look/definitions.js';
import { levelsOf, type DefinitionLevel } from '../model/look/edit.js';
import { messagesIn } from 'oak-format/engine/model/scene/messages.js';
import { dropFromSteps } from 'oak-format/engine/model/scene/edit.js';
import { objects } from 'oak-format/engine/model/parts/common.js';
import { commandsTexts } from '../i18n/commands.js';
import { lookTexts } from 'oak-format/engine/i18n/look.js';
import { dataEditTexts } from '../i18n/data-edit.js';
import { ForceSchema, LevelSchema, levelWhere, nameText, onDefinitions, problemText } from './definitions.js';
import { isRefusal, type Refusal } from './refs.js';
import { defineCommand, edited, type Command, type CommandCtx, type CommandResult } from './types.js';
import { newProblem } from './wrongs.js';

/* The tables and the bodies of a file. Every edit works on a copy of the file and follows its names into their uses. */

type ListKey = 'datasets' | 'bodies';
type Outcome = CommandResult | Refusal;

const refused = (reason: string): Refusal => ({ refused: reason });

const listOf = (owner: JsonObject, key: ListKey | 'packets'): JsonObject => {
  const found = owner[key];
  return isObject(found) ? found : {};
};
const has = (owner: JsonObject, key: ListKey | 'packets', name: string): boolean => Object.hasOwn(listOf(owner, key), name);

/** Writes, replaces in its place or (without `value`) removes an entry; an empty list goes away. Names are data: `__proto__` is one. */
function putEntry(owner: JsonObject, key: ListKey, name: string, value: Json | undefined, as = name): void {
  const entries = Object.entries(listOf(owner, key));
  const at = entries.findIndex(([entry]) => entry === name);
  const made: [string, Json][] = value === undefined ? [] : [[as, value]];
  if (at < 0) entries.push(...made);
  else entries.splice(at, 1, ...made);
  if (entries.length > 0) owner[key] = Object.fromEntries(entries);
  else delete owner[key];
}

/** The page of the call inside a copy of the file, or the file itself. */
function pageLevel(file: JsonObject, page: string | undefined): DefinitionLevel | Refusal {
  const root: DefinitionLevel = { at: '', owner: file, page: undefined };
  if (!isPagesDoc(file)) return root;
  const view = viewOf(file, page);
  const own = view?.kind === 'inline' ? levelsOf(file).find(({ at }) => at === view.path) : undefined;
  if (own) return own;
  return refused(view?.kind === 'file' ? commandsTexts().run.pageInOtherFile(view.page.id, view.page.file ?? '') : commandsTexts().run.noDiagram);
}

/** Where the entry is, or where a new one goes. */
const levelOf = (file: JsonObject, key: ListKey, name: string, page: string | undefined, asked: z.output<typeof LevelSchema> | undefined): DefinitionLevel | Refusal =>
  levelWhere(file, (owner) => has(owner, key, name), page, asked);

/** The levels where the name means this entry: its own one, and for one of the file the pages that do not replace it. */
const seeing = (file: JsonObject, at: string, key: ListKey, name: string): DefinitionLevel[] =>
  levelsOf(file).filter((level) => level.at === at || (at === '' && !has(level.owner, key, name)));

const isTaken = (file: JsonObject, level: DefinitionLevel, key: ListKey, name: string): boolean =>
  level.at === '' ? levelsOf(file).some(({ owner }) => has(owner, key, name)) : has(level.owner, key, name) || has(file, key, name);

interface Use extends NameUse {
  diagram: JsonObject;
}

const datasetUses = (file: JsonObject, at: string, name: string): Use[] =>
  seeing(file, at, 'datasets', name).flatMap(({ owner: diagram }) =>
    tableUses(diagram)
      .filter(({ owner, key }) => owner[key] === name)
      .map((use) => ({ ...use, diagram })),
  );

type UseKind = 'box' | 'query' | 'heat' | 'action';
const kindOf = ({ owner, key }: NameUse): UseKind => (key === 'table' ? 'box' : key === 'from' ? 'query' : typeof owner.do === 'string' ? 'action' : 'heat');

function placeOf(use: Use): string {
  const t = dataEditTexts().places;
  const kind = kindOf(use);
  if (kind === 'action') return t.action(String(use.owner.do));
  return typeof use.owner.id === 'string' ? use.owner.id : t[kind];
}
const placesOf = (uses: readonly Use[]): string => [...new Set(uses.map(placeOf))].join(', ');
const touchedBy = (name: string, uses: readonly Use[]): string[] => [...new Set([name, ...uses.flatMap(({ owner }) => (typeof owner.id === 'string' ? [owner.id] : []))])];

/** Takes actions out of the steps, the scenarios and the taps of a diagram. */
function dropActionsOf(diagram: JsonObject, gone: ReadonlySet<JsonObject>): void {
  if (gone.size === 0) return;
  const drop = (steps: JsonObject[]): JsonObject[] => dropFromSteps(steps, (action) => gone.has(action));
  if (isObject(diagram.animate)) {
    const left = drop(objects(diagram.animate.steps));
    if (left.length > 0) diagram.animate.steps = left;
    else delete diagram.animate.steps;
    if (Object.keys(diagram.animate).length === 0) delete diagram.animate;
  }
  for (const scenario of objects(diagram.scenarios)) scenario.steps = drop(objects(scenario.steps));
  if (diagram.taps !== undefined) {
    const taps = objects(diagram.taps).flatMap((tap) => drop([tap]));
    if (taps.length > 0) diagram.taps = taps;
    else delete diagram.taps;
  }
}

const dropIn = (uses: readonly Use[], gone: ReadonlySet<JsonObject>): void => {
  for (const diagram of new Set(uses.map((use) => use.diagram))) dropActionsOf(diagram, gone);
};

const CellSchema = z.custom<Cell>(isCell, { error: () => dataEditTexts().cell });
const DatasetName = nameText().describe('Nombre de la tabla (cualquier texto).');
const BodyName = nameText().describe('Nombre del cuerpo (minúsculas, números y -).');
const ColumnName = nameText().describe('Nombre de la columna.');
const TypeSchema = z.enum(COLUMN_TYPES).describe('text, number o bool.');
const Columns = z
  .array(z.union([ColumnName, z.object({ name: ColumnName, type: TypeSchema.optional() })]))
  .describe('Columnas en orden; la primera es la clave. Un texto es una columna de tipo text.');
const RowValue = z.union([z.array(CellSchema), z.record(z.string(), CellSchema)]).describe('Valores en el orden de las columnas, o por nombre de columna.');
const Rows = z.array(RowValue).describe('Filas.');
const Block = z.array(z.array(CellSchema)).describe('Bloque de celdas, fila por fila, desde row y column; un texto se lee con el tipo de su columna y "" es vacío.');
const Text = z.string().describe('Texto pegado: JSON, CSV o XML.');
const Index = z.number().int().min(0).describe('Posición, contando desde 0.');

const DATASET_ACTIONS = ['create', 'import', 'rename', 'delete', 'set_cell', 'row_add', 'row_delete', 'row_move', 'set_cells', 'column_add', 'column_rename', 'column_retype', 'column_delete', 'column_move'] as const;
const Base = { name: DatasetName, level: LevelSchema.optional() };

const DatasetArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('create'), ...Base, title: z.string().optional(), columns: Columns.optional(), rows: Rows.optional(), text: Text.optional() }),
    z.object({ action: z.literal('import'), ...Base, text: Text, mode: z.enum(['replace', 'append']).optional() }),
    z.object({ action: z.literal('rename'), ...Base, to: DatasetName.optional(), title: z.string().nullable().optional() }),
    z.object({ action: z.literal('delete'), ...Base, force: ForceSchema.optional() }),
    z.object({ action: z.literal('set_cell'), ...Base, row: Index.optional(), key: CellSchema.optional(), column: ColumnName, value: CellSchema }),
    z.object({ action: z.literal('row_add'), ...Base, values: RowValue, at: Index.optional() }),
    z.object({ action: z.literal('row_delete'), ...Base, row: Index.optional(), key: CellSchema.optional() }),
    z.object({ action: z.literal('row_move'), ...Base, from: Index, to: Index }),
    z.object({ action: z.literal('set_cells'), ...Base, row: Index, column: ColumnName, cells: Block }),
    z.object({ action: z.literal('column_add'), ...Base, column: ColumnName, type: TypeSchema.optional(), value: CellSchema.optional(), at: Index.optional() }),
    z.object({ action: z.literal('column_rename'), ...Base, column: ColumnName, to: ColumnName }),
    z.object({ action: z.literal('column_retype'), ...Base, column: ColumnName, type: TypeSchema }),
    z.object({ action: z.literal('column_delete'), ...Base, column: ColumnName, force: ForceSchema.optional() }),
    z.object({ action: z.literal('column_move'), ...Base, column: ColumnName, to: Index }),
  ],
  { error: () => dataEditTexts().badAction(DATASET_ACTIONS.join(', ')) },
);
type DatasetArgs = z.output<typeof DatasetArgsSchema>;
type DatasetOf<A extends DatasetArgs['action']> = Extract<DatasetArgs, { action: A }>;

/** The values of a row in the order of the columns, each one with the type of its column when it fits. */
function rowOf(columns: readonly Column[], values: z.output<typeof RowValue>): Cell[] | Refusal {
  const t = dataEditTexts();
  if (Array.isArray(values)) {
    if (values.length > columns.length) return refused(t.longRow(columns.length));
    return columns.map((column, i) => cellFor(values[i] ?? null, column.type));
  }
  const unknown = Object.keys(values).filter((name) => !columns.some((column) => column.name === name));
  if (unknown.length > 0) return refused(t.extraValues(unknown.join(', ')));
  return columns.map((column) => cellFor(Object.hasOwn(values, column.name) ? (values[column.name] ?? null) : null, column.type));
}

function rowsOf(columns: readonly Column[], rows: readonly z.output<typeof RowValue>[]): Cell[][] | Refusal {
  const out: Cell[][] = [];
  for (const values of rows) {
    const row = rowOf(columns, values);
    if (isRefusal(row)) return row;
    out.push(row);
  }
  return out;
}

/** `into`: the table that is there; its text columns take what is pasted as it is written, so `1.50` stays. */
function tableFrom(text: string, into?: Dataset): Dataset | Refusal {
  const read = readTable(text, undefined, (name) => (into?.columns.some((column) => column.name === name && column.type === 'text') ? 'text' : undefined));
  if ('dataset' in read) return read.dataset;
  const t = dataEditTexts();
  return refused(t.unreadable(t.table[read.problem], read.detail ?? ''));
}

function created(args: DatasetOf<'create'>): Dataset | Refusal {
  const t = dataEditTexts();
  const { columns, rows, text, title } = args;
  if (text !== undefined && (columns !== undefined || rows !== undefined)) return refused(t.notBoth);
  const named = title === undefined ? {} : { title };
  if (text !== undefined) {
    const read = tableFrom(text);
    return isRefusal(read) ? read : { ...named, ...read };
  }
  if (columns === undefined) return refused(t.needsColumns);
  const made = columns.map((column): Column => (typeof column === 'string' ? { name: column, type: 'text' } : { name: column.name, type: column.type ?? 'text' }));
  const filled = rowsOf(made, rows ?? []);
  return isRefusal(filled) ? filled : { ...named, columns: made, rows: filled };
}

/** The rows of a text put after those of the dataset, by the names of the columns. */
function appended(set: Dataset, read: Dataset): Dataset | Refusal {
  const t = dataEditTexts();
  const unknown = read.columns.filter(({ name }) => columnAt(set, name) < 0).map(({ name }) => name);
  if (unknown.length > 0) return refused(t.unknownColumns(unknown.join(', ')));
  const rows = read.rows.map((row) =>
    set.columns.map((column) => {
      const at = columnAt(read, column.name);
      return at < 0 ? null : cellFor(row[at] ?? null, column.type);
    }),
  );
  return { ...set, rows: [...set.rows, ...rows] };
}

function rowIndex(set: Dataset, { row, key }: { row?: number | undefined; key?: Cell | undefined }): number | Refusal {
  const t = dataEditTexts();
  if ((row === undefined) === (key === undefined)) return refused(t.needsRow);
  if (row !== undefined) return set.rows[row] ? row : refused(t.noRow(String(row)));
  const own = cellFor(key ?? null, set.columns[0]?.type ?? 'text');
  const at = set.rows.findIndex((cells) => cells[0] === own);
  return at >= 0 ? at : refused(t.noRow(String(key)));
}

const moved = <T>(list: readonly T[], from: number, to: number): T[] => {
  const out = [...list];
  const [item] = out.splice(from, 1);
  if (item !== undefined) out.splice(to, 0, item);
  return out;
};

const renamedKey = (map: JsonObject, from: string, to: string): JsonObject => Object.fromEntries(Object.entries(map).map(([key, value]) => [key === from ? to : key, value]));

/** The maps of an action whose keys are columns. */
const cellMaps = ({ owner }: Use): ['cells' | 'where', JsonObject][] =>
  (['cells', 'where'] as const).flatMap((key): ['cells' | 'where', JsonObject][] => {
    const map = owner[key];
    return isObject(map) ? [[key, map]] : [];
  });

/** The columns that the steps of a query name. */
const stepsIn = (use: Use): readonly Json[] => (hasColumnSteps(use) && Array.isArray(use.owner.steps) ? use.owner.steps : []);

function namesColumn(use: Use, column: string): boolean {
  const { owner } = use;
  switch (kindOf(use)) {
    case 'box':
      return Array.isArray(owner.show) && owner.show.includes(column);
    case 'query':
      return QUERY_COLUMNS.some((key) => owner[key] === column) || stepsIn(use).includes(column);
    case 'heat':
      return owner.metric === column || owner.on === column || owner.time === column;
    case 'action':
      return cellMaps(use).some(([, map]) => Object.hasOwn(map, column));
  }
}

function renameColumnIn(use: Use, from: string, to: string): void {
  const { owner } = use;
  const rename = (list: Json | undefined): Json[] | undefined => (Array.isArray(list) ? list.map((item) => (item === from ? to : item)) : undefined);
  const kind = kindOf(use);
  if (kind === 'box') {
    const show = rename(owner.show);
    if (show) owner.show = show;
  } else if (kind === 'action') {
    for (const [key, map] of cellMaps(use)) owner[key] = renamedKey(map, from, to);
  } else {
    for (const key of kind === 'query' ? QUERY_COLUMNS : (['metric', 'on', 'time'] as const)) if (owner[key] === from) owner[key] = to;
    if (hasColumnSteps(use)) {
      const steps = rename(owner.steps);
      if (steps) owner.steps = steps;
    }
  }
}

function removeColumnFrom(use: Use, column: string, gone: Set<JsonObject>): void {
  const { owner } = use;
  const without = (list: Json | undefined): Json[] => (Array.isArray(list) ? list.filter((item) => item !== column) : []);
  switch (kindOf(use)) {
    case 'box': {
      const show = without(owner.show);
      if (show.length > 0) owner.show = show;
      else delete owner.show;
      break;
    }
    case 'query':
      for (const key of QUERY_COLUMNS) if (owner[key] === column) delete owner[key];
      if (stepsIn(use).length > 0) owner.steps = without(owner.steps);
      break;
    case 'heat':
      if (owner.metric === column || owner.on === column) delete use.diagram.heat;
      else delete owner.time;
      break;
    case 'action':
      for (const [key, map] of cellMaps(use)) {
        const left = Object.entries(map).filter(([name]) => name !== column);
        owner[key] = Object.fromEntries(left);
        if (left.length === 0) gone.add(owner);
      }
  }
}

/** The rows that an `insert` adds have their values in the order of the columns. */
function reorderInserts(uses: readonly Use[], change: (row: Json[]) => Json[]): void {
  for (const { owner } of uses) if (owner.do === 'insert' && Array.isArray(owner.row)) owner.row = change(owner.row);
}

const keyedActions = (uses: readonly Use[]): Use[] => uses.filter(({ owner }) => owner.do === 'update' || owner.do === 'delete');

interface Edit {
  set: Dataset;
  summary: string;
}

/** A change of the columns, with what it changes in the uses of the dataset. */
function columnEdit(set: Dataset, args: DatasetOf<'column_add' | 'column_rename' | 'column_retype' | 'column_delete' | 'column_move'>, uses: Use[]): Edit | Refusal {
  const t = dataEditTexts();
  const summary = t.changed(args.name);
  const at = columnAt(set, args.column);
  if (args.action !== 'column_add' && at < 0) return refused(t.noColumn(args.column));
  switch (args.action) {
    case 'column_add': {
      if (at >= 0) return refused(t.columnTaken(args.column));
      const to = args.at ?? set.columns.length;
      if (to > set.columns.length) return refused(t.noPlace(to, set.columns.length));
      if (to === 0 && keyedActions(uses).length > 0) return refused(t.keyUsed(placesOf(keyedActions(uses))));
      const type = args.type ?? 'text';
      const value = cellFor(args.value ?? null, type);
      reorderInserts(uses, (row) => [...row.slice(0, to), value, ...row.slice(to)]);
      const columns = [...set.columns.slice(0, to), { name: args.column, type }, ...set.columns.slice(to)];
      return { set: { ...set, columns, rows: set.rows.map((row) => [...row.slice(0, to), value, ...row.slice(to)]) }, summary };
    }
    case 'column_rename': {
      if (args.to !== args.column && columnAt(set, args.to) >= 0) return refused(t.columnTaken(args.to));
      for (const use of uses) renameColumnIn(use, args.column, args.to);
      return { set: { ...set, columns: set.columns.map((column, i) => (i === at ? { ...column, name: args.to } : column)) }, summary: t.renamed(args.column, args.to) };
    }
    case 'column_retype': {
      const unfit = set.rows.flatMap((row, i) => (fitsColumn(row[at] ?? null, args.type) ? [] : [`${i} (${String(row[at])})`]));
      if (unfit.length > 0) return refused(t.unfit(args.column, args.type, unfit.join(', ')));
      const convert = (value: Json): Json => (isCell(value) ? cellFor(value, args.type) : value);
      reorderInserts(uses, (row) => row.map((value, i) => (i === at ? convert(value) : value)));
      for (const use of uses) {
        for (const [key, map] of cellMaps(use)) use.owner[key] = Object.fromEntries(Object.entries(map).map(([name, value]) => [name, name === args.column ? convert(value) : value]));
        if (at === 0 && use.owner.key !== undefined) use.owner.key = convert(use.owner.key);
      }
      const columns = set.columns.map((column, i) => (i === at ? { ...column, type: args.type } : column));
      return { set: { ...set, columns, rows: set.rows.map((row) => row.map((value, i) => (i === at ? cellFor(value, args.type) : value))) }, summary };
    }
    case 'column_delete': {
      const keyed = at === 0 ? keyedActions(uses) : [];
      const naming = uses.filter((use) => namesColumn(use, args.column));
      if (!args.force && keyed.length > 0) return refused(t.keyUsed(placesOf(keyed)));
      if (!args.force && naming.length > 0) return refused(t.inUse(args.column, placesOf(naming)));
      const gone = new Set(keyed.map(({ owner }) => owner));
      for (const use of naming) removeColumnFrom(use, args.column, gone);
      const drop = <T>(list: readonly T[]): T[] => list.filter((_, i) => i !== at);
      reorderInserts(uses, drop);
      dropIn(uses, gone);
      return { set: { ...set, columns: drop(set.columns), rows: set.rows.map(drop) }, summary: t.removed(args.column) };
    }
    case 'column_move': {
      if (args.to >= set.columns.length) return refused(t.noPlace(args.to, set.columns.length));
      if ((at === 0) !== (args.to === 0) && keyedActions(uses).length > 0) return refused(t.keyUsed(placesOf(keyedActions(uses))));
      reorderInserts(uses, (row) => moved(row, at, args.to));
      return { set: { ...set, columns: moved(set.columns, at, args.to), rows: set.rows.map((row) => moved(row, at, args.to)) }, summary };
    }
  }
}

function contentEdit(set: Dataset, args: DatasetOf<'import' | 'set_cell' | 'set_cells' | 'row_add' | 'row_delete' | 'row_move'>): Edit | Refusal {
  const t = dataEditTexts();
  const summary = t.changed(args.name);
  switch (args.action) {
    case 'import': {
      const read = tableFrom(args.text, set);
      if (isRefusal(read)) return read;
      const mode = args.mode ?? 'replace';
      const next = mode === 'append' ? appended(set, read) : { ...(set.title === undefined ? {} : { title: set.title }), columns: read.columns, rows: read.rows };
      return isRefusal(next) ? next : { set: next, summary: t.imported(args.name, read.rows.length, mode) };
    }
    case 'set_cell': {
      const row = rowIndex(set, args);
      if (isRefusal(row)) return row;
      const at = columnAt(set, args.column);
      const column = set.columns[at];
      if (!column) return refused(t.noColumn(args.column));
      return { set: { ...set, rows: set.rows.map((cells, i) => (i === row ? cells.map((cell, c) => (c === at ? cellFor(args.value, column.type) : cell)) : cells)) }, summary };
    }
    case 'set_cells': {
      const column = columnAt(set, args.column);
      if (column < 0) return refused(t.noColumn(args.column));
      if (args.row > set.rows.length) return refused(t.noPlace(args.row, set.rows.length));
      return { set: writeBlock(set, { row: args.row, column }, args.cells), summary };
    }
    case 'row_add': {
      const to = args.at ?? set.rows.length;
      if (to > set.rows.length) return refused(t.noPlace(to, set.rows.length));
      const row = rowOf(set.columns, args.values);
      return isRefusal(row) ? row : { set: { ...set, rows: [...set.rows.slice(0, to), row, ...set.rows.slice(to)] }, summary };
    }
    case 'row_delete': {
      const row = rowIndex(set, args);
      return isRefusal(row) ? row : { set: { ...set, rows: set.rows.filter((_, i) => i !== row) }, summary };
    }
    case 'row_move': {
      if (!set.rows[args.from]) return refused(t.noRow(String(args.from)));
      if (args.to >= set.rows.length) return refused(t.noPlace(args.to, set.rows.length));
      return { set: { ...set, rows: moved(set.rows, args.from, args.to) }, summary };
    }
  }
}

function removeDataset(level: DefinitionLevel, name: string, uses: Use[], force: boolean | undefined, file: JsonObject): string | Refusal {
  const t = dataEditTexts();
  const left = level.at !== '' && has(file, 'datasets', name) ? [] : uses;
  const queries = left.filter((use) => kindOf(use) === 'query');
  if (queries.length > 0) return refused(t.usedByQuery(name, placesOf(queries)));
  if (!force && left.length > 0) return refused(t.inUse(name, placesOf(left)));
  const gone = new Set<JsonObject>();
  for (const use of left) {
    const kind = kindOf(use);
    if (kind === 'action') gone.add(use.owner);
    else if (kind === 'heat') delete use.diagram.heat;
    else for (const key of ['table', 'show', 'tableRows', 'rows'] as const) if (key !== 'rows' || typeof use.owner.rows === 'number') delete use.owner[key];
  }
  dropIn(left, gone);
  putEntry(level.owner, 'datasets', name, undefined);
  return t.removed(name);
}

/** The new list with what a dataset needs to be right, or the first thing that is wrong. */
function putDataset(level: DefinitionLevel, name: string, set: Dataset, as = name): Refusal | undefined {
  /* The strict reading drops this key of a record, so it refuses it. */
  if (as === '__proto__') return refused(lookTexts().badName(as));
  const wrong = problemText(datasetProblems(as, set));
  if (wrong !== undefined) return refused(wrong);
  if (set.columns.some((column) => column.name === '')) return refused(dataEditTexts().emptyName);
  putEntry(level.owner, 'datasets', name, set, as);
  return undefined;
}

function editDataset(file: JsonObject, args: DatasetArgs, ctx: CommandCtx): Outcome {
  const t = dataEditTexts();
  const next = structuredClone(file);
  const level = levelOf(next, 'datasets', args.name, ctx.page, args.level);
  if (isRefusal(level)) return level;
  const finish = (summary: string, uses: readonly Use[] = []): Outcome => {
    const wrong = newProblem(file, next);
    return wrong === undefined ? edited(file, next, touchedBy(args.name, uses), summary) : refused(wrong);
  };
  if (args.action === 'create') {
    if (isTaken(next, level, 'datasets', args.name)) return refused(t.taken(args.name));
    const set = created(args);
    if (isRefusal(set)) return set;
    return putDataset(level, args.name, set) ?? finish(t.created(args.name, set.columns.length, set.rows.length));
  }
  if (!has(level.owner, 'datasets', args.name)) return refused(t.noDataset(args.name));
  const old = listOf(level.owner, 'datasets')[args.name];
  const broken = problemText(datasetProblems(args.name, old));
  if (broken !== undefined && args.action !== 'delete') return refused(broken);
  const set = old as Dataset;
  const uses = datasetUses(next, level.at, args.name);
  switch (args.action) {
    case 'delete': {
      const summary = removeDataset(level, args.name, uses, args.force, next);
      return isRefusal(summary) ? summary : finish(summary, uses);
    }
    case 'rename': {
      const to = args.to ?? args.name;
      if (to !== args.name && isTaken(next, level, 'datasets', to)) return refused(t.taken(to));
      const { title: oldTitle, ...rest } = set;
      const title = args.title === undefined ? oldTitle : (args.title ?? undefined);
      for (const use of uses) use.owner[use.key] = to;
      const wrong = putDataset(level, args.name, title === undefined ? rest : { title, ...rest }, to);
      return wrong ?? finish(to === args.name ? t.titled(to) : t.renamed(args.name, to), uses);
    }
    default: {
      const made =
        args.action === 'column_add' || args.action === 'column_rename' || args.action === 'column_retype' || args.action === 'column_delete' || args.action === 'column_move'
          ? columnEdit(set, args, uses)
          : contentEdit(set, args);
      if (isRefusal(made)) return made;
      return putDataset(level, args.name, made.set) ?? finish(made.summary, uses);
    }
  }
}

const DATASET_DESCRIPTION =
  'Crea y cambia las tablas de datos del archivo (dataset), que usan las tablas vivas, los gráficos, el mapa de calor y las acciones insert, update, delete y select. La primera columna es la clave. Filas y lugares se cuentan desde 0. Acciones (campo action): ' +
  'create {name, title?, columns, rows?} o {name, text}: text es JSON, CSV o XML pegado. ' +
  'import {name, text, mode?}: replace (default) cambia columnas y filas; append agrega las filas por nombre de columna. ' +
  'rename {name, to?, title?}: cambia nombre (con todos sus usos) o título. delete {name, force?}. ' +
  'set_cell {name, row|key, column, value}; set_cells {name, row, column, cells}: escribe un bloque desde ahí y agrega las filas que falten; row_add {name, values, at?}; row_delete {name, row|key}; row_move {name, from, to}. ' +
  'column_add {name, column, type?, value?, at?}; column_rename {name, column, to}; column_retype {name, column, type} dice qué filas no calzan; column_delete {name, column, force?}; column_move {name, column, to}. ' +
  'En un archivo de varias páginas, level elige file (común) o page. Un solo paso deshacible.';

export const datasetEditCommand = defineCommand({
  name: 'dataset_edit',
  title: 'Tablas de datos',
  description: DATASET_DESCRIPTION,
  args: DatasetArgsSchema,
  toolShape: {
    action: z.enum(DATASET_ACTIONS).describe('Qué hacer con la tabla.'),
    name: DatasetName,
    level: LevelSchema.optional(),
    title: z.string().nullable().optional(),
    columns: Columns.optional(),
    rows: Rows.optional(),
    text: Text.optional(),
    mode: z.enum(['replace', 'append']).optional(),
    to: z.union([DatasetName, Index]).optional().describe('Nombre nuevo (rename, column_rename) o lugar (row_move, column_move).'),
    from: Index.optional(),
    force: ForceSchema.optional(),
    row: Index.optional(),
    key: CellSchema.optional(),
    column: ColumnName.optional(),
    value: CellSchema.optional(),
    values: RowValue.optional(),
    cells: Block.optional(),
    at: Index.optional(),
    type: TypeSchema.optional(),
  },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) => onDefinitions('dataset_edit', file, () => editDataset(file, args, ctx)),
});

const BODY_ACTIONS = ['create', 'set', 'convert', 'rename', 'delete', 'attach', 'detach'] as const;
const DATA_FORMATS = ['json', 'xml', 'yaml', 'csv', 'form'] as const satisfies readonly DataFormat[];
const FormatSchema = z.enum(BODY_FORMATS).describe(`Formato: ${BODY_FORMATS.join(', ')}.`);
const BodyText = z.string().describe('El texto del cuerpo, tal cual.');
const Targets = {
  connection: z.string().optional().describe('Conexión: "a->b" o su ruta (edges.0).'),
  message: z.string().optional().describe('Mensaje de una secuencia: "a->b" o su ruta (steps.0).'),
  endpoint: z.string().optional().describe('Endpoint: "caja.fila".'),
  packet: z.string().optional().describe('Nombre del paquete.'),
};
const BodyBase = { name: BodyName, level: LevelSchema.optional() };

const BodyArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('create'), ...BodyBase, format: FormatSchema.optional(), text: BodyText, type: z.string().optional(), title: z.string().optional() }),
    z.object({ action: z.literal('set'), ...BodyBase, format: FormatSchema.optional(), text: BodyText.optional(), type: z.string().nullable().optional(), title: z.string().nullable().optional() }),
    z.object({ action: z.literal('convert'), ...BodyBase, format: z.enum(DATA_FORMATS) }),
    z.object({ action: z.literal('rename'), ...BodyBase, to: BodyName }),
    z.object({ action: z.literal('delete'), ...BodyBase, force: ForceSchema.optional() }),
    z.object({ action: z.literal('attach'), ...BodyBase, ...Targets }),
    z.object({ action: z.literal('detach'), ...Targets }),
  ],
  { error: () => dataEditTexts().badAction(BODY_ACTIONS.join(', ')) },
);
type BodyArgs = z.output<typeof BodyArgsSchema>;

/** A body that does not read is saved: the result says why. */
function report(body: Body): string | undefined {
  const view = readBody(body);
  return 'problem' in view ? dataEditTexts().cannotParse(body.format, view.problem, view.line) : undefined;
}

interface Holder {
  owner: JsonObject;
  ref: string;
}

const WITH_BODY_LINES: readonly string[] = ['architecture', 'flow', 'state'];

/** The connection, message, endpoint or packet of the page that a call names. */
function holderOf(file: JsonObject, args: BodyArgs, page: string | undefined): Holder | Refusal {
  const t = dataEditTexts();
  if (args.action !== 'attach' && args.action !== 'detach') return refused(t.oneTarget);
  const { connection, message, endpoint, packet } = args;
  if ([connection, message, endpoint, packet].filter((v) => v !== undefined).length !== 1) return refused(t.oneTarget);
  const level = pageLevel(file, page);
  if (isRefusal(level)) return level;
  const diagram = level.owner;
  const type = typeof diagram.type === 'string' ? diagram.type : '';
  if (packet !== undefined) {
    const owner = [diagram, file].map((at) => listOf(at, 'packets')).find((list) => Object.hasOwn(list, packet));
    const found = owner?.[packet];
    return isObject(found) ? { owner: found, ref: packet } : refused(t.noTarget(packet));
  }
  if (endpoint !== undefined) {
    if (type !== 'architecture') return refused(t.wrongType('endpoint', 'architecture'));
    const rows = lookElements(diagram).flatMap(({ element: { id, endpoints } }) => objects(endpoints).map((row) => ({ name: `${String(id)}.${String(row.id)}`, row })));
    const found = rows.find(({ name }) => name === endpoint);
    return found ? { owner: found.row, ref: endpoint } : refused(t.noTarget(endpoint));
  }
  const ref = connection ?? message ?? '';
  if (connection !== undefined && !WITH_BODY_LINES.includes(type)) return refused(t.wrongType('connection', WITH_BODY_LINES.join(', ')));
  if (message !== undefined && type !== 'sequence') return refused(t.wrongType('message', 'sequence'));
  const lines = connection !== undefined ? lookElements(diagram).filter(({ role }) => role === 'edge') : messagesIn(diagram);
  const found = lines.find(({ element, path }) => path.join('.') === ref || `${String(element.from)}->${String(element.to)}` === ref.replace(/\s*->\s*/, '->'));
  return found ? { owner: found.element, ref } : refused(t.noTarget(ref));
}

interface BodyUse {
  owner: JsonObject;
  place: string;
}

function usesOfBody(file: JsonObject, at: string, name: string): BodyUse[] {
  return seeing(file, at, 'bodies', name).flatMap(({ owner: diagram }) => [
    ...bodyUses(diagram)
      .filter(({ owner, key }) => owner[key] === name)
      .map(({ owner, path }) => ({ owner, place: typeof owner.from === 'string' ? `${owner.from} -> ${String(owner.to)}` : typeof owner.id === 'string' ? owner.id : path.join('.') })),
    ...Object.entries(listOf(diagram, 'packets')).flatMap(([packet, owner]) => (isObject(owner) && owner.body === name ? [{ owner, place: `packet ${packet}` }] : [])),
  ]);
}

function editBody(file: JsonObject, args: BodyArgs, ctx: CommandCtx): Outcome {
  const t = dataEditTexts();
  const next = structuredClone(file);
  const finish = (summary: string, touched: string[], detail?: string): Outcome => {
    const wrong = newProblem(file, next);
    if (wrong !== undefined) return refused(wrong);
    const result = edited(file, next, touched, summary);
    return detail === undefined ? result : { ...result, detail };
  };
  if (args.action === 'detach') {
    const target = holderOf(next, args, ctx.page);
    if (isRefusal(target)) return target;
    if (target.owner.body === undefined) return refused(t.noBodyThere(target.ref));
    delete target.owner.body;
    return finish(t.detached(target.ref), [target.ref]);
  }
  const { name } = args;
  if (args.action === 'attach') {
    const target = holderOf(next, args, ctx.page);
    if (isRefusal(target)) return target;
    const page = pageLevel(next, ctx.page);
    if (isRefusal(page)) return page;
    if (!Object.hasOwn(joinDefinitions(definitionsIn(next), definitionsIn(page.owner)).bodies ?? {}, name)) return refused(t.noBody(name));
    target.owner.body = name;
    return finish(t.attached(name, target.ref), [target.ref]);
  }
  const level = levelOf(next, 'bodies', name, ctx.page, args.level);
  if (isRefusal(level)) return level;
  const write = (body: Body, summary: string): Outcome => {
    const wrong = problemText(bodyProblems(name, body));
    if (wrong !== undefined) return refused(wrong);
    putEntry(level.owner, 'bodies', name, body);
    return finish(summary, [name], report(body));
  };
  if (args.action === 'create') {
    if (isTaken(next, level, 'bodies', name)) return refused(t.taken(name));
    const { format = 'json', text, type, title } = args;
    return write({ format, ...(type === undefined ? {} : { type }), ...(title === undefined ? {} : { title }), text: text.replace(/\r\n?/g, '\n') }, t.bodyMade(name));
  }
  const found = listOf(level.owner, 'bodies')[name];
  if (!has(level.owner, 'bodies', name) || !isObject(found)) return refused(t.noBody(name));
  const old = found as Body;
  switch (args.action) {
    case 'set': {
      const body: Body = { ...old, format: args.format ?? old.format, text: args.text?.replace(/\r\n?/g, '\n') ?? old.text };
      for (const key of ['type', 'title'] as const) {
        const value = args[key];
        if (value === null) delete body[key];
        else if (value !== undefined) body[key] = value;
      }
      return write(body, t.bodySet(name));
    }
    case 'convert': {
      if (old.format === 'sql' || old.format === 'graphql' || old.format === 'text') return refused(t.cannotConvert(old.format));
      if (old.format === args.format) return finish(t.converted(name, args.format), []);
      const view = readBody(old);
      if ('problem' in view) return refused(t.unparsed(view.problem));
      const { type: _type, ...rest } = old;
      return write({ ...rest, format: args.format, text: toFormat(view.tree, args.format) }, t.converted(name, args.format));
    }
    case 'rename': {
      if (args.to !== name && isTaken(next, level, 'bodies', args.to)) return refused(t.taken(args.to));
      const wrong = problemText(bodyProblems(args.to, old));
      if (wrong !== undefined) return refused(wrong);
      for (const { owner } of usesOfBody(next, level.at, name)) owner.body = args.to;
      putEntry(level.owner, 'bodies', name, old, args.to);
      return finish(t.renamed(name, args.to), [args.to]);
    }
    case 'delete': {
      const uses = level.at !== '' && has(next, 'bodies', name) ? [] : usesOfBody(next, level.at, name);
      if (!args.force && uses.length > 0) return refused(t.inUse(name, [...new Set(uses.map(({ place }) => place))].join(', ')));
      for (const { owner } of uses) delete owner.body;
      putEntry(level.owner, 'bodies', name, undefined);
      return finish(t.removed(name), [name]);
    }
  }
}

const BODY_DESCRIPTION =
  'Crea y cambia los cuerpos de ejemplo (body) del archivo y los pone en conexiones, mensajes, endpoints y paquetes. Un cuerpo que no se lee se guarda igual y el resultado dice por qué. Acciones (campo action): ' +
  'create {name, text, format?, type?, title?} (format json por defecto); set {name, text?, format?, type?, title?} (null quita type o title); ' +
  'convert {name, format}: a json, xml, yaml, csv o form; rename {name, to}: con todos sus usos; delete {name, force?}; ' +
  'attach {name, connection | message | endpoint | packet}; detach {connection | message | endpoint | packet}. ' +
  'En un archivo de varias páginas, level elige file (común) o page. Un solo paso deshacible.';

export const bodyEditCommand = defineCommand({
  name: 'body_edit',
  title: 'Cuerpos de ejemplo',
  description: BODY_DESCRIPTION,
  args: BodyArgsSchema,
  toolShape: {
    action: z.enum(BODY_ACTIONS).describe('Qué hacer con el cuerpo.'),
    name: BodyName.optional(),
    level: LevelSchema.optional(),
    format: FormatSchema.optional(),
    text: BodyText.optional(),
    type: z.string().nullable().optional(),
    title: z.string().nullable().optional(),
    to: BodyName.optional(),
    force: ForceSchema.optional(),
    ...Targets,
  },
  scope: 'file',
  onPage: true,
  run: (file, args, ctx) => onDefinitions('body_edit', file, () => editBody(file, args, ctx)),
});

export const DATA_COMMANDS: readonly Command[] = [datasetEditCommand, bodyEditCommand];
