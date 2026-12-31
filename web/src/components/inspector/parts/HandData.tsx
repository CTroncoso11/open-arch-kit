import type { Json, JsonObject } from 'oak-format/engine/model/model.js';
import { langOf } from 'oak-format/engine/size/node.js';
import { objects, str, strings } from 'oak-format/engine/model/parts/common.js';
import { shellTexts } from '../../../../../src/i18n/shell.ts';
import { runUi } from '../../../commands/run';
import { useSelection } from '../../../store/selection';
import { Button } from '../../ui/Button';
import { IconButton } from '../../ui/IconButton';
import { NumberInput } from '../../ui/NumberInput';
import { TextInput } from '../../ui/TextInput';
import { Glyph } from '../../ui/Glyph';
import { DELETE } from './classes';

const OPTIONS = { mode: 'coalesce', keepSelection: true } as const;

export const numberIn = (v: Json | undefined): number | undefined => (typeof v === 'number' ? v : undefined);

/** The points of a scatter chart, one row each. */
export function PointList({ doc, path }: { doc: JsonObject; path: string }) {
  const t = shellTexts().chartPanel;
  const points = objects(doc.points);
  const save = (next: JsonObject[]): void => void runUi('chart_edit', { action: 'points', points: next }, OPTIONS);
  const change = (i: number, patch: JsonObject): void => save(points.map((point, p) => (p === i ? { ...point, ...patch } : point)));
  return (
    <div className="flex flex-col gap-1">
      {points.map((point, i) => (
        <div key={i} data-on={path === `points.${i}` || undefined} className="flex items-center gap-1 rounded data-on:bg-brand/15">
          <TextInput aria-label={t.pointName(i + 1)} value={str(point.label)} onCommit={(label) => change(i, { label })} />
          <NumberInput aria-label={t.pointX(i + 1)} lang={langOf(doc)} value={numberIn(point.x)} onCommit={(x) => change(i, { x })} className="w-16! text-right" />
          <NumberInput aria-label={t.pointY(i + 1)} lang={langOf(doc)} value={numberIn(point.y)} onCommit={(y) => change(i, { y })} className="w-16! text-right" />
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
  const change = (row: number, column: number, n: number | null): void => {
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
                  <NumberInput aria-label={t.cell(name, column)} lang={langOf(doc)} mode="blur" value={numberIn(at(r, c))} onCommit={(n) => change(r, c, n)} onEmpty={() => change(r, c, null)} className="min-w-[56px]! text-right" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
