import type { ChartKind } from 'oak-format/engine/types.js';
import { type ChartInput, type Losses, unquote } from '../shared.js';
import { baseFields, decodeText, type MermaidSource, oneLine } from './text.js';
import { convertTexts } from '../../i18n/convert.js';

type SeriesInput = NonNullable<ChartInput['series']>[number];

const label = (s: string): string => oneLine(decodeText(unquote(s)));

export function importPie(src: MermaidSource, losses: Losses): ChartInput {
  let args = src.headerArgs;
  const showData = /\bshowData\b/.test(args);
  args = args.replace(/\bshowData\b/, '').trim();
  let title = /^title\s+(.+)$/.exec(args)?.[1]?.trim() ?? src.title;
  const categories: string[] = [];
  const values: number[] = [];
  for (const { text } of src.lines) {
    const line = text.trim();
    if (!line) continue;
    const t = /^title\s+(.+)$/.exec(line);
    if (t) {
      title = t[1]?.trim();
      continue;
    }
    if (line === 'showData') continue;
    const slice = /^("[^"]*"|'[^']*'|[^:]+?)\s*:\s*(-?\d+(?:\.\d+)?)\s*$/.exec(line);
    if (!slice) {
      losses.skipped(line);
      continue;
    }
    categories.push(label(slice[1] ?? ''));
    values.push(Number(slice[2]));
  }
  if (categories.length === 0) throw new Error(convertTexts().chart.noPieData);
  const spec: ChartInput = { type: 'chart', ...baseFields(src), kind: 'pie', categories, series: [{ name: title ?? convertTexts().chart.values, values }] };
  if (title) spec.title = title;
  if (!showData) spec.showValues = false;
  return spec;
}

const RANGE = String.raw`(?:(-?[\d.]{1,40})\s*-->\s*(-?[\d.]{1,40}))?$`;
const X_AXIS = new RegExp(String.raw`^(?:("[^"]*"|[^[\d"-][^[]*?)\s*)?(\[.*\])?\s*${RANGE}`);
const Y_AXIS = new RegExp(String.raw`^(?:("[^"]*"|[^\d"-][^\d]*?)\s*)?${RANGE}`);

/** Items of a `[a, "b, c", 3]` list. */
function list(s: string): string[] {
  const inner = s.trim().replace(/^\[|\]$/g, '');
  const out: string[] = [];
  for (const m of inner.matchAll(/\s*("([^"]*)"|[^,]+)\s*(?:,|$)/g)) {
    const v = m[2] ?? m[1]?.trim();
    if (v !== undefined && v !== '') out.push(v);
  }
  return out;
}

export function importXyChart(src: MermaidSource, losses: Losses): ChartInput {
  const horizontal = /\bhorizontal\b/.test(src.headerArgs);
  let title = src.title;
  let categories: string[] | undefined;
  let unit: string | undefined;
  let yMin: number | undefined;
  let yMax: number | undefined;
  const series: (SeriesInput & { mark: 'bar' | 'line' })[] = [];

  for (const { text } of src.lines) {
    const line = text.trim();
    if (!line) continue;
    const kw = /^(title|x-axis|y-axis|bar|line)\b\s*(.*)$/.exec(line);
    if (!kw) {
      losses.skipped(line);
      continue;
    }
    const rest = kw[2]?.trim() ?? '';
    switch (kw[1]) {
      case 'title':
        title = label(rest);
        break;
      case 'x-axis': {
        const m = X_AXIS.exec(rest);
        if (m?.[1]) losses.add(convertTexts().chart.xTitle);
        if (m?.[2]) categories = list(m[2]).map((c) => label(c));
        else if (m?.[3]) losses.add(convertTexts().chart.numericX);
        break;
      }
      case 'y-axis': {
        const m = Y_AXIS.exec(rest);
        if (m?.[1]) unit = label(m[1]);
        if (m?.[2] !== undefined) yMin = Number(m[2]);
        if (m?.[3] !== undefined) yMax = Number(m[3]);
        break;
      }
      case 'bar':
      case 'line': {
        const m = /^(?:("[^"]*")\s*)?(\[.*\])$/.exec(rest);
        if (!m) {
          losses.add(convertTexts().chart.unknownSeries(line));
          break;
        }
        const values = list(m[2] ?? '').map(Number).filter((n) => Number.isFinite(n));
        series.push({ name: m[1] ? label(m[1]) : convertTexts().chart.series(series.length + 1), values, mark: kw[1] });
        break;
      }
    }
  }
  if (series.length === 0) throw new Error(convertTexts().chart.noSeries);
  const n = Math.max(...series.map((s) => s.values.length));
  const cats = categories && categories.length > 0 ? categories : Array.from({ length: n }, (_, i) => String(i + 1));
  const bars = series.filter((s) => s.mark === 'bar').length;
  let kind: ChartKind = bars === 0 ? 'line' : horizontal ? 'hbar' : 'bar';
  if (bars > 0 && bars < series.length) losses.add(convertTexts().chart.mixedSeries);
  if (bars === 0 && horizontal) {
    losses.add(convertTexts().chart.horizontalLines);
    kind = 'line';
  }
  const spec: ChartInput = {
    type: 'chart',
    ...baseFields(src),
    kind,
    categories: cats,
    series: series.map(({ mark: _mark, ...s }) => s),
  };
  if (title) spec.title = title;
  if (unit) spec.unit = unit;
  if (yMin !== undefined) spec.yMin = yMin;
  if (yMax !== undefined) spec.yMax = yMax;
  return spec;
}
