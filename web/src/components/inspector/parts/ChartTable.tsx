import type { Json } from 'oak-format/engine/model/model.js';
import { chartPart, pathAfterRemoval, pointName } from '../../../spec/parts/chart';
import { objects, str, strings } from '../../../spec/parts/common';
import { runUi } from '../../../commands/run';
import { useSelection } from '../../../store/selection';
import { addPart } from '../../canvas/part-actions';
import { Button } from '../../ui/Button';
import { CAPTION } from '../../ui/Field';
import { IconButton } from '../../ui/IconButton';
import { TextInput } from '../../ui/TextInput';
import { Glyph } from '../../ui/Glyph';
import { Section } from '../InspectorParts';
import type { PartExtraProps } from './types';
import { inspectorTexts } from '../../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

type Removed = { s: number } | { c: number };

/** Accepts `1234.5`, `1.234,5` and `−5`; undefined while the text is not a number yet. */
export function parseNumber(text: string): number | undefined {
  const t = text.replace(/\s/g, '').replace('−', '-');
  const plain = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  const n = Number(plain);
  return t === '' || !Number.isFinite(n) ? undefined : n;
}

const shown = (v: Json | undefined): string => (typeof v === 'number' ? String(v) : '');

function removeAndReselect(path: string, removed: Removed): void {
  const args = 's' in removed ? { action: 'remove', series: removed.s } : { action: 'remove', categories: removed.c };
  const { changed } = runUi('chart_edit', args, { keepSelection: true });
  if (!changed || path === '') return;
  const next = pathAfterRemoval(path, removed);
  if (next === undefined) useSelection.getState().clear();
  else if (next !== path) useSelection.getState().select({ kind: 'node', ids: [next] });
}

function commitValue(s: number, c: number, text: string): void {
  const n = parseNumber(text);
  if (n !== undefined) runUi('chart_edit', { action: 'value', series: s, category: c, value: n }, { mode: 'coalesce', keepSelection: true });
}

const DELETE = 'h-6! min-w-6! px-1! text-xs! text-muted';
const ON = 'bg-soft';

/** Editable data grid of a chart: categories as columns, series as rows (name + one value per category). */
export function ChartTable({ doc, path }: PartExtraProps) {
  const cats = strings(doc.categories);
  const series = objects(doc.series);
  const at = chartPart(path);
  const row = at && at.role !== 'category' ? at.s : undefined;
  const col = at && at.role !== 'series' ? at.c : undefined;

  return (
    <Section title={texts.chart.data}>
      <div className="overflow-x-auto rounded border border-line">
        <table aria-label={texts.chart.dataTable} className="border-collapse text-xs">
          <thead>
            <tr className="bg-white">
              <th className="sticky left-0 z-10 bg-inherit p-1 text-left font-normal">
                <span className={CAPTION}>{texts.chart.series}</span>
              </th>
              {cats.map((c, ci) => (
                <th key={ci} data-on={col === ci || undefined} className={`p-1 font-normal ${col === ci ? ON : ''}`}>
                  <div className="flex items-center gap-0.5">
                    <TextInput
                      aria-label={texts.chart.category(ci + 1)}
                      value={c}
                      onCommit={(x) => runUi('chart_edit', { action: 'rename', category: ci, name: x }, { mode: 'coalesce', keepSelection: true })}
                      className="w-14! min-w-14! font-semibold"
                    />
                    <IconButton label={texts.chart.removeCategory(c)} variant="ghost" className={DELETE} disabled={cats.length < 2} onClick={() => removeAndReselect(path, { c: ci })}>
                      <Glyph name="remove" className="size-4" />
                    </IconButton>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {series.map((s, si) => {
              const values = Array.isArray(s.values) ? s.values : [];
              return (
                <tr key={si} data-on={row === si || undefined} className={row === si ? ON : 'bg-white'}>
                  <th className="sticky left-0 z-10 bg-inherit p-1 font-normal">
                    <div className="flex items-center gap-0.5">
                      <TextInput
                        aria-label={texts.chart.seriesName(si + 1)}
                        value={str(s.name)}
                        onCommit={(x) => runUi('chart_edit', { action: 'rename', series: si, name: x }, { mode: 'coalesce', keepSelection: true })}
                        className="w-20! min-w-20!"
                      />
                      <IconButton
                        label={texts.chart.removeSeries(str(s.name))}
                        variant="ghost"
                        className={DELETE}
                        disabled={series.length < 2}
                        onClick={() => removeAndReselect(path, { s: si })}
                      >
                        <Glyph name="remove" className="size-4" />
                      </IconButton>
                    </div>
                  </th>
                  {cats.map((_, ci) => {
                    const cell = row === si && col === ci;
                    return (
                      <td key={ci} data-on={cell || undefined} className={`p-1 ${cell ? 'bg-brand/15' : col === ci ? ON : ''}`}>
                        <TextInput
                          aria-label={pointName(doc, si, ci)}
                          inputMode="decimal"
                          value={shown(values[ci])}
                          onCommit={(x) => commitValue(si, ci, x)}
                          className="w-14! min-w-14! text-right tabular-nums"
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex gap-1.5 pt-2 [&>button]:flex-1">
        <Button onClick={() => addPart('series')}>
          <Glyph name="add" className="size-4" />
          {texts.chart.addSeries}
        </Button>
        <Button onClick={() => addPart('category')}>
          <Glyph name="add" className="size-4" />
          {texts.chart.addCategory}
        </Button>
      </div>
    </Section>
  );
}
