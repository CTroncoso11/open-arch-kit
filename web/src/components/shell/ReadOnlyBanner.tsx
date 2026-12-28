import { useState } from 'react';
import type { EditableFormat } from '../../api/schemas';
import { useCodec, useDoc } from '../../store/doc';
import { useUi } from '../../store/ui';
import { Button } from '../ui/Button';
import { convertToNewFile } from './convert';
import { FORMAT_NAME } from './kinds';
import { errorText } from '../../api/errors';
import { noticeClass } from './isles/places';
import { shellTexts } from '../../../../src/i18n/shell.ts';

const TARGETS: readonly (readonly [EditableFormat, string])[] = [
  ['oak', shellTexts().common.convertToOak],
  ['json', shellTexts().readOnlyBanner.toJson],
];

/** Imported formats (Mermaid, D2, Structurizr) are shown but never written: offer a converted, editable copy. */
export function ReadOnlyBanner() {
  const codec = useCodec();
  const [busy, setBusy] = useState(false);
  if (codec.editable) return null;

  const convert = async (to: EditableFormat): Promise<void> => {
    const { file, text } = useDoc.getState();
    if (!file) return;
    setBusy(true);
    try {
      await convertToNewFile(text, file, file, to);
    } catch (err) {
      useUi.getState().notify(shellTexts().convert.failed(errorText(err)), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div role="note" className={noticeClass('note')}>
      <span>
        <b>{shellTexts().readOnlyBanner.importedFrom(FORMAT_NAME[codec.format])}</b>
        {shellTexts().readOnlyBanner.hint}
      </span>
      {TARGETS.map(([to, label]) => (
        <Button key={to} variant={to === 'oak' ? 'primary' : 'default'} className="rounded-full" disabled={busy} onClick={() => void convert(to)}>
          {label}
        </Button>
      ))}
    </div>
  );
}
