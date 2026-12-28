import { useId, useState } from 'react';
import { dataEditorTexts } from '../../../../src/i18n/data-editor.ts';
import { dataPanelTexts } from '../../../../src/i18n/data-panel.ts';
import type { Cell, Dataset } from 'oak-format/engine/model/data/types.js';
import { TextField } from '../canvas/player/DataFields';
import { NOTE } from '../canvas/player/panel-parts';
import { usePieces } from '../canvas/player/usePieces';
import type { StyleLevel } from '../styles/look';
import { Chip } from '../ui/Chip';
import { Field } from '../ui/Field';
import { Select } from '../ui/Select';
import { holdersOf, removeDefined, runDataset, showTable, whyDefinedStays, type DatasetOp } from './commands';
import { DataGrid } from './DataGrid';
import { ImportTable } from './ImportTable';
import { usePressNote } from './press-note';
import { RemoveDatum } from './RemoveDatum';

const isEmpty = (cell: Cell | undefined): boolean => cell === undefined || cell === null || cell === '';

/** Nobody wrote anything in it: its rows can come from a text that is pasted. A new table has one row with only its key. */
function isBlank({ rows }: Dataset): boolean {
  const [[key, ...rest] = []] = rows;
  return rows.every((row) => row.every(isEmpty)) || (rows.length === 1 && key === 1 && rest.length > 0 && rest.every(isEmpty));
}

/** The box that shows it. Of a table in several boxes, one more is added; the properties of a box take it out. */
function ShownIn({ table, locked }: { table: string; locked: boolean }) {
  const t = dataEditorTexts();
  const id = useId();
  const { doc, index, names } = usePieces();
  const note = usePressNote(locked);
  const boxes = holdersOf(doc, index, 'table');
  const showing = boxes.filter((box) => index.piece(box)?.element.table === table);
  const only = showing.length === 1 ? showing[0] : undefined;
  if (boxes.length === 0) return null;
  return (
    <>
      <Field label={t.shownIn} htmlFor={id} half>
        <Select
          id={id}
          value={only ?? ''}
          blank={showing.length > 1 ? t.inMany(showing.length) : t.nowhere}
          options={boxes.filter((box) => box === only || !showing.includes(box)).map((box) => ({ value: box, label: names.piece(box) }))}
          onChange={(box) => showTable(index, table, box === '' ? undefined : box, only)}
        />
      </Field>
      {note !== undefined && <p className={`${NOTE} col-span-2`}>{note}</p>}
    </>
  );
}

interface TableEditorProps {
  name: string;
  set: Dataset;
  level: StyleLevel;
  /** The page on the canvas has another table with that name, which is the one that its boxes show. */
  isReplaced: boolean;
  /** Where it is in use now. */
  places: () => readonly string[];
  locked: boolean;
  onRename: (name: string) => void;
  onRemoved: () => void;
}

/** One table: its name, the box that shows it and its cells. */
export function TableEditor({ name, set, level, isReplaced, places, locked, onRename, onRemoved }: TableEditorProps) {
  const texts = dataPanelTexts();
  const t = dataEditorTexts();
  const [isPasting, setPasting] = useState(false);
  const run = (ops: readonly DatasetOp[]): string | undefined => runDataset(name, level, ops);
  const rename = (typed: string): void => {
    const to = typed.trim();
    if (to !== '' && to !== name && run([{ action: 'rename', to }]) === undefined) onRename(to);
  };
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <fieldset disabled={locked} className="m-0 grid min-w-0 grid-cols-2 gap-x-2 gap-y-2.5 border-0 p-0">
        <TextField half label={t.name} value={name} onChange={rename} />
        {!isReplaced && <ShownIn table={name} locked={locked} />}
      </fieldset>
      {isPasting && !locked ? (
        <ImportTable onAccept={(text) => run([{ action: 'import', text }]) === undefined && setPasting(false)} onCancel={() => setPasting(false)} />
      ) : (
        <>
          {isBlank(set) && !locked && (
            <Chip glyph="duplicate" onClick={() => setPasting(true)} className="self-start">
              {texts.add}
            </Chip>
          )}
          <DataGrid name={name} set={set} locked={locked} onRun={run} />
        </>
      )}
      {!locked && <RemoveDatum kind="table" name={name} places={places} stays={() => whyDefinedStays('dataset_edit', name, level)} onRemove={(force) => removeDefined('dataset_edit', name, level, force) && onRemoved()} />}
    </div>
  );
}
