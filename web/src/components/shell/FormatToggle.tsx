import type { EditableFormat } from '../../api/schemas';
import { oakAvailable } from '../../spec/codec';
import { CAPTION } from '../ui/Field';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const OPTIONS: readonly (readonly [EditableFormat, string, string])[] = [
  ['oak', '.oak', shellTexts().formats.oakHint],
  ['json', 'JSON', shellTexts().formats.jsonHint],
];

interface FormatToggleProps {
  value: EditableFormat;
  onChange: (format: EditableFormat) => void;
}

/** The effective format: .oak falls back to JSON when the type or this build cannot write it. */
export const effectiveFormat = (value: EditableFormat): EditableFormat => (!oakAvailable() ? 'json' : value);

export function FormatToggle({ value, onChange }: FormatToggleProps) {
  const current = effectiveFormat(value);
  const oakOff = !oakAvailable();
  return (
    <div role="radiogroup" aria-label={shellTexts().common.format} className="col-span-2 flex flex-col gap-1">
      <span className={CAPTION}>{shellTexts().common.format}</span>
      <div className="flex overflow-hidden rounded border border-line">
        {OPTIONS.map(([format, label, hint]) => {
          const on = current === format;
          const off = format === 'oak' && oakOff;
          return (
            <button
              key={format}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={off}
              title={off ? shellTexts().common.oakUnavailable : hint}
              onClick={() => onChange(format)}
              className={`flex-1 cursor-pointer px-2.5 py-1.5 text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:cursor-default disabled:text-[#bdb3a8] ${
                on ? 'bg-action font-bold text-on-action' : 'bg-white text-blue hover:enabled:bg-soft'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-muted">{OPTIONS.find(([format]) => format === current)?.[2]}</p>
    </div>
  );
}
