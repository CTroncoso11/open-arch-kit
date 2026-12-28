import { STATUS, type FieldDef } from '../fields';
import { ChartPanel } from './ChartPanel';
import type { PartViews } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

const HINT = texts.chart.hint;
const NAME: readonly FieldDef[] = [{ k: 'name', label: texts.chart.name, t: 'text' }, STATUS];

export const chartViews: PartViews = {
  root: { tag: texts.chart.rootTag, fields: [], extra: ChartPanel, hint: HINT },
  series: { tag: texts.chart.seriesTag, fields: NAME, extra: ChartPanel, hint: HINT },
  value: { tag: texts.chart.valueTag, fields: [], extra: ChartPanel, hint: HINT },
  category: { tag: texts.chart.categoryTag, fields: [], extra: ChartPanel, hint: HINT },
  point: { tag: texts.chart.valueTag, fields: [], extra: ChartPanel, hint: HINT, duplicable: false },
};
