import { useId, useState } from 'react';
import { dataEditorTexts } from '../../../../src/i18n/data-editor.ts';
import { dataPanelTexts } from '../../../../src/i18n/data-panel.ts';
import { readTable, type TableResult } from '../../../../src/model/data/import.ts';
import { Button } from '../ui/Button';
import { CAPTION } from '../ui/Field';
import { INPUT } from '../ui/TextInput';
import { shownCell } from './grid';

const PREVIEW_ROWS = 8;

interface ImportTableProps {
  onAccept: (text: string) => void;
  onCancel: () => void;
}

/** The rows of a table from pasted JSON, CSV or XML: its columns and types are shown before it is accepted. */
export function ImportTable({ onAccept, onCancel }: ImportTableProps) {
  const texts = dataPanelTexts();
  const id = useId();
  const [text, setText] = useState('');
  const [result, setResult] = useState<TableResult>();
  const set = result && 'dataset' in result ? result.dataset : undefined;
  const failed = result && 'problem' in result ? result : undefined;

  return (
    <form
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (set) onAccept(text);
        else setResult(readTable(text));
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }}
    >
      <label htmlFor={`${id}-text`} className={CAPTION}>
        {texts.paste}
      </label>
      <textarea
        id={`${id}-text`}
        rows={7}
        autoFocus
        spellCheck={false}
        value={text}
        aria-invalid={failed !== undefined}
        placeholder={'id,producto,total\n1001,Zapatillas,45990'}
        onChange={(e) => {
          setText(e.target.value);
          setResult(undefined);
        }}
        className={`${INPUT} resize-y font-mono !text-xs pointer-coarse:!text-base whitespace-pre ${failed ? '!border-risk' : ''}`}
      />
      <p role="alert" className="m-0 text-xs text-risk empty:hidden">
        {failed && `${texts.problems[failed.problem]}${failed.detail === undefined ? '' : ` (${failed.detail})`}`}
      </p>
      {set && (
        <div className="flex flex-col gap-1">
          <p className="m-0 text-xs">
            <strong>{texts.previewOf}:</strong> {texts.size(set.rows.length, set.columns.length)}
          </p>
          <div className="overflow-x-auto rounded-[13px] bg-white">
            <table aria-label={texts.previewOf} className="w-full border-collapse text-xs">
              <thead>
                <tr>
                  {set.columns.map((column) => (
                    <th key={column.name} scope="col" className="border-b border-line px-2 py-1 text-left whitespace-nowrap">
                      {column.name}
                      <small className="block font-normal text-muted">{texts.types[column.type]}</small>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {set.rows.slice(0, PREVIEW_ROWS).map((row, r) => (
                  <tr key={r}>
                    {set.columns.map((column, c) => (
                      <td key={column.name} className="max-w-[160px] truncate border-t border-line px-2 py-1">
                        {shownCell(row[c]) || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {set.rows.length > PREVIEW_ROWS && <p className="m-0 text-[11px] text-muted">{texts.previewRest(set.rows.length - PREVIEW_ROWS)}</p>}
        </div>
      )}
      <div className="flex gap-1.5">
        <Button type="submit" variant="primary" className="flex-1">
          {set ? dataEditorTexts().useRows : texts.preview}
        </Button>
        <Button className="flex-1" onClick={onCancel}>
          {texts.cancel}
        </Button>
      </div>
    </form>
  );
}
