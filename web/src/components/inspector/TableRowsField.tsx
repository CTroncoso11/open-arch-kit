import type { JsonObject } from 'oak-format/engine/model/model.js';
import { tableRows } from 'oak-format/engine/model/table.js';
import { runUi } from '../../commands/run';
import { Button } from '../ui/Button';
import { TextInput } from '../ui/TextInput';
import { inspectorTexts } from '../../../../src/i18n/inspector.ts';

const texts = inspectorTexts();

type EditArgs = {
  op: 'add-row' | 'add-column' | 'remove-row' | 'remove-column' | 'set-cell';
  at?: number;
  row?: number;
  col?: number;
  text?: string;
};

const edit = (shapeId: string, args: EditArgs): void => {
  runUi('table_edit', { id: shapeId, ...args });
};

export function TableRowsField({ shapeId, shape }: { shapeId: string; shape: JsonObject }) {
  const rows = tableRows(shape);
  const cols = rows[0]?.length ?? 1;
  const header = shape.header === true;
  return (
    <div className="space-y-2" data-shape={shapeId}>
      <div className="space-y-1" role="group" aria-label={texts.table.cells}>
        {rows.map((row, r) => {
          const isHeader = header && r === 0;
          return (
            <div
              key={r}
              data-header={isHeader ? 'true' : undefined}
              className={`grid gap-1 ${isHeader ? 'font-semibold' : ''}`}
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
            >
              {row.map((cell, c) => (
                <TextInput
                  key={c}
                  value={cell}
                  aria-label={isHeader ? texts.table.headerCell(c + 1) : texts.table.cell(r + 1, c + 1)}
                  className={isHeader ? 'bg-soft font-semibold' : ''}
                  onCommit={(text) => edit(shapeId, { op: 'set-cell', row: r, col: c, text })}
                />
              ))}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Button onClick={() => edit(shapeId, { op: 'add-row' })}>{texts.table.addRow}</Button>
        <Button onClick={() => edit(shapeId, { op: 'add-column' })}>{texts.table.addColumn}</Button>
        <Button disabled={rows.length <= 1} onClick={() => edit(shapeId, { op: 'remove-row', at: rows.length - 1 })}>
          {texts.table.removeRow}
        </Button>
        <Button disabled={cols <= 1} onClick={() => edit(shapeId, { op: 'remove-column', at: cols - 1 })}>
          {texts.table.removeColumn}
        </Button>
      </div>
    </div>
  );
}
