import { useId, type ReactNode } from 'react';
import type { DataQuery, Dataset } from 'oak-format/engine/model/data/types.js';
import { matrixQuery } from 'oak-format/engine/model/data/query.js';
import type { ChartKind } from 'oak-format/engine/model/parts/chart.js';
import { CHART_CONTROLS, fitQuery, type QueryControl } from '../../../../../src/model/parts/chart-query.ts';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { CAPTION } from '../../ui/Field';
import { Segmented } from '../../ui/Segmented';
import { Select, type SelectOption } from '../../ui/Select';
import { TextInput } from '../../ui/TextInput';

export function Labeled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={CAPTION}>
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export const columnOptions = (set: Dataset, only?: 'number'): SelectOption[] =>
  set.columns.filter((c) => only === undefined || c.type === only).map((c) => ({ value: c.name, label: c.name }));

interface Measure {
  count: string;
  sum: (column: string) => string;
  avg: (column: string) => string;
}

/** Count rows, or add up or average a column of numbers, in one list. */
export function MeasureSelect({ set, query, words, onChange, label }: { set: Dataset; query: DataQuery; words: Measure; onChange: (query: DataQuery) => void; label: string }) {
  const numbers = set.columns.filter((c) => c.type === 'number').map((c) => c.name);
  const value = query.sum !== undefined ? `sum:${query.sum}` : query.avg !== undefined ? `avg:${query.avg}` : 'count';
  const pick = (next: string): void => {
    const { sum: _sum, avg: _avg, count: _count, ...rest } = query;
    const column = next.slice(4);
    onChange(next.startsWith('sum:') ? { ...rest, sum: column } : next.startsWith('avg:') ? { ...rest, avg: column } : { ...rest, count: true });
  };
  const options = [
    { value: 'count', label: words.count },
    ...numbers.map((name) => ({ value: `sum:${name}`, label: words.sum(name) })),
    ...numbers.map((name) => ({ value: `avg:${name}`, label: words.avg(name) })),
  ];
  return <Labeled label={label}>{(id) => <Select id={id} value={value} options={options} onChange={pick} />}</Labeled>;
}

interface QueryFieldsProps {
  kind: ChartKind;
  query: DataQuery;
  datasets: Record<string, Dataset>;
  onChange: (query: DataQuery) => void;
}

/** What a chart reads of a table: only the fields that its kind takes. */
export function QueryFields({ kind, query: asked, datasets, onChange }: QueryFieldsProps) {
  const t = shellTexts().chartPanel;
  const set = Object.hasOwn(datasets, asked.from) ? datasets[asked.from] : undefined;
  const query = kind === 'heatmap' ? matrixQuery(asked) : asked;
  const tables = Object.keys(datasets).map((name) => ({ value: name, label: datasets[name]?.title ?? name }));

  const put = (key: 'by' | 'split' | 'x' | 'y' | 'color' | 'size', value: string): void => {
    const next: DataQuery = { ...query };
    if (value === '') delete next[key];
    else next[key] = value;
    onChange(next);
  };
  const column = (key: 'by' | 'split' | 'x' | 'y' | 'color' | 'size', label: string, table: Dataset, only?: 'number', blank?: boolean): ReactNode => (
    <Labeled key={key} label={label}>
      {(id) => <Select id={id} value={query[key] ?? ''} blank={blank ? t.none : undefined} options={columnOptions(table, only)} onChange={(v) => put(key, v)} />}
    </Labeled>
  );

  const control = (which: QueryControl, table: Dataset): ReactNode => {
    const axis = kind === 'scatter' ? 'number' : undefined;
    switch (which) {
      case 'by':
        return column('by', t.by, table);
      case 'measure':
        return <MeasureSelect key={which} set={table} query={query} words={t} label={t.measure} onChange={onChange} />;
      case 'split':
        return column('split', t.split, table, undefined, true);
      case 'x':
        return column('x', t.x, table, axis);
      case 'y':
        return column('y', t.y, table, axis);
      case 'color':
        return column('color', t.color, table, undefined, true);
      case 'size':
        return column('size', t.size, table, 'number', true);
      case 'sort':
        return (
          <div key={which} className="col-span-full flex flex-col gap-1">
            <span className={CAPTION}>{t.sort}</span>
            <Segmented
              label={t.sort}
              value={query.sort ?? ''}
              options={[
                { value: '', label: t.sortAsIs },
                { value: 'value', label: t.sortValue },
                { value: 'name', label: t.sortName },
              ]}
              onChange={(v) => {
                const { sort: _sort, ...rest } = query;
                onChange(v === 'value' || v === 'name' ? { ...rest, sort: v } : rest);
              }}
            />
          </div>
        );
      case 'top':
        return (
          <Labeled key={which} label={t.top}>
            {(id) => (
              <TextInput
                id={id}
                inputMode="numeric"
                mode="blur"
                placeholder={t.all}
                value={query.top === undefined ? '' : String(query.top)}
                onCommit={(text) => {
                  const { top: _top, ...rest } = query;
                  const n = Number(text);
                  onChange(Number.isInteger(n) && n > 0 ? { ...rest, top: n } : rest);
                }}
              />
            )}
          </Labeled>
        );
    }
  };

  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-x-2 gap-y-2.5">
      <Labeled label={t.table}>{(id) => <Select id={id} value={query.from} options={tables} onChange={(from) => datasets[from] && onChange(fitQuery(kind, datasets[from], from, query))} />}</Labeled>
      {set && CHART_CONTROLS[kind].map((which) => control(which, set))}
    </div>
  );
}
