import { InlineTextEditor } from './InlineTextEditor';
import { finishLabel, useLabelEdit } from './label-edit';
import { canvasTexts } from '../../../../src/i18n/canvas.ts';

/** Rename in place for nodes, edge labels, zone and lane titles and mind map ideas. */
export function LabelEditor() {
  const edit = useLabelEdit((s) => s.edit);
  if (!edit) return null;
  return (
    <InlineTextEditor
      key={edit.serial}
      text={edit.text}
      place={edit.place}
      box={edit.box}
      label={canvasTexts().textEdit.rename}
      multiline={edit.multiline}
      onDone={(text) => finishLabel(edit, text)}
    />
  );
}
