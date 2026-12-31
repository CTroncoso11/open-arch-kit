import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { patchAt } from 'oak-format/engine/model/path.js';
import { chartKind, type ChartKind } from 'oak-format/engine/model/parts/chart.js';
import { fitQuery, sampleDataset } from '../../../../../src/model/parts/chart-query.ts';
import { QuerySchema } from 'oak-format/engine/specs/data.js';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { runUi, runUiAll } from '../../../commands/run';
import { Segmented } from '../../ui/Segmented';
import { applyEdit } from '../edit';
import { FieldControl } from '../FieldControl';
import { HEADING, LANG, LEGEND, type FieldDef } from '../fields';
import { Section } from '../InspectorParts';
import { ChartKindGrid } from './ChartKindGrid';
import { ChartTable } from './ChartTable';
import { MatrixGrid, PointList } from './HandData';
import { QueryFields } from './QueryFields';
import { useDatasets } from './useDatasets';
import type { PartExtraProps } from './types';

const texts = inspectorTexts().chart;

const SETTINGS: readonly FieldDef[] = [
  ...HEADING,
  { k: 'unit', label: texts.unit, t: 'text', half: true },
  { k: 'showValues', label: texts.showValues, t: 'check-on', half: true },
  { k: 'yMin', label: texts.yMin, t: 'num', half: true, placeholder: 'auto' },
  { k: 'yMax', label: texts.yMax, t: 'num', half: true, placeholder: 'auto' },
  LANG,
  LEGEND,
];

function Source({ doc, kind }: { doc: JsonObject; kind: ChartKind }) {
  const t = shellTexts().chartPanel;
  const datasets = useDatasets();
  const linked = doc.data !== undefined;

  const pick = (source: string): void => {
    if ((source === 'table') === linked) return;
    if (source === 'hand') {
      runUi('chart_edit', { action: 'data', data: null });
      return;
    }
    const name = Object.keys(datasets)[0];
    const from = name ?? modelTexts().sample.name;
    const set = (name === undefined ? undefined : datasets[name]) ?? sampleDataset();
    const link = { name: 'chart_edit', args: { action: 'data', data: fitQuery(kind, set, from) } };
    const create = { name: 'dataset_edit', args: { action: 'create', name: from, title: set.title, columns: set.columns, rows: set.rows } };
    runUiAll(name === undefined ? [create, link] : [link]);
  };

  return (
    <Segmented
      label={t.source}
      value={linked ? 'table' : 'hand'}
      options={[
        { value: 'hand', label: t.byHand },
        { value: 'table', label: t.fromTable },
      ]}
      onChange={pick}
    />
  );
}

function Data({ doc, path, kind }: PartExtraProps & { kind: ChartKind }) {
  const datasets = useDatasets();
  const query = QuerySchema.safeParse(doc.data);
  if (query.success) {
    return <QueryFields kind={kind} query={query.data} datasets={datasets} onChange={(data) => runUi('chart_edit', { action: 'data', data }, { mode: 'coalesce', keepSelection: true })} />;
  }
  if (kind === 'scatter') return <PointList doc={doc} path={path} />;
  return null;
}

/** The whole editor of a chart: its kind, where its numbers come from, and the rest. */
export function ChartPanel({ doc, path }: PartExtraProps) {
  const t = shellTexts().chartPanel;
  const kind = chartKind(doc);
  const matrix = doc.data === undefined && kind === 'heatmap' && doc.matrix !== undefined;
  const table = doc.data === undefined && kind !== 'scatter' && !matrix;
  const set = (key: string, value: Json | undefined, typing: boolean): void => {
    applyEdit((d) => patchAt(d, '', { [key]: value }), typing);
  };
  return (
    <>
      {path === '' && (
        <div className="px-3.5">
          <ChartKindGrid value={kind} onPick={(next) => runUi('chart_edit', { action: 'kind', kind: next }, { keepSelection: true })} />
        </div>
      )}
      <div className="flex flex-col gap-2.5 px-3.5 pt-3">
        {path === '' && <Source doc={doc} kind={kind} />}
        <Data doc={doc} path={path} kind={kind} />
        {matrix && <MatrixGrid doc={doc} />}
      </div>
      {table && <ChartTable doc={doc} path={path} />}
      {path === '' && (
        <Section id="chartSettings" title={t.settings}>
          <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
            {SETTINGS.map((def) => (
              <FieldControl key={def.k} def={def} obj={doc} vocab={undefined} refs={[]} set={set} rename={() => undefined} />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
