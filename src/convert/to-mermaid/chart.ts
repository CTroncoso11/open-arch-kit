import type { ChartSpec } from 'oak-format/engine/types.js';
import type { Losses } from '../shared.js';
import { baseLosses, indent, statusLoss, str, joinLines } from './common.js';
import { convertEn } from '../../i18n/en/convert.js';
import { convertEs } from '../../i18n/es/convert.js';
import { convertTexts } from '../../i18n/convert.js';
import { resolveChart } from 'oak-format/engine/render/chart-data.js';

const num = (n: number): string => String(n);

/** The name a lone series gets on its own, in either language: dropping it loses nothing. */
const isDefaultSeriesName = (name: string): boolean => [convertEs, convertEn].some((texts) => texts.chart.series(1) === name);

function pie(spec: ChartSpec, losses: Losses): string {
  if (spec.kind === 'donut') losses.add(convertTexts().toChart.donut);
  if (spec.series.length > 1) losses.add(convertTexts().toChart.pieSeries);
  const series = spec.series[0];
  statusLoss(series?.status, losses);
  const header = ['pie', ...(spec.showValues ? ['showData'] : []), ...(spec.title !== undefined ? [`title ${spec.title.replace(/\r?\n/g, ' ')}`] : [])];
  const out = [header.join(' ')];
  spec.categories.forEach((cat, i) => {
    const value = series?.values[i];
    if (value !== undefined) out.push(`${indent(1)}${str(cat)} : ${num(value)}`);
  });
  return joinLines(out);
}

function xy(spec: ChartSpec, losses: Losses): string {
  if (spec.kind === 'stacked') losses.add(convertTexts().toChart.stacked);
  if (spec.kind === 'area') losses.add(convertTexts().toChart.area);
  if (spec.series.length > 1 || spec.series.some((s) => !isDefaultSeriesName(s.name))) losses.add(convertTexts().toChart.seriesNames);
  const out = [spec.kind === 'hbar' ? 'xychart-beta horizontal' : 'xychart-beta'];
  if (spec.title !== undefined) out.push(`${indent(1)}title ${str(spec.title)}`);
  out.push(`${indent(1)}x-axis [${spec.categories.map(str).join(', ')}]`);
  const hasRange = spec.yMin !== undefined && spec.yMax !== undefined;
  if (!hasRange && (spec.yMin !== undefined || spec.yMax !== undefined)) losses.add(convertTexts().toChart.yRange);
  const yParts = [...(spec.unit !== undefined ? [str(spec.unit)] : []), ...(hasRange ? [`${num(spec.yMin ?? 0)} --> ${num(spec.yMax ?? 0)}`] : [])];
  if (yParts.length > 0) out.push(`${indent(1)}y-axis ${yParts.join(' ')}`);
  const mark = spec.kind === 'line' || spec.kind === 'area' ? 'line' : 'bar';
  for (const s of spec.series) {
    statusLoss(s.status, losses);
    out.push(`${indent(1)}${mark} [${s.values.map(num).join(', ')}]`);
  }
  return joinLines(out);
}

const NOT_IN_MERMAID: ReadonlySet<ChartSpec['kind']> = new Set(['combo', 'scatter', 'radar', 'funnel', 'heatmap']);

export function chartToMermaid(spec: ChartSpec, losses: Losses): string {
  baseLosses(spec, losses, false);
  const texts = convertTexts().toChart;
  if (NOT_IN_MERMAID.has(spec.kind)) {
    losses.add(texts.kind(spec.kind));
    return '';
  }
  const drawn = spec.data ? resolveChart(spec, spec.datasets).spec : spec;
  if (spec.data && drawn.series.length === 0) {
    losses.add(texts.noData);
    return '';
  }
  if (spec.data) losses.add(texts.data);
  return spec.kind === 'pie' || spec.kind === 'donut' ? pie(drawn, losses) : xy(drawn, losses);
}
