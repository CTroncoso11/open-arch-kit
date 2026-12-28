import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { objects, str, strings } from 'oak-format/engine/model/parts/common.js';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { runUi } from '../../../commands/run';
import { useSelection } from '../../../store/selection';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { TextInput } from '../../ui/TextInput';
import { Glyph } from '../../ui/Glyph';
import { parseNumber } from './ChartTable';

export const DELETE = 'h-6! min-w-6! px-1! text-xs! text-muted';
const OPTIONS = { mode: 'coalesce', keepSelection: true } as const;

const shown = (v: Json | undefined): string => (typeof v === 'number' ? String(v) : '');

/** The points of a scatter chart, one row each. */
export function PointList({ doc, path }: { doc: JsonObject; path: string }) {
  const t = shellTexts().chartPanel;
  const points = objects(doc.points);
  const save = (next: JsonObject[]): void => void runUi('chart_edit', { action: 'points', points: next }, OPTIONS);
  const change = (i: number, patch: JsonObject): void => save(points.map((point, p) => (p === i ? { ...point, ...patch } : point)));
  const number = (i: number, key: 'x' | 'y', text: string): void => {
    const n = parseNumber(text);
    if (n !== undefined) change(i, { [key]: n });
  };
  return (
    <div className="flex flex-col gap-1">
      {points.map((point, i) => (
        <div key={i} data-on={path === `points.${i}` || undefined} className="flex items-center gap-1 rounded data-on:bg-brand/15">
          <TextInput aria-label={t.pointName(i + 1)} value={str(point.label)} onCommit={(label) => change(i, { label })} />
          <TextInput aria-label={t.pointX(i + 1)} inputMode="decimal" value={shown(point.x)} onCommit={(x) => number(i, 'x', x)} className="w-16! text-right" />
          <TextInput aria-label={t.pointY(i + 1)} inputMode="decimal" value={shown(point.y)} onCommit={(y) => number(i, 'y', y)} className="w-16! text-right" />
          <IconButton
            label={t.removePoint(i + 1)}
            variant="ghost"
            className={DELETE}
            onClick={() => {
              useSelection.getState().clear();
              save(points.filter((_, p) => p !== i));
            }}
          >
            <Glyph name="remove" className="size-4" />
          </IconButton>
        </div>
      ))}
      <Button onClick={() => save([...points, { x: points.length + 1, y: 1 }])}>
        <Glyph name="add" className="size-4" />
        {t.addPoint}
      </Button>
    </div>
  );
}

/** A heat map written by hand: one number in each cell. */
export function MatrixGrid({ doc }: { doc: JsonObject }) {
  const t = shellTexts().chartPanel;
  const matrix = doc.matrix !== null && typeof doc.matrix === 'object' && !Array.isArray(doc.matrix) ? doc.matrix : {};
  const x = strings(matrix.x);
  const y = strings(matrix.y);
  const values = Array.isArray(matrix.values) ? matrix.values : [];
  const at = (row: number, column: number): Json => {
    const line = values[row];
    return Array.isArray(line) ? (line[column] ?? null) : null;
  };
  const change = (row: number, column: number, text: string): void => {
    const n = text.trim() === '' ? null : parseNumber(text);
    if (n === undefined) return;
    const next = y.map((_, r) => x.map((__, c) => (r === row && c === column ? n : at(r, c))));
    runUi('chart_edit', { action: 'matrix', matrix: { x, y, values: next } }, OPTIONS);
  };
  return (
    <div className="overflow-x-auto rounded border border-line">
      <table aria-label={t.matrix} className="border-collapse text-xs">
        <thead>
          <tr>
            <td />
            {x.map((name, c) => (
              <th key={c} className="p-1 font-semibold">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {y.map((name, r) => (
            <tr key={r}>
              <th className="p-1 text-left font-semibold">{name}</th>
              {x.map((column, c) => (
                <td key={c} className="p-1">
                  <TextInput aria-label={t.cell(name, column)} inputMode="decimal" mode="blur" value={shown(at(r, c))} onCommit={(text) => change(r, c, text)} className="min-w-[56px]! text-right" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
