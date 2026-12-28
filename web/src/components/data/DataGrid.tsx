import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { dataPanelTexts } from '../../../../src/i18n/data-panel.ts';
import { COLUMN_TYPES, DATA_LIMITS, type ColumnType, type Dataset } from 'oak-format/engine/model/data/types.js';
import { Button } from '../ui/Button';
import { TextInput } from '../ui/TextInput';
import { Glyph } from '../ui/Glyph';
import type { DatasetOp } from './commands';
import { addColumnOp, addRowOp, blockOp, clipboardBlock, shownCell, type CellAt } from './grid';

export const ROW_HEIGHT = 44;
const VIEW_HEIGHT = 420;
const COLUMN_WIDTH = 144;
const SIDE_WIDTH = 44;
const SPARE = 6;

interface DataGridProps {
  name: string;
  set: Dataset;
  locked: boolean;
  /** Runs the changes; returns why they were refused. */
  onRun: (ops: readonly DatasetOp[]) => string | undefined;
}

interface Editing extends CellAt {
  draft: string;
}

const isColumnType = (value: string): value is ColumnType => COLUMN_TYPES.some((type) => type === value);

/** A small spreadsheet: only the rows in sight are in the page, so 500 of them are not slow. */
export function DataGrid({ name, set, locked, onRun }: DataGridProps) {
  const texts = dataPanelTexts();
  const [active, setActive] = useState<CellAt>({ row: 0, column: 0 });
  const [editing, setEditing] = useState<Editing>();
  const [problem, setProblem] = useState<string>();
  const [top, setTop] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const focusNext = useRef(false);

  const lastRow = set.rows.length - 1;
  const lastColumn = set.columns.length - 1;
  const here: CellAt = { row: Math.max(0, Math.min(active.row, lastRow)), column: Math.max(0, Math.min(active.column, lastColumn)) };
  const height = scroll.current?.clientHeight || VIEW_HEIGHT;
  const from = Math.max(0, Math.floor(top / ROW_HEIGHT) - SPARE);
  const to = Math.min(set.rows.length, Math.ceil((top + height) / ROW_HEIGHT) + SPARE);

  useEffect(() => {
    if (!focusNext.current || editing) return;
    focusNext.current = false;
    scroll.current?.querySelector<HTMLElement>(`[data-cell="${here.row} ${here.column}"]`)?.focus();
  });

  const apply = (...ops: DatasetOp[]): boolean => {
    const refused = onRun(ops);
    setProblem(refused);
    return refused === undefined;
  };

  const go = (row: number, column: number): void => {
    const next = { row: Math.max(0, Math.min(row, lastRow)), column: Math.max(0, Math.min(column, lastColumn)) };
    const box = scroll.current;
    if (box) {
      const y = next.row * ROW_HEIGHT;
      const room = (box.clientHeight || VIEW_HEIGHT) - 2 * ROW_HEIGHT - 40;
      const scrolled = y < box.scrollTop ? y : y > box.scrollTop + room ? y - room : box.scrollTop;
      box.scrollTop = scrolled;
      setTop(scrolled);
    }
    focusNext.current = true;
    setActive(next);
  };

  /** Saves what was typed; false keeps the field open with the reason. */
  const commit = (): boolean => {
    if (!editing) return true;
    const before = shownCell(set.rows[editing.row]?.[editing.column]);
    if (editing.draft !== before && !apply(blockOp(set, editing, [[editing.draft]]))) return false;
    setProblem(undefined);
    setEditing(undefined);
    return true;
  };

  const start = (at: CellAt, draft = shownCell(set.rows[at.row]?.[at.column])): void => {
    if (locked) return;
    setActive(at);
    setEditing({ ...at, draft });
  };

  const onCellKey = (e: KeyboardEvent<HTMLElement>, at: CellAt): void => {
    const moves: Readonly<Record<string, [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const move = Object.hasOwn(moves, e.key) ? moves[e.key] : undefined;
    if (move) {
      e.preventDefault();
      return go(at.row + move[0], at.column + move[1]);
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      return go(at.row, e.key === 'Home' ? 0 : lastColumn);
    }
    if (e.key === 'Tab') {
      const column = at.column + (e.shiftKey ? -1 : 1);
      if (column < 0 || column > lastColumn) return;
      e.preventDefault();
      return go(at.row, column);
    }
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      return start(at);
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      if (!locked) apply(blockOp(set, at, [['']]));
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      start(at, e.key);
    }
  };

  const onInputKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (!editing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setEditing(undefined);
      setProblem(undefined);
      focusNext.current = true;
      return;
    }
    if (e.key !== 'Enter' && e.key !== 'Tab') return;
    const column = editing.column + (e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0);
    if (e.key === 'Tab' && (column < 0 || column > lastColumn)) return;
    e.preventDefault();
    if (commit()) go(editing.row + (e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : 0), column);
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>): void => {
    if (locked || e.target instanceof HTMLSelectElement) return;
    const text = e.clipboardData.getData('text/plain');
    const block = clipboardBlock(text);
    const many = block.length > 1 || (block[0]?.length ?? 0) > 1;
    const field = e.target instanceof HTMLInputElement ? e.target : undefined;
    if (field && (!many || !field.hasAttribute('data-edit'))) return;
    e.preventDefault();
    const at = editing ?? here;
    setEditing(undefined);
    apply(blockOp(set, at, block));
  };

  const spacer = (rows: number) =>
    rows > 0 && (
      <tr aria-hidden style={{ height: rows * ROW_HEIGHT }}>
        <td colSpan={set.columns.length + 2} />
      </tr>
    );

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div ref={scroll} onPaste={onPaste} onScroll={(e) => setTop(e.currentTarget.scrollTop)} style={{ maxHeight: VIEW_HEIGHT }} className="overflow-auto rounded-[13px] bg-white">
        <table role="grid" aria-label={texts.grid(name)} aria-rowcount={set.rows.length + 1} className="border-collapse text-xs" style={{ tableLayout: 'fixed', width: 2 * SIDE_WIDTH + set.columns.length * COLUMN_WIDTH }}>
          <colgroup>
            <col style={{ width: SIDE_WIDTH }} />
            {set.columns.map((column) => (
              <col key={column.name} style={{ width: COLUMN_WIDTH }} />
            ))}
            <col style={{ width: SIDE_WIDTH }} />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-soft">
            <tr>
              <th scope="col" className="text-muted">
                #
              </th>
              {set.columns.map((column, c) => (
                <th key={column.name} scope="col" className="border-b border-l border-line p-1 text-left align-top font-normal">
                  <div className="flex items-center gap-0.5">
                    <TextInput aria-label={texts.columnName(c + 1)} value={column.name} mode="blur" disabled={locked} className="!px-1.5 !py-0.5 font-bold pointer-coarse:min-h-11" onCommit={(next) => {
                      if (next.trim() !== column.name) apply({ action: 'column_rename', column: column.name, to: next.trim() });
                    }} />
                    <button
                      type="button"
                      aria-label={texts.removeColumn(column.name)}
                      title={texts.removeColumn(column.name)}
                      disabled={locked || set.columns.length === 1}
                      onClick={() => apply({ action: 'column_delete', column: column.name })}
                      className="flex-none cursor-pointer rounded px-1 text-muted hover:enabled:bg-risk-soft hover:enabled:text-risk disabled:opacity-30 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                    >
                      <Glyph name="remove" className="size-4" />
                    </button>
                  </div>
                  <select
                    aria-label={texts.columnType(column.name)}
                    value={column.type}
                    disabled={locked}
                    onChange={(e) => {
                      if (isColumnType(e.target.value)) apply({ action: 'column_retype', column: column.name, type: e.target.value });
                    }}
                    className="list-field mt-0.5 w-full cursor-pointer rounded border border-transparent bg-transparent text-[11px] text-muted hover:border-line pointer-coarse:min-h-11"
                  >
                    {COLUMN_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {texts.types[type]}
                      </option>
                    ))}
                  </select>
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {spacer(from)}
            {set.rows.slice(from, to).map((row, i) => {
              const r = from + i;
              return (
                <tr key={r} aria-rowindex={r + 2} style={{ height: ROW_HEIGHT }} className="border-t border-line">
                  <th scope="row" className="text-muted tabular-nums">
                    {r + 1}
                  </th>
                  {set.columns.map((column, c) => {
                    const shown = shownCell(row[c]);
                    const open = editing?.row === r && editing.column === c;
                    const selected = here.row === r && here.column === c;
                    const align = column.type === 'number' ? 'text-right tabular-nums' : 'text-left';
                    return (
                      <td
                        key={column.name}
                        role="gridcell"
                        data-cell={`${r} ${c}`}
                        aria-selected={selected}
                        aria-label={`${texts.cell(column.name, r + 1)}: ${shown === '' ? texts.none : shown}`}
                        tabIndex={selected && !open ? 0 : -1}
                        onClick={() => {
                          if (open) return;
                          if (!commit()) return;
                          if (selected) start({ row: r, column: c });
                          else go(r, c);
                        }}
                        onDoubleClick={() => start({ row: r, column: c })}
                        onKeyDown={(e) => {
                          if (!open) onCellKey(e, { row: r, column: c });
                        }}
                        className={`cursor-cell border-l border-line p-0 focus:outline-none ${selected ? 'ring-2 ring-brand ring-inset' : ''}`}
                      >
                        {open ? (
                          <input
                            data-edit
                            autoFocus
                            aria-label={texts.cell(column.name, r + 1)}
                            aria-invalid={problem !== undefined}
                            value={editing.draft}
                            onChange={(e) => setEditing({ row: r, column: c, draft: e.target.value })}
                            onKeyDown={onInputKey}
                            onBlur={commit}
                            className={`h-10 w-full bg-white px-2 text-ink focus:outline-2 focus:-outline-offset-2 focus:outline-brand ${align}`}
                          />
                        ) : (
                          <div className={`truncate px-2 leading-10 ${align} ${shown === '' ? 'text-muted italic' : ''}`}>{shown === '' ? '—' : shown}</div>
                        )}
                      </td>
                    );
                  })}
                  <td className="text-center">
                    <button
                      type="button"
                      aria-label={texts.removeRow(r + 1)}
                      title={texts.removeRow(r + 1)}
                      disabled={locked}
                      onClick={() => {
                        setEditing(undefined);
                        apply({ action: 'row_delete', row: r });
                      }}
                      className="relative h-10 w-11 cursor-pointer after:absolute after:inset-x-0 after:-inset-y-0.5 rounded text-muted hover:enabled:bg-risk-soft hover:enabled:text-risk disabled:opacity-30"
                    >
                      <Glyph name="remove" className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
            {spacer(set.rows.length - to)}
          </tbody>
        </table>
      </div>
      <p role="alert" className="m-0 text-xs text-risk empty:hidden">
        {problem}
      </p>
      <div className="flex flex-wrap gap-1.5">
        <Button
          disabled={locked || set.rows.length >= DATA_LIMITS.rows}
          onClick={() => {
            if (apply(addRowOp(set))) {
              setActive({ row: set.rows.length, column: 0 });
              const box = scroll.current;
              if (box) {
                box.scrollTop = set.rows.length * ROW_HEIGHT;
                setTop(box.scrollTop);
              }
            }
          }}
        >
          <Glyph name="add" className="size-4" />
          {texts.addRow}
        </Button>
        <Button disabled={locked || set.columns.length >= DATA_LIMITS.columns} onClick={() => apply(addColumnOp(set, texts.newColumn))}>
          <Glyph name="add" className="size-4" />
          {texts.addColumn}
        </Button>
      </div>
      <p className="m-0 text-[11px] leading-4 text-muted">{texts.usage}</p>
    </div>
  );
}
