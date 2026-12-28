import type { JsonObject } from 'oak-format/engine/model/model.js';
import { CHART_KINDS } from 'oak-format/engine/model/parts/chart.js';
import { QuerySchema } from 'oak-format/engine/specs/data.js';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { runUi } from '../../../commands/run';
import { TextInput } from '../../ui/TextInput';
import { ChartKindGrid } from './ChartKindGrid';
import { Labeled, QueryFields } from './QueryFields';
import { useDatasets } from './useDatasets';

/** The kind, title and query of a chart that is a free shape. */
export function ChartShapeSection({ shape }: { shape: JsonObject }) {
  const t = shellTexts().chartPanel;
  const datasets = useDatasets();
  const id = String(shape.id);
  const kind = CHART_KINDS.find((k) => k === shape.chart) ?? 'bar';
  const query = QuerySchema.safeParse(shape.data);
  const set = (change: JsonObject): void => void runUi('chart_shape', { action: 'set', id, ...change }, { mode: 'coalesce', keepSelection: true });
  return (
    <section aria-label={t.heading} className="flex flex-col gap-2.5 px-3.5 pt-3">
      <h3 className="text-[10px] font-bold tracking-[.1em] text-muted uppercase">{t.heading}</h3>
      <Labeled label={t.title}>{(inputId) => <TextInput id={inputId} value={typeof shape.text === 'string' ? shape.text : ''} onCommit={(title) => set({ title })} />}</Labeled>
      <ChartKindGrid value={kind} onPick={(next) => set({ kind: next })} />
      {query.success && <QueryFields kind={kind} query={query.data} datasets={datasets} onChange={(data) => set({ data })} />}
    </section>
  );
}
