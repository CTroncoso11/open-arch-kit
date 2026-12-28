import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { axisKind, matrixQuery } from 'oak-format/engine/model/data/query.js';
import { columnAt } from 'oak-format/engine/model/data/rows.js';
import type { DataQuery, Dataset } from 'oak-format/engine/model/data/types.js';
import type { ChartKind } from 'oak-format/engine/model/parts/chart.js';

/** What the editor offers to each kind of chart; `measure` is count, sum or average. */
export type QueryControl = 'by' | 'measure' | 'split' | 'x' | 'y' | 'color' | 'size' | 'sort' | 'top';

const BARS: readonly QueryControl[] = ['by', 'measure', 'split', 'sort', 'top'];
const AXIS: readonly QueryControl[] = ['by', 'measure', 'split'];
const ROUND: readonly QueryControl[] = ['by', 'measure', 'sort', 'top'];

export const CHART_CONTROLS: Readonly<Record<ChartKind, readonly QueryControl[]>> = {
  bar: BARS,
  hbar: BARS,
  stacked: BARS,
  line: AXIS,
  area: AXIS,
  pie: ROUND,
  donut: ROUND,
  combo: ['by', 'measure'],
  scatter: ['x', 'y', 'color', 'size'],
  radar: AXIS,
  funnel: ['by', 'measure', 'sort'],
  heatmap: ['x', 'y', 'measure'],
};

const CONTROL_KEYS: Readonly<Record<QueryControl, readonly (keyof DataQuery)[]>> = {
  by: ['by'],
  measure: ['sum', 'avg', 'count'],
  split: ['split'],
  x: ['x'],
  y: ['y'],
  color: ['color'],
  size: ['size'],
  sort: ['sort'],
  top: ['top'],
};

const columnsOfType = (set: Dataset, type: 'number' | 'text'): string[] => set.columns.slice(1).filter((c) => (type === 'number') === (c.type === 'number')).map((c) => c.name);

const keyColumn = (set: Dataset): string => set.columns[0]?.name ?? '';
const numberColumns = (set: Dataset): string[] => columnsOfType(set, 'number');

/** A column that groups rows well: a text one that repeats, else any that is not the key. */
function groupColumn(set: Dataset, not: readonly (string | undefined)[] = []): string {
  const free = set.columns.slice(1).filter((c) => !not.includes(c.name));
  return (free.find((c) => c.type !== 'number') ?? free[0])?.name ?? keyColumn(set);
}

const orderedColumn = (set: Dataset): string | undefined => set.columns.find((_, i) => i > 0 && axisKind(set, i) !== 'text')?.name;

const has = (set: Dataset, name: string | undefined): name is string => name !== undefined && set.columns.some((c) => c.name === name);
const isNumber = (set: Dataset, name: string | undefined): name is string => name !== undefined && set.columns.some((c) => c.name === name && c.type === 'number');

function hasRepeats(set: Dataset, name: string): boolean {
  const at = columnAt(set, name);
  return new Set(set.rows.map((row) => row[at])).size < set.rows.length;
}

/** The same question with the names of a bar chart: a category, a measure and a split. */
function asCategories(kind: ChartKind, set: Dataset, was: ChartKind, query: DataQuery): DataQuery {
  if (was === 'heatmap') {
    const { x, y, ...rest } = matrixQuery(query);
    return { ...rest, ...(x !== undefined && { by: x }), ...(y !== undefined && { split: y }) };
  }
  if (was !== 'scatter') return query;
  const { x, y, color, size: _size, ...rest } = query;
  const isAxis = has(set, x) && (kind === 'line' || kind === 'area' || hasRepeats(set, x));
  const by = has(set, color) ? color : isAxis ? x : rest.by;
  const measured = rest.avg !== undefined || rest.count === true;
  return { ...rest, ...(by !== undefined && { by }), ...(!measured && isNumber(set, y) && { sum: y }) };
}

/** The question of a bar chart with the names of the kind that has axes. */
function asAxes(kind: ChartKind, set: Dataset, query: DataQuery): DataQuery {
  if (kind === 'heatmap') return matrixQuery(query);
  if (kind !== 'scatter') return query;
  const { by, sum, avg } = query;
  const y = sum ?? avg;
  return {
    ...query,
    ...(isNumber(set, y) && { y }),
    ...(isNumber(set, by) && by !== y && { x: by }),
    ...(has(set, by) && !isNumber(set, by) && by !== keyColumn(set) && { color: by }),
  };
}

/** The query for a kind: what it takes of `before`, that was for the kind `was`, with the columns that it needs and does not have yet. */
export function fitQuery(kind: ChartKind, set: Dataset, from: string, before?: DataQuery, was: ChartKind = kind): DataQuery {
  const previous = before === undefined ? undefined : was === kind ? (kind === 'heatmap' ? matrixQuery(before) : before) : asAxes(kind, set, asCategories(kind, set, was, before));
  const controls = CHART_CONTROLS[kind];
  const kept = new Set<string>(['from', 'max', ...(kind === 'funnel' ? ['steps'] : []), ...(kind === 'scatter' ? ['avg', 'count'] : []), ...controls.flatMap((control) => CONTROL_KEYS[control])]);
  const taken = Object.fromEntries(Object.entries(previous ?? {}).filter(([key, value]) => value !== undefined && kept.has(key))) as Partial<DataQuery>;
  const query: DataQuery = { ...taken, from };
  const numbers = numberColumns(set);
  if (previous === undefined && controls.includes('measure') && numbers[0] !== undefined) query.sum = numbers[0];
  if (controls.includes('by') && !has(set, query.by)) {
    const axis = kind === 'line' || kind === 'area' ? orderedColumn(set) : undefined;
    query.by = axis ?? groupColumn(set, [query.split]);
  }
  if (query.split !== undefined && (!has(set, query.split) || query.split === query.by)) delete query.split;
  if (kind === 'stacked' && query.split === undefined) {
    const other = columnsOfType(set, 'text').find((name) => name !== query.by);
    if (other !== undefined) query.split = other;
  }
  if (kind === 'scatter') {
    if (!isNumber(set, query.x)) query.x = numbers.find((name) => name !== query.y) ?? numbers[0] ?? keyColumn(set);
    if (!isNumber(set, query.y)) query.y = numbers.find((name) => name !== query.x) ?? query.x;
    if (!has(set, query.color)) delete query.color;
    if (!isNumber(set, query.size)) delete query.size;
  }
  if (kind === 'heatmap') {
    if (!has(set, query.x)) query.x = groupColumn(set);
    if (!has(set, query.y) || query.y === query.x) query.y = groupColumn(set, [query.x]);
    const isMeasured = query.count === true || [query.sum, query.avg].some((name) => isNumber(set, name));
    if (!isMeasured) Object.assign(query, numbers[0] === undefined ? { count: true } : { sum: numbers[0] });
  }
  if (query.sum !== undefined && !isNumber(set, query.sum)) delete query.sum;
  if (query.avg !== undefined && !isNumber(set, query.avg)) delete query.avg;
  return query;
}

/** Orders to draw from when a file has no table yet. */
export function sampleDataset(): Dataset {
  const t = modelTexts().sample;
  const [north, south] = t.cities;
  const [one, two, three] = t.products;
  return {
    title: t.title,
    columns: [
      { name: 'id', type: 'number' },
      { name: t.product, type: 'text' },
      { name: t.city, type: 'text' },
      { name: t.total, type: 'number' },
      { name: t.units, type: 'number' },
    ],
    rows: [
      [1, one, north, 45, 1],
      [2, two, south, 25, 2],
      [3, three, north, 60, 3],
      [4, one, south, 90, 2],
      [5, two, north, 30, 1],
      [6, one, north, 45, 1],
    ],
  };
}
