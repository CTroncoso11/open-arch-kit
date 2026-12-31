import { z } from 'zod';
import { isObject, type Json, type JsonObject, type Point } from 'oak-format/engine/model/model.js';
import { matrix, points, series } from 'oak-format/engine/model/data/query.js';
import { queryRuleProblems } from 'oak-format/engine/model/data/query-rules.js';
import type { DataQuery, Dataset } from 'oak-format/engine/model/data/types.js';
import { fitQuery, sampleDataset } from '../model/parts/chart-query.js';
import { addShape, findShape, patchShape } from 'oak-format/engine/model/shapes.js';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { QuerySchema } from 'oak-format/engine/specs/data.js';
import { definitionsSeen } from './definitions.js';
import { newProblem } from './wrongs.js';
import { setAt } from 'oak-format/engine/model/path.js';
import { objects, str, strings } from 'oak-format/engine/model/parts/common.js';
import {
  CHART_KINDS,
  categoryName,
  chartKind,
  editValue,
  insertColumn,
  insertSeries,
  removeChartParts,
  seriesName,
  valuesOf,
  type ChartKind,
} from 'oak-format/engine/model/parts/chart.js';
import { isRefusal, type Refusal } from './refs.js';
import { JsonObjectSchema } from './schemas.js';
import { defineCommand, edited, refuse, type Command, type CommandCtx, type CommandResult } from './types.js';
import { commandsTexts } from '../i18n/commands.js';

type Selector = string | number;

const selectorName = (): z.ZodString => z.string({ error: () => commandsTexts().chart.selectorName }).min(1, { error: () => commandsTexts().chart.selectorNameEmpty });
const selectorIndex = (): z.ZodNumber =>
  z
    .number({ error: () => commandsTexts().chart.selectorIndex })
    .int({ error: () => commandsTexts().schema.integer })
    .min(0, { error: () => commandsTexts().schema.nonNegative });
const nameOrIndex = (): z.ZodType<Selector> =>
  z.union([selectorName(), selectorIndex()], { error: () => commandsTexts().chart.selector });

const SeriesSelector = nameOrIndex().describe('Serie: nombre exacto o índice (0 = la primera).');
const CategorySelector = nameOrIndex().describe('Categoría: nombre exacto o índice (0 = la primera).');
const selectorListSchema = (list: 'seriesList' | 'categoryList'): z.ZodType<Selector | Selector[]> =>
  z.union([nameOrIndex(), z.array(nameOrIndex(), { error: () => commandsTexts().chart[list].list }).min(1, { error: () => commandsTexts().chart[list].atLeastOne })], {
    error: () => commandsTexts().chart[list].invalid,
  });
const SeriesSelectorList = selectorListSchema('seriesList').describe('Serie o series a eliminar: nombre exacto o índice, una o una lista.');
const CategorySelectorList = selectorListSchema('categoryList').describe('Categoría o categorías a eliminar: nombre exacto o índice, una o una lista.');

const numberList = (description: string): z.ZodArray<z.ZodNumber> =>
  z.array(z.number({ error: () => commandsTexts().chart.eachNumber }), { error: () => commandsTexts().chart.numberList }).describe(description);

const ValueAction = z.object({
  action: z.literal('value').describe('Cambia un valor de una serie y categoría.'),
  series: SeriesSelector,
  category: CategorySelector,
  value: z.number({ error: () => commandsTexts().schema.number }).describe('Valor numérico nuevo; si la serie es más corta se completa con ceros.'),
});

const ValuesAction = z.object({
  action: z.literal('values').describe('Reemplaza los valores completos de una serie.'),
  series: SeriesSelector,
  values: numberList('Valores en orden de categorías; los faltantes se completan con 0.'),
});

const AddCategoryAction = z.object({
  action: z.literal('add_category').describe('Inserta una categoría nueva.'),
  at: z
    .number({ error: () => commandsTexts().schema.integer })
    .int({ error: () => commandsTexts().schema.integer })
    .min(0, { error: () => commandsTexts().schema.nonNegative })
    .optional()
    .describe('Posición donde insertar la categoría (0 = al inicio; por defecto al final).'),
  name: z.string({ error: () => commandsTexts().schema.text }).min(1, { error: () => commandsTexts().schema.notEmpty }).describe('Nombre de la categoría nueva.'),
});

const AddSeriesAction = z.object({
  action: z.literal('add_series').describe('Agrega una serie nueva al final.'),
  name: z.string({ error: () => commandsTexts().schema.text }).min(1, { error: () => commandsTexts().schema.notEmpty }).describe('Nombre de la serie nueva.'),
  values: numberList('Valores en orden de categorías; los faltantes se completan con 0.').optional(),
});

const RemoveAction = z.object({
  action: z.literal('remove').describe('Elimina series y/o categorías.'),
  series: SeriesSelectorList.optional(),
  categories: CategorySelectorList.optional(),
});

const RenameAction = z.object({
  action: z.literal('rename').describe('Renombra una serie o una categoría.'),
  series: SeriesSelector.optional().describe('Serie a renombrar; indica series o category, no ambos.'),
  category: CategorySelector.optional().describe('Categoría a renombrar; indica series o category, no ambos.'),
  name: z.string({ error: () => commandsTexts().schema.text }).describe('Nombre nuevo.'),
});

const KindAction = z.object({
  action: z.literal('kind').describe('Cambia el tipo de gráfico.'),
  kind: z.enum(CHART_KINDS, { error: () => commandsTexts().chart.badKind(CHART_KINDS.join(', ')) }).describe(`Tipo de gráfico: ${CHART_KINDS.join(', ')}.`),
});

const QUERY_HELP =
  'Qué lee de una tabla de datos (dataset_edit): { from, by?, sum? | avg? | count?, split?, x?, y?, color?, size?, max?, steps?, sort? (value, name), top? }. scatter usa x e y; heatmap, x, y y sum, avg o count. null deja escritos los valores que se ven.';
const DataAction = z.object({
  action: z.literal('data').describe('Une el gráfico a una tabla de datos, o lo separa.'),
  data: QuerySchema.nullable(),
});

const PointSchema = z.object({ x: z.number(), y: z.number(), group: z.string().optional(), size: z.number().optional(), label: z.string().optional() });
const Points = z.array(PointSchema).describe('Puntos de un scatter: { x, y, group?, size?, label? }. Reemplaza todos.');
const PointsAction = z.object({ action: z.literal('points').describe('Pone los puntos de un scatter.'), points: Points });

const plainPoint = (point: z.output<typeof PointSchema>): JsonObject => Object.fromEntries(Object.entries(point).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])));

const Matrix = z
  .object({ x: z.array(z.string()), y: z.array(z.string()), values: z.array(z.array(z.number().nullable())) })
  .describe('Matriz de un heatmap: columnas x, filas y, y values[fila][columna] (null: sin dato).');
const MatrixAction = z.object({ action: z.literal('matrix').describe('Pone la matriz de un heatmap.'), matrix: Matrix });

const ChartEditArgsSchema = z.discriminatedUnion(
  'action',
  [ValueAction, ValuesAction, AddCategoryAction, AddSeriesAction, RemoveAction, RenameAction, KindAction, DataAction, PointsAction, MatrixAction],
  { error: () => commandsTexts().chart.badAction },
);

const chartEditShape = {
  action: z
    .enum(['value', 'values', 'add_category', 'add_series', 'remove', 'rename', 'kind', 'data', 'points', 'matrix'], {
      error: () => commandsTexts().chart.badAction,
    })
    .describe('Acción: value, values, add_category, add_series, remove, rename, kind, data, points o matrix.'),
  series: SeriesSelectorList.optional(),
  categories: CategorySelectorList.optional(),
  category: CategorySelector.optional(),
  value: z.number({ error: () => commandsTexts().schema.number }).optional(),
  values: numberList('Valores en orden de categorías; los faltantes se completan con 0.').optional(),
  at: z.number({ error: () => commandsTexts().schema.integer }).int({ error: () => commandsTexts().schema.integer }).min(0, { error: () => commandsTexts().schema.nonNegative }).optional(),
  name: z.string({ error: () => commandsTexts().schema.text }).optional(),
  kind: z.enum(CHART_KINDS, { error: () => commandsTexts().chart.badKind(CHART_KINDS.join(', ')) }).optional(),
  data: JsonObjectSchema.nullable().optional().describe(QUERY_HELP),
  points: Points.optional(),
  matrix: Matrix.optional(),
} satisfies z.ZodRawShape;

/** The values of a series with those of `changed` as they are wanted, and zeros up to the last of them. */
function withValuesAt(doc: JsonObject, s: number, wanted: readonly number[], changed: readonly number[]): Json[] {
  const own = objects(doc.series)[s]?.values;
  const values = Array.isArray(own) ? [...own] : [];
  while (values.length <= (changed.at(-1) ?? -1)) values.push(0);
  for (const c of changed) values[c] = wanted[c] ?? 0;
  return values;
}

function resolveSeries(doc: JsonObject, ref: Selector): number | Refusal {
  const list = objects(doc.series);
  const t = commandsTexts().chart;
  if (typeof ref === 'number') {
    if (ref < list.length) return ref;
    const range = list.length === 0 ? t.noSeries : t.range(list.length - 1);
    return { refused: `chart_edit: ${t.seriesOutOfRange(ref, range)}` };
  }
  const named = list.findIndex((s, i) => str(s.name) === ref || seriesName(doc, i) === ref);
  if (named >= 0) return named;
  if (/^\d+$/.test(ref) && Number(ref) < list.length) return Number(ref);
  const available = list.map((_, i) => `${seriesName(doc, i)} (${i})`).join(', ') || commandsTexts().common.noneFeminine;
  return { refused: `chart_edit: ${t.unknownSeries(ref, available)}` };
}

function resolveCategory(doc: JsonObject, ref: Selector): number | Refusal {
  const count = strings(doc.categories).length;
  const t = commandsTexts().chart;
  if (typeof ref === 'number') {
    if (ref < count) return ref;
    const range = count === 0 ? t.noCategories : t.range(count - 1);
    return { refused: `chart_edit: ${t.categoryOutOfRange(ref, range)}` };
  }
  for (let c = 0; c < count; c++) {
    if (categoryName(doc, c) === ref) return c;
  }
  if (/^\d+$/.test(ref) && Number(ref) < count) return Number(ref);
  const available = Array.from({ length: count }, (_, c) => `${categoryName(doc, c)} (${c})`).join(', ') || commandsTexts().common.noneFeminine;
  return { refused: `chart_edit: ${t.unknownCategory(ref, available)}` };
}

function selectorList(value: Selector | Selector[] | undefined): Selector[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function uniqueSorted(indexes: readonly number[]): number[] {
  return [...new Set(indexes)].sort((a, b) => a - b);
}

const numberAt = (list: Json | undefined, i: number): number => {
  const value = Array.isArray(list) ? list[i] : undefined;
  return typeof value === 'number' ? value : 0;
};

/** Categories and series out of the points or the matrix that the chart had. */
function tableOf(doc: JsonObject): Pick<JsonObject, string> {
  const matrix = isObject(doc.matrix) ? doc.matrix : undefined;
  if (matrix && Array.isArray(matrix.y) && Array.isArray(matrix.values)) {
    const values = matrix.values;
    return {
      categories: strings(matrix.x),
      series: strings(matrix.y).map((name, i) => ({ name, values: strings(matrix.x).map((_, c) => numberAt(values[i], c)) })),
    };
  }
  const list = objects(doc.points);
  if (list.length === 0) return {};
  return {
    categories: list.map((point, i) => str(point.label) || (typeof point.x === 'number' ? String(point.x) : String(i + 1))),
    series: [{ name: modelTexts().chart.series, values: list.map((point) => (typeof point.y === 'number' ? point.y : 0)) }],
  };
}

/** What a kind of chart reads: without it the file is not right. What the chart had in another form is carried over. */
function withValues(doc: JsonObject, kind: ChartKind): JsonObject {
  if (doc.data !== undefined) return doc;
  if (kind === 'scatter') {
    const first = objects(doc.series)[0];
    if (doc.points !== undefined || !first || !Array.isArray(first.values)) return doc;
    return { ...doc, points: first.values.map((y, i) => ({ x: i + 1, y })) };
  }
  if (kind === 'heatmap' && doc.matrix !== undefined) return doc;
  if (objects(doc.series).length > 0 && strings(doc.categories).length > 0) return doc;
  const { points: _points, matrix: _matrix, ...rest } = doc;
  const made = tableOf(doc);
  return made.series === undefined ? { ...doc, categories: doc.categories ?? [], series: doc.series ?? [] } : { ...rest, ...made };
}

const datasetsSeen = (doc: JsonObject, shared: CommandCtx['shared']): Record<string, Dataset> => definitionsSeen(doc, shared).datasets ?? {};

/** The query of a chart, made to fit a kind; as it was when its table is not there. */
function refit(data: Json | undefined, kind: ChartKind, was: ChartKind, datasets: Record<string, Dataset>): Json | undefined {
  const query = QuerySchema.safeParse(data);
  const set = query.success && Object.hasOwn(datasets, query.data.from) ? datasets[query.data.from] : undefined;
  return query.success && set ? plainQuery(fitQuery(kind, set, query.data.from, query.data, was)) : data;
}

const plainQuery = (data: DataQuery): JsonObject => Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

/** The chart with the values that it reads now from its dataset written in it. */
function unlinked(doc: JsonObject, { shared }: CommandCtx): JsonObject {
  const { data, ...rest } = doc;
  const kind = chartKind(doc);
  const query = QuerySchema.safeParse(data);
  const datasets = datasetsSeen(doc, shared);
  const set = query.success && Object.hasOwn(datasets, query.data.from) ? datasets[query.data.from] : undefined;
  if (!query.success || !set) return withValues(rest, kind);
  const written = (key: string, value: Json): JsonObject => ({ ...rest, [key]: value });
  if (kind === 'scatter') return written('points', points(set, query.data).map((point) => ({ ...point })));
  if (kind === 'heatmap') {
    const { xs, ys, values } = matrix(set, query.data);
    return written('matrix', { x: xs, y: ys, values });
  }
  const made = series(set, query.data);
  return { ...rest, categories: made.categories, series: made.series.map(({ name, values }) => ({ name, values })) };
}

function linked(doc: JsonObject, data: DataQuery): JsonObject {
  const { categories: _categories, series: _series, points: _points, matrix: _matrix, ...rest } = doc;
  return { ...rest, data: plainQuery(data) };
}

const WRITTEN_VALUES: readonly string[] = ['value', 'values', 'add_category', 'add_series', 'remove', 'rename', 'points', 'matrix'];

export const chartEditCommand = defineCommand({
  name: 'chart_edit',
  title: 'Editar gráfico',
  description:
    'Edita los datos, la estructura o el tipo de un gráfico (diagrama con type "chart") con una acción por paso: value cambia un valor de una serie y una categoría (por nombre exacto o índice, 0 = primero) con las reglas del editor (si la serie es más corta se completa con ceros y un valor igual no cambia nada); values reemplaza los valores de una serie completa en orden de categorías (los faltantes se completan con 0 y no se aceptan más valores que categorías); add_category inserta una categoría en la posición at (por defecto al final) con su nombre y pone 0 en cada serie; add_series agrega una serie al final con su nombre y values (los faltantes se completan con 0); remove elimina una o varias series y/o categorías por nombre o índice, borrando también la columna de cada serie, y nunca deja el gráfico sin series o sin categorías; rename cambia el nombre de una serie o de una categoría (indica series o category, no ambos); kind cambia el tipo de gráfico (bar, hbar, stacked, line, area, pie, donut, combo, scatter, radar, funnel, heatmap); data lo une a una tabla de datos, y null deja escritos los valores que se ven; points pone los puntos y deja el gráfico en scatter; matrix pone la matriz y lo deja en heatmap. No aplica a otros tipos de diagrama. Un solo paso deshacible.',
  args: ChartEditArgsSchema,
  toolShape: chartEditShape,
  scope: 'diagram',
  types: ['chart'],
  run(doc, args, ctx) {
    const t = commandsTexts().chart;
    if (doc.type !== 'chart') return refuse(`chart_edit: ${commandsTexts().common.notApplicable('chart')}`);
    if (doc.data !== undefined && WRITTEN_VALUES.includes(args.action)) return refuse(`chart_edit: ${t.fromData}`);
    switch (args.action) {
      case 'value': {
        const s = resolveSeries(doc, args.series);
        if (isRefusal(s)) return refuse(s.refused);
        const c = resolveCategory(doc, args.category);
        if (isRefusal(c)) return refuse(c.refused);
        const edit = editValue(doc, s, c, args.value);
        const path = `series.${s}.values.${c}`;
        const summary = t.setValue(seriesName(doc, s), categoryName(doc, c), args.value);
        return edited(doc, edit?.doc ?? doc, edit?.paths ?? [], summary, { kind: 'node', ids: [path] });
      }
      case 'values': {
        const s = resolveSeries(doc, args.series);
        if (isRefusal(s)) return refuse(s.refused);
        const count = strings(doc.categories).length;
        if (args.values.length > count) {
          return refuse(`chart_edit: ${t.tooManyValues(count, args.values.length)}`);
        }
        const now = valuesOf(doc, s);
        const wanted = Array.from({ length: count }, (_, c) => args.values[c] ?? 0);
        const changed = wanted.flatMap((value, c) => (now[c] === value ? [] : [c]));
        const next = changed.length === 0 ? doc : setAt(doc, `series.${s}.values`, withValuesAt(doc, s, wanted, changed));
        const touched = changed.map((c) => `series.${s}.values.${c}`);
        const summary = t.setValues(seriesName(doc, s));
        return edited(doc, next, touched, summary, { kind: 'node', ids: touched });
      }
      case 'add_category': {
        const count = strings(doc.categories).length;
        const at = args.at ?? count;
        if (at > count) return refuse(`chart_edit: ${t.categoryIndex(at, count)}`);
        const edit = insertColumn(doc, at, args.name);
        if (!edit) return refuse(`chart_edit: ${t.noCategoriesField}`);
        return edited(doc, edit.doc, edit.paths, t.addedCategory(args.name, at), {
          kind: 'node',
          ids: edit.paths,
        });
      }
      case 'add_series': {
        const count = strings(doc.categories).length;
        const values = args.values ?? [];
        if (values.length > count) {
          return refuse(`chart_edit: ${t.tooManyValues(count, values.length)}`);
        }
        const edit = insertSeries(doc, args.name, values);
        return edited(doc, edit.doc, edit.paths, t.addedSeries(args.name), { kind: 'node', ids: edit.paths });
      }
      case 'remove': {
        const seriesRefs = selectorList(args.series);
        const categoryRefs = selectorList(args.categories);
        if (seriesRefs.length === 0 && categoryRefs.length === 0) {
          return refuse(`chart_edit: ${t.removeNeeds}`);
        }
        const rows: number[] = [];
        for (const ref of seriesRefs) {
          const s = resolveSeries(doc, ref);
          if (isRefusal(s)) return refuse(s.refused);
          rows.push(s);
        }
        const cols: number[] = [];
        for (const ref of categoryRefs) {
          const c = resolveCategory(doc, ref);
          if (isRefusal(c)) return refuse(c.refused);
          cols.push(c);
        }
        const ss = uniqueSorted(rows);
        const cs = uniqueSorted(cols);
        const totalSeries = objects(doc.series).length;
        const totalCategories = strings(doc.categories).length;
        if ((ss.length > 0 && ss.length >= totalSeries) || (cs.length > 0 && cs.length >= totalCategories)) {
          return refuse(`chart_edit: ${t.keepOne}`);
        }
        const removed = [
          ...ss.map((s) => t.seriesName(seriesName(doc, s))),
          ...cs.map((c) => t.categoryName(categoryName(doc, c))),
        ];
        const next = removeChartParts(doc, ss, cs);
        if (next === doc) {
          return refuse(`chart_edit: ${t.keepOne}`);
        }
        const touched = [...ss.map((s) => `series.${s}`), ...cs.map((c) => `categories.${c}`)];
        return edited(doc, next, touched, t.removed(removed.join(', ')), { kind: 'none' });
      }
      case 'rename': {
        if ((args.series === undefined) === (args.category === undefined)) {
          return refuse(`chart_edit: ${t.renameNeeds}`);
        }
        if (args.series !== undefined) {
          const s = resolveSeries(doc, args.series);
          if (isRefusal(s)) return refuse(s.refused);
          const before = seriesName(doc, s);
          const path = `series.${s}`;
          const next = setAt(doc, `${path}.name`, args.name);
          return edited(doc, next, [path], t.renamedSeries(before, args.name), { kind: 'node', ids: [path] });
        }
        const category = args.category;
        if (category === undefined) return refuse(`chart_edit: ${t.renameNeeds}`);
        const c = resolveCategory(doc, category);
        if (isRefusal(c)) return refuse(c.refused);
        const before = categoryName(doc, c);
        const path = `categories.${c}`;
        const next = setAt(doc, path, args.name);
        return edited(doc, next, [path], t.renamedCategory(before, args.name), { kind: 'node', ids: [path] });
      }
      case 'kind': {
        const kind: ChartKind = args.kind;
        const changed = withValues({ ...doc, kind }, kind);
        const data = refit(doc.data, kind, chartKind(doc), datasetsSeen(doc, ctx.shared));
        const next: JsonObject = doc.kind === kind ? doc : data === undefined ? changed : { ...changed, data };
        return edited(doc, next, [], t.setKind(kind));
      }
      case 'data': {
        if (args.data === null) return doc.data === undefined ? refuse(`chart_edit: ${t.notLinked}`) : edited(doc, unlinked(doc, ctx), [], t.unlinked);
        const next = linked(doc, args.data);
        const wrong = newProblem(doc, next, ctx.shared);
        return wrong === undefined ? edited(doc, next, [], t.setData) : refuse(`chart_edit: ${wrong}`);
      }
      case 'points':
        return edited(doc, { ...doc, kind: 'scatter', points: args.points.map(plainPoint) }, args.points.map((_, i) => `points.${i}`), t.setPoints(args.points.length));
      case 'matrix': {
        const { x, y, values } = args.matrix;
        if (values.length !== y.length || values.some((row) => row.length !== x.length)) return refuse(`chart_edit: ${t.matrixSize(y.length, x.length)}`);
        return edited(doc, { ...doc, kind: 'heatmap', matrix: { x, y, values } }, [], t.setMatrix);
      }
    }
  },
});

const Coordinate = z.number({ error: () => commandsTexts().schema.number });
const ShapeArgs = {
  kind: z.enum(CHART_KINDS, { error: () => commandsTexts().chart.badKind(CHART_KINDS.join(', ')) }).optional().describe(`Tipo de gráfico: ${CHART_KINDS.join(', ')}.`),
  data: JsonObjectSchema.optional().describe(QUERY_HELP),
  title: z.string().optional().describe('Título del gráfico.'),
};
const ChartShapeArgsSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('insert'), ...ShapeArgs, x: Coordinate.optional(), y: Coordinate.optional() }),
    z.object({ action: z.literal('set'), id: z.string().min(1), ...ShapeArgs }),
  ],
  { error: () => commandsTexts().chart.badAction },
);
type ChartShapeArgs = z.infer<typeof ChartShapeArgsSchema>;

const SHAPE_SIZE = { w: 420, h: 260 };
const GAP = 60;

/** To the right of everything that is drawn. */
function freeSpot(boxes: CommandCtx['boxes']): Point {
  const all = Object.values(boxes);
  if (all.length === 0) return { x: 40, y: 40 };
  return { x: Math.round(Math.max(...all.map((box) => box.x + box.w)) + GAP), y: Math.round(Math.min(...all.map((box) => box.y))) };
}

function insertShape(doc: JsonObject, args: Extract<ChartShapeArgs, { action: 'insert' }>, ctx: CommandCtx): CommandResult {
  const t = modelTexts();
  const seen = datasetsSeen(doc, ctx.shared);
  const asked = typeof args.data?.from === 'string' ? args.data.from : undefined;
  const from = asked ?? Object.keys(seen)[0] ?? t.sample.name;
  const made = Object.hasOwn(seen, from) ? undefined : asked === undefined ? sampleDataset() : undefined;
  const set = Object.hasOwn(seen, from) ? seen[from] : made;
  if (!set) return refuse(`chart_shape: ${t.chartShape.noDataset(from)}`);
  const kind = args.kind ?? 'bar';
  const data = args.data ? { from, ...args.data } : plainQuery(fitQuery(kind, set, from));
  const unread = queryRuleProblems(data)[0];
  if (unread) return refuse(`chart_shape: ${unread.message}`);
  const own = isObject(doc.datasets) ? doc.datasets : {};
  const base: JsonObject = made ? { ...doc, datasets: Object.fromEntries([...Object.entries(own), [from, made]]) } : doc;
  const at = { x: args.x ?? freeSpot(ctx.boxes).x, y: args.y ?? freeSpot(ctx.boxes).y };
  const added = addShape(base, { kind: 'chart', from: at, to: { x: at.x + SHAPE_SIZE.w, y: at.y + SHAPE_SIZE.h }, text: args.title ?? t.chartShape.title, fields: { chart: kind, data } });
  const wrong = newProblem(doc, added.doc, ctx.shared);
  return wrong === undefined ? edited(doc, added.doc, [added.id], t.chartShape.inserted, { kind: 'shape', ids: [added.id] }) : refuse(`chart_shape: ${wrong}`);
}

function setShape(doc: JsonObject, args: Extract<ChartShapeArgs, { action: 'set' }>, ctx: CommandCtx): CommandResult {
  const t = modelTexts().chartShape;
  const shape = findShape(doc, args.id);
  if (shape?.kind !== 'chart') return refuse(`chart_shape: ${t.noShape(args.id)}`);
  const was = CHART_KINDS.find((k) => k === shape.chart) ?? 'bar';
  const kind = args.kind ?? was;
  const from = isObject(shape.data) ? shape.data.from : undefined;
  const data = args.data ? { ...(from === undefined ? {} : { from }), ...args.data } : refit(shape.data, kind, was, datasetsSeen(doc, ctx.shared));
  const unread = args.data && queryRuleProblems(data)[0];
  if (unread) return refuse(`chart_shape: ${unread.message}`);
  const next = patchShape(doc, args.id, { chart: kind, ...(data === undefined ? {} : { data }), ...(args.title === undefined ? {} : { text: args.title }) });
  const wrong = newProblem(doc, next, ctx.shared);
  return wrong === undefined ? edited(doc, next, [args.id], t.changed) : refuse(`chart_shape: ${wrong}`);
}

const chartShapeCommand = defineCommand({
  name: 'chart_shape',
  title: 'Gráfico junto al diagrama',
  description:
    'Pone o cambia un gráfico como forma libre junto a cualquier diagrama. insert {kind?, data?, title?, x?, y?}: lee la primera tabla del archivo (o data.from) y, si el archivo no tiene ninguna, crea una de prueba; sin x e y queda a la derecha del dibujo. set {id, kind?, data?, title?}: cambia el tipo (la consulta se ajusta a lo que ese tipo pide) o la consulta. Un solo paso deshacible.',
  args: ChartShapeArgsSchema,
  toolShape: {
    action: z.enum(['insert', 'set']).describe('insert o set.'),
    id: z.string().optional().describe('Id de la forma (set).'),
    ...ShapeArgs,
    x: Coordinate.optional(),
    y: Coordinate.optional(),
  },
  scope: 'diagram',
  run: (doc, args, ctx) => (args.action === 'insert' ? insertShape(doc, args, ctx) : setShape(doc, args, ctx)),
});

export const CHART_COMMANDS: readonly Command[] = [chartEditCommand, chartShapeCommand];
