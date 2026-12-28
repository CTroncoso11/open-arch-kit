import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { objects, str, strings } from 'oak-format/engine/model/parts/common.js';
import { sampleDataset } from '../../../../../src/model/parts/chart-query.ts';
import type { DataQuery, Dataset } from 'oak-format/engine/model/data/types.js';
import { QuerySchema } from 'oak-format/engine/specs/data.js';
import { freshNodeTitle, sankeyNodeAt, sankeyNodes } from 'oak-format/engine/model/parts/sankey.js';
import { sankeyTexts } from 'oak-format/engine/i18n/sankey.js';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';
import { modelTexts } from 'oak-format/engine/i18n/model.js';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { runUi, runUiAll } from '../../../commands/run';
import { Button } from '../../ui/Button';
import { CAPTION } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { Segmented } from '../../ui/Segmented';
import { Select } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';
import { Glyph } from '../../ui/Glyph';
import { FieldControl } from '../FieldControl';
import type { FieldDef } from '../fields';
import { parseNumber } from './ChartTable';
import { DELETE } from './HandData';
import { columnOptions, Labeled, MeasureSelect } from './QueryFields';
import type { PartExtraProps } from './types';
import { useDatasets } from './useDatasets';
import { useShownRow } from './useShownRow';

const edit = (args: JsonObject, typing = false): void => void runUi('sankey_edit', args, { mode: typing ? 'coalesce' : 'push', keepSelection: true });

const COLOR: FieldDef = { k: 'color', label: inspectorTexts().common.color, t: 'paint', swatches: 'named', none: sankeyTexts().panel.ownColor };
const HEADING = 'pt-3 pb-1 text-[10px] font-bold tracking-[.1em] text-muted uppercase';

function ByHand({ doc, path }: PartExtraProps) {
  const t = sankeyTexts().panel;
  const nodes = sankeyNodes(doc);
  const links = objects(doc.links);
  const options = nodes.map((n) => ({ value: n.id, label: n.title }));
  const freshName = (): string => freshNodeTitle(doc);
  const shown = sankeyNodeAt(doc, path)?.id;
  /* A new link goes from the last end to a new node: it cannot close a loop. */
  const addLink = (): void => {
    const last = links.at(-1);
    const from = last ? str(last.to) : (nodes[0]?.id ?? freshName());
    const unused = nodes.find((n) => n.id !== from && !links.some((l) => l.from === n.id || l.to === n.id));
    edit({ action: 'add_link', from, to: unused?.id ?? freshName(), value: 10 });
  };
  return (
    <>
      <h3 className={HEADING}>{t.nodes}</h3>
      <ul className="flex flex-col gap-1">
        {nodes.map((node, i) => (
          <li key={node.id} data-on={node.id === shown || undefined} className="flex items-center gap-1 rounded data-on:bg-brand/15">
            <TextInput aria-label={t.name(i + 1)} mode="blur" value={node.title} onCommit={(title) => edit({ action: 'set_node', id: node.id, title })} />
            <IconButton label={t.removeNode(node.title)} variant="ghost" className={DELETE} onClick={() => edit({ action: 'delete_node', id: node.id })}>
              <Glyph name="remove" className="size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
      <Button className="mt-1 w-full" onClick={() => edit({ action: 'add_node', title: freshName() })}>
        <Glyph name="add" className="size-4" />
        {t.addNode}
      </Button>
      <h3 className={HEADING}>{t.links}</h3>
      <ul className="flex flex-col gap-2">
        {links.map((link, i) => (
          <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-1 rounded border border-line p-1">
            <Select label={t.from(i + 1)} value={str(link.from)} options={options} onChange={(from) => edit({ action: 'set_link', index: i, from })} />
            <IconButton label={t.removeLink(i + 1)} variant="ghost" className={DELETE} onClick={() => edit({ action: 'delete_link', index: i })}>
              <Glyph name="remove" className="size-4" />
            </IconButton>
            <Select label={t.to(i + 1)} value={str(link.to)} options={options} onChange={(to) => edit({ action: 'set_link', index: i, to })} />
            <Glyph name="down" className="size-3.5 justify-self-center text-muted" />
            <TextInput
              aria-label={t.value(i + 1)}
              inputMode="decimal"
              mode="blur"
              value={String(link.value ?? '')}
              onCommit={(text) => {
                const value = parseNumber(text);
                if (value !== undefined) edit({ action: 'set_link', index: i, value });
              }}
              className="text-right tabular-nums"
            />
          </li>
        ))}
      </ul>
      {nodes.length < 1 && <p className="py-1 text-xs text-muted">{t.needTwo}</p>}
      <Button className="mt-1 w-full" onClick={addLink}>
        <Glyph name="add" className="size-4" />
        {t.addLink}
      </Button>
    </>
  );
}

function FromTable({ query, datasets }: { query: DataQuery; datasets: Record<string, Dataset> }) {
  const t = sankeyTexts().panel;
  const set = Object.hasOwn(datasets, query.from) ? datasets[query.from] : undefined;
  const save = (next: DataQuery): void => edit({ action: 'data', data: { ...next } }, true);
  const tables = Object.keys(datasets).map((name) => ({ value: name, label: datasets[name]?.title ?? name }));
  const steps = strings(query.steps);
  const words = { count: t.count, sum: t.sum, avg: shellTexts().chartPanel.avg };
  const unused = set?.columns.slice(1).find((c) => !steps.includes(c.name))?.name;
  return (
    <div className="flex flex-col gap-2.5 pt-3">
      <Labeled label={t.table}>{(id) => <Select id={id} value={query.from} options={tables} onChange={(from) => datasets[from] && save(tableQuery(from, datasets[from]))} />}</Labeled>
      {set && (
        <>
          <div className="flex flex-col gap-1">
            <span className={CAPTION}>{t.steps}</span>
            {steps.map((step, i) => (
              <div key={i} className="flex items-center gap-1">
                <Select label={t.step(i + 1)} value={step} options={columnOptions(set)} onChange={(name) => save({ ...query, steps: steps.map((s, k) => (k === i ? name : s)) })} />
                <IconButton label={t.removeStep(i + 1)} variant="ghost" className={DELETE} disabled={steps.length <= 2} onClick={() => save({ ...query, steps: steps.filter((_, k) => k !== i) })}>
                  <Glyph name="remove" className="size-4" />
                </IconButton>
              </div>
            ))}
            {unused !== undefined && (
              <Button onClick={() => save({ ...query, steps: [...steps, unused] })}>
                <Glyph name="add" className="size-4" />
                {t.addStep}
              </Button>
            )}
          </div>
          <MeasureSelect set={set} query={query} words={words} label={t.measure} onChange={save} />
          <Labeled label={t.color}>
            {(id) => (
              <Select
                id={id}
                value={query.color ?? ''}
                blank={t.noColor}
                options={steps.map((s) => ({ value: s, label: s }))}
                onChange={(color) => {
                  const { color: _color, ...rest } = query;
                  save(color === '' ? rest : { ...rest, color });
                }}
              />
            )}
          </Labeled>
        </>
      )}
    </div>
  );
}

/** The first columns that group rows, as the steps of a flow. */
function tableQuery(from: string, set: Dataset): DataQuery {
  const names = set.columns.slice(1);
  const text = names.filter((c) => c.type !== 'number').map((c) => c.name);
  const steps = [...text, ...names.map((c) => c.name).filter((name) => !text.includes(name))].slice(0, 2);
  const number = names.find((c) => c.type === 'number' && !steps.includes(c.name))?.name;
  return { from, steps, ...(number === undefined ? { count: true } : { sum: number }) };
}

/** The colour of the selected node; one that only links name is written then, and stays selected. */
function NodeColor({ doc, path }: PartExtraProps) {
  const node = sankeyNodeAt(doc, path);
  if (!node) return null;
  const set = (_key: string, color: Json | undefined, typing: boolean): void => void runUi('sankey_edit', { action: 'set_node', id: node.id, color: color ?? null }, { mode: typing ? 'coalesce' : 'push' });
  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 pb-2.5">
      <FieldControl def={COLOR} obj={node.color === undefined ? {} : { color: node.color }} vocab={undefined} refs={[]} set={set} rename={() => undefined} />
    </div>
  );
}

/** The data of the flow, with its nodes and links as lists. */
export function SankeyEditor({ doc, path }: PartExtraProps) {
  const t = sankeyTexts().panel;
  const datasets = useDatasets();
  const list = useShownRow(path);
  const query = QuerySchema.safeParse(doc.data);

  const pick = (source: string): void => {
    if ((source === 'table') === query.success) return;
    if (source === 'hand') {
      edit({ action: 'data', data: null });
      return;
    }
    const name = Object.keys(datasets)[0];
    const from = name ?? modelTexts().sample.name;
    const set = (name === undefined ? undefined : datasets[name]) ?? sampleDataset();
    const link = { name: 'sankey_edit', args: { action: 'data', data: { ...tableQuery(from, set) } } };
    const create = { name: 'dataset_edit', args: { action: 'create', name: from, title: set.title, columns: set.columns, rows: set.rows } };
    runUiAll(name === undefined ? [create, link] : [link]);
  };

  return (
    <div ref={list} className="flex flex-col px-3.5 pt-3">
      <NodeColor doc={doc} path={path} />
      <Segmented
        label={t.source}
        value={query.success ? 'table' : 'hand'}
        options={[
          { value: 'hand', label: t.byHand },
          { value: 'table', label: t.fromTable },
        ]}
        onChange={pick}
      />
      {query.success ? <FromTable query={query.data} datasets={datasets} /> : <ByHand doc={doc} path={path} />}
      <div className="pt-3">
        <Labeled label={t.unit}>{(id) => <TextInput id={id} mode="blur" value={str(doc.unit)} onCommit={(unit) => edit({ action: 'unit', unit })} />}</Labeled>
      </div>
    </div>
  );
}
